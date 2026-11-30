-- Chela question suggestions from study materials, and less repetition in tests.
--
-- exam_materials: past papers, notes and slides (stored as extracted text) per bank.
-- Chela turns them into suggested questions (exam_questions with source 'ai', switched off
-- and needs_review) that staff approve before students see them. Each suggestion keeps the
-- material it came from and a supporting quote so it can be checked quickly.
--
-- start_exam_attempt now prefers the questions a student has seen least, and
-- exam_bank_freshness reports how much of each topic students have already seen.

create table if not exists public.exam_materials (
  id uuid primary key default gen_random_uuid(),
  bank_id uuid not null references public.exam_banks(id) on delete cascade,
  topic_id uuid references public.exam_topics(id) on delete set null,
  title text not null check (length(trim(title)) > 0),
  kind text not null default 'notes' check (kind in ('past_paper', 'notes', 'slides', 'other')),
  content text not null check (length(content) > 0),
  char_count integer generated always as (length(content)) stored,
  file_name text,
  questions_generated integer not null default 0,
  last_generated_at timestamptz,
  created_by uuid default auth.uid() references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists exam_materials_bank_idx on public.exam_materials (bank_id, created_at desc);

alter table public.exam_materials enable row level security;
drop policy if exists "Staff manage materials" on public.exam_materials;
create policy "Staff manage materials" on public.exam_materials
  for all to authenticated using (public.exam_can_manage_bank(bank_id)) with check (public.exam_can_manage_bank(bank_id));

alter table public.exam_questions add column if not exists material_id uuid references public.exam_materials(id) on delete set null;
alter table public.exam_questions add column if not exists source_quote text;
create index if not exists exam_questions_suggestions_idx on public.exam_questions (bank_id) where needs_review and source = 'ai';

-- Unseen-first question picking.
create or replace function public.start_exam_attempt(target_bank uuid, chosen_topics uuid[] default null, question_count integer default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  bank public.exam_banks;
  topics uuid[];
  wanted integer;
  picked uuid[];
  next_at timestamptz;
  stale record;
  new_attempt public.exam_attempts;
  random_mode boolean;
begin
  if auth.uid() is null then raise exception 'Sign in to take a test.'; end if;
  if not public.exam_can_use_bank(target_bank) then raise exception 'You do not have access to this question bank.'; end if;
  select * into bank from public.exam_banks where id = target_bank;

  for stale in select id from public.exam_attempts
    where bank_id = target_bank and user_id = auth.uid() and submitted_at is null loop
    perform public.exam_finalize_attempt(stale.id, '{}'::jsonb);
  end loop;

  if not public.exam_can_manage_bank(target_bank) then
    next_at := public.exam_next_allowed_at(target_bank, auth.uid());
    if next_at is not null then
      raise exception 'COOLDOWN:%', to_char(next_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
    end if;
  end if;

  random_mode := chosen_topics is null or cardinality(chosen_topics) = 0;
  select array_agg(id) into topics from public.exam_topics
  where bank_id = target_bank and is_active and (random_mode or id = any(chosen_topics));
  if topics is null then raise exception 'Choose at least one topic.'; end if;

  wanted := least(bank.max_questions, greatest(1, coalesce(question_count, bank.default_questions)));

  -- Within each topic, questions this student has seen least come first (ties random);
  -- then round-robin across topics so each chosen topic gets a fair share.
  select array_agg(id) into picked from (
    select id from (
      select q.id,
             row_number() over (partition by q.topic_id order by coalesce(seen.n, 0), random()) rn,
             coalesce(seen.n, 0) times_seen
      from public.exam_questions q
      left join (
        select question_id, count(*) n from public.exam_attempt_answers
        where user_id = auth.uid() and bank_id = target_bank group by question_id
      ) seen on seen.question_id = q.id
      where q.bank_id = target_bank and q.is_active and q.topic_id = any(topics)
    ) ranked
    order by rn, times_seen, random()
    limit wanted
  ) chosen;

  if picked is null then raise exception 'There are no questions in the chosen topics yet.'; end if;

  select array_agg(x order by random()) into picked from unnest(picked) x;

  insert into public.exam_attempts (bank_id, user_id, is_random, topic_ids, question_ids, deadline_at)
  values (target_bank, auth.uid(), random_mode, topics, picked,
          now() + make_interval(secs => bank.seconds_per_question * cardinality(picked)))
  returning * into new_attempt;

  return jsonb_build_object(
    'attempt_id', new_attempt.id,
    'bank_id', bank.id,
    'bank_title', bank.title,
    'is_random', random_mode,
    'started_at', new_attempt.started_at,
    'deadline_at', new_attempt.deadline_at,
    'pass_mark', bank.pass_mark,
    'questions', (
      select jsonb_agg(public.exam_public_question(q) order by ord.n)
      from unnest(picked) with ordinality as ord(qid, n)
      join public.exam_questions q on q.id = ord.qid
    )
  );
end;
$$;

-- How much of each topic students have already seen (for "generate more" hints).
create or replace function public.exam_bank_freshness(target_bank uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.exam_can_manage_bank(target_bank) then raise exception 'Only staff can see this.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'topic_id', t.id,
      'name', t.name,
      'active_questions', qc.n,
      'pending_suggestions', (select count(*) from public.exam_questions s where s.topic_id = t.id and s.needs_review and s.source = 'ai'),
      'students', coalesce(st.students, 0),
      'avg_seen_percent', st.avg_seen,
      'students_seen_most', coalesce(st.seen_most, 0)
    ) order by t.position, t.name)
    from public.exam_topics t
    cross join lateral (select count(*) n from public.exam_questions q where q.topic_id = t.id and q.is_active) qc
    left join lateral (
      select count(*) students,
             round(avg(least(100, 100.0 * per.distinct_seen / nullif(qc.n, 0)))) avg_seen,
             count(*) filter (where per.distinct_seen >= 0.8 * qc.n) seen_most
      from (
        select a.user_id, count(distinct a.question_id) distinct_seen
        from public.exam_attempt_answers a
        join public.exam_questions q on q.id = a.question_id and q.is_active
        where a.topic_id = t.id
        group by a.user_id
      ) per
    ) st on true
    where t.bank_id = target_bank and t.is_active
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.exam_bank_freshness(uuid) from public, anon;
grant execute on function public.exam_bank_freshness(uuid) to authenticated;
revoke execute on function public.start_exam_attempt(uuid, uuid[], integer) from public, anon;
grant execute on function public.start_exam_attempt(uuid, uuid[], integer) to authenticated;
