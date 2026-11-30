-- Exam prep: question banks (e.g. Huawei HCIA-Datacom) split into topics, tests that
-- students build themselves (pick topics and size, or random), cooldowns between tests,
-- per-topic progress, coordinator analytics, past papers, and AI assistant settings
-- (Chela the study buddy and Crimson the data-entry assistant).
--
-- Answer keys never reach students before they submit: students cannot read
-- exam_questions; tests run through start/submit functions that return questions
-- without the key and mark them on the server.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.exam_banks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) > 0),
  description text,
  -- null: every student can use the bank; otherwise only students enrolled in the unit.
  course_unit_id uuid references public.course_units(id) on delete set null,
  is_published boolean not null default false,
  max_questions integer not null default 40 check (max_questions between 1 and 40),
  default_questions integer not null default 20 check (default_questions between 1 and 40),
  pass_mark integer not null default 70 check (pass_mark between 1 and 100),
  seconds_per_question integer not null default 75 check (seconds_per_question between 15 and 600),
  cooldown_min_minutes integer not null default 30 check (cooldown_min_minutes between 0 and 1440),
  cooldown_max_minutes integer not null default 60 check (cooldown_max_minutes between 0 and 1440),
  created_by uuid default auth.uid() references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint exam_banks_cooldown_order check (cooldown_max_minutes >= cooldown_min_minutes)
);

create table if not exists public.exam_topics (
  id uuid primary key default gen_random_uuid(),
  bank_id uuid not null references public.exam_banks(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  description text,
  position integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists exam_topics_bank_idx on public.exam_topics (bank_id, position);

create table if not exists public.exam_questions (
  id uuid primary key default gen_random_uuid(),
  bank_id uuid not null references public.exam_banks(id) on delete cascade,
  topic_id uuid not null references public.exam_topics(id) on delete cascade,
  kind text not null default 'single' check (kind in ('single', 'multiple', 'true_false')),
  prompt text not null check (length(trim(prompt)) > 0),
  image_url text,
  -- [{"id": "a", "text": "..."}, ...]
  options jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 8),
  -- ["a", "c"]
  correct jsonb not null check (jsonb_typeof(correct) = 'array' and jsonb_array_length(correct) >= 1),
  explanation text,
  is_active boolean not null default true,
  needs_review boolean not null default false,
  review_note text,
  source text not null default 'manual' check (source in ('manual', 'ai', 'import')),
  created_by uuid default auth.uid() references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists exam_questions_topic_idx on public.exam_questions (topic_id, is_active);
create index if not exists exam_questions_bank_idx on public.exam_questions (bank_id, is_active);

create table if not exists public.exam_attempts (
  id uuid primary key default gen_random_uuid(),
  bank_id uuid not null references public.exam_banks(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  is_random boolean not null default false,
  topic_ids uuid[] not null default '{}',
  question_ids uuid[] not null,
  answers jsonb not null default '{}'::jsonb,
  started_at timestamptz not null default now(),
  deadline_at timestamptz not null,
  submitted_at timestamptz,
  duration_seconds integer,
  score integer,
  total integer,
  percent numeric(5, 2),
  passed boolean,
  cooldown_minutes integer,
  cooldown_until timestamptz,
  -- {"<topic id>": {"name": "...", "right": 3, "total": 5}}
  topic_results jsonb
);
create index if not exists exam_attempts_user_idx on public.exam_attempts (user_id, bank_id, started_at desc);
create index if not exists exam_attempts_bank_idx on public.exam_attempts (bank_id, submitted_at);

-- One row per marked question; feeds topic progress and analytics.
create table if not exists public.exam_attempt_answers (
  attempt_id uuid not null references public.exam_attempts(id) on delete cascade,
  question_id uuid not null references public.exam_questions(id) on delete cascade,
  bank_id uuid not null references public.exam_banks(id) on delete cascade,
  topic_id uuid not null references public.exam_topics(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  is_correct boolean not null,
  answered boolean not null,
  created_at timestamptz not null default now(),
  primary key (attempt_id, question_id)
);
create index if not exists exam_attempt_answers_user_idx on public.exam_attempt_answers (user_id, bank_id, topic_id);
create index if not exists exam_attempt_answers_bank_idx on public.exam_attempt_answers (bank_id, topic_id);
create index if not exists exam_attempt_answers_question_idx on public.exam_attempt_answers (question_id);

-- Coordinator lifts a student's cooldown early.
create table if not exists public.exam_cooldown_resets (
  bank_id uuid not null references public.exam_banks(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  reset_at timestamptz not null default now(),
  reset_by uuid default auth.uid() references public.users(id) on delete set null,
  primary key (bank_id, user_id)
);

create table if not exists public.past_papers (
  id uuid primary key default gen_random_uuid(),
  course_unit_id uuid not null references public.course_units(id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  year integer check (year is null or year between 1950 and 2100),
  session_label text,
  file_path text not null unique,
  file_name text not null,
  mime_type text,
  size_bytes bigint,
  uploaded_by uuid default auth.uid() references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists past_papers_unit_idx on public.past_papers (course_unit_id, year desc);

-- AI assistants. The API key is kept in a separate table that only the server
-- (service role) can read, so it never reaches a browser.
create table if not exists public.ai_assistants (
  id text primary key check (id in ('chela', 'crimson')),
  display_name text not null,
  enabled boolean not null default true,
  provider text not null default 'nvidia' check (provider in ('nvidia', 'gemini', 'openrouter', 'claude')),
  model text not null default 'nvidia/nemotron-3.5-lightning-30b-a3b',
  instructions text not null default '',
  allowed text not null default '',
  forbidden text not null default '',
  daily_limit integer not null default 30 check (daily_limit between 0 and 1000),
  max_reply_tokens integer not null default 700 check (max_reply_tokens between 100 and 4000),
  temperature numeric(3, 2) not null default 0.4 check (temperature between 0 and 1.5),
  updated_by uuid references public.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.ai_assistant_secrets (
  assistant_id text primary key references public.ai_assistants(id) on delete cascade,
  api_key text,
  updated_at timestamptz not null default now()
);

create table if not exists public.ai_usage (
  id bigint generated always as identity primary key,
  assistant_id text not null references public.ai_assistants(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  kind text not null default 'chat',
  created_at timestamptz not null default now()
);
create index if not exists ai_usage_user_idx on public.ai_usage (assistant_id, user_id, created_at desc);

insert into public.ai_assistants (id, display_name, provider, model, instructions, allowed, forbidden, daily_limit)
values
  (
    'chela', 'Chela', 'nvidia', 'nvidia/nemotron-3.5-lightning-30b-a3b',
    'You are Chela, a friendly and patient study buddy for university students preparing for exams. Explain ideas simply with short examples, check understanding with a quick question, and encourage the student.',
    'Explain concepts from the student''s question banks and topics. Explain why an answer in a finished test review is right or wrong. Give study tips and short practice questions. Summarise a topic.',
    'Do not write assignments, coursework or exam answers for students to hand in. Do not discuss topics unrelated to studying. Do not share personal opinions on politics or religion. Do not ask for or store personal information. Do not claim to be human.',
    30
  ),
  (
    'crimson', 'Crimson', 'gemini', 'gemini-2.5-flash',
    'You are Crimson, a university data-import assistant. Turn pasted student lists into structured rows.',
    'Extract full name, email, registration number, gender, course, faculty and university from the text given.',
    'Never invent missing emails or registration numbers. Never change values to make them pass validation.',
    200
  )
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Access helpers
-- ---------------------------------------------------------------------------

create or replace function public.exam_can_manage_unit(target_unit uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_coordinator_user()
    or (target_unit is not null and (
      exists (select 1 from public.course_units where id = target_unit and lecturer_id = auth.uid())
      or exists (select 1 from public.lecturers where id = auth.uid() and course_unit_id = target_unit)
    ));
$$;

create or replace function public.exam_is_enrolled(target_unit uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.student_course_units
    where user_id = auth.uid() and course_unit_id = target_unit and status = 'active'
  );
$$;

create or replace function public.exam_can_view_unit(target_unit uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.exam_is_enrolled(target_unit) or public.exam_can_manage_unit(target_unit);
$$;

create or replace function public.exam_can_manage_bank(target_bank uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.exam_banks b
    where b.id = target_bank and public.exam_can_manage_unit(b.course_unit_id)
  );
$$;

create or replace function public.exam_can_use_bank(target_bank uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.exam_banks b
    where b.id = target_bank
      and (
        public.exam_can_manage_unit(b.course_unit_id)
        or (b.is_published and auth.uid() is not null
            and (b.course_unit_id is null or public.exam_is_enrolled(b.course_unit_id)))
      )
  );
$$;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.exam_banks enable row level security;
alter table public.exam_topics enable row level security;
alter table public.exam_questions enable row level security;
alter table public.exam_attempts enable row level security;
alter table public.exam_attempt_answers enable row level security;
alter table public.exam_cooldown_resets enable row level security;
alter table public.past_papers enable row level security;
alter table public.ai_assistants enable row level security;
alter table public.ai_assistant_secrets enable row level security;
alter table public.ai_usage enable row level security;

drop policy if exists "Read usable banks" on public.exam_banks;
create policy "Read usable banks" on public.exam_banks
  for select to authenticated using (public.exam_can_use_bank(id));
drop policy if exists "Staff create banks" on public.exam_banks;
create policy "Staff create banks" on public.exam_banks
  for insert to authenticated with check (public.exam_can_manage_unit(course_unit_id));
drop policy if exists "Staff update banks" on public.exam_banks;
create policy "Staff update banks" on public.exam_banks
  for update to authenticated using (public.exam_can_manage_bank(id)) with check (public.exam_can_manage_unit(course_unit_id));
drop policy if exists "Staff delete banks" on public.exam_banks;
create policy "Staff delete banks" on public.exam_banks
  for delete to authenticated using (public.exam_can_manage_bank(id));

drop policy if exists "Read topics of usable banks" on public.exam_topics;
create policy "Read topics of usable banks" on public.exam_topics
  for select to authenticated using (public.exam_can_use_bank(bank_id));
drop policy if exists "Staff manage topics" on public.exam_topics;
create policy "Staff manage topics" on public.exam_topics
  for all to authenticated using (public.exam_can_manage_bank(bank_id)) with check (public.exam_can_manage_bank(bank_id));

-- Questions hold the answer key: staff only.
drop policy if exists "Staff manage questions" on public.exam_questions;
create policy "Staff manage questions" on public.exam_questions
  for all to authenticated using (public.exam_can_manage_bank(bank_id)) with check (public.exam_can_manage_bank(bank_id));

drop policy if exists "Read own attempts or as staff" on public.exam_attempts;
create policy "Read own attempts or as staff" on public.exam_attempts
  for select to authenticated using (user_id = (select auth.uid()) or public.exam_can_manage_bank(bank_id));
drop policy if exists "Staff delete attempts" on public.exam_attempts;
create policy "Staff delete attempts" on public.exam_attempts
  for delete to authenticated using (public.exam_can_manage_bank(bank_id));

drop policy if exists "Read own answers or as staff" on public.exam_attempt_answers;
create policy "Read own answers or as staff" on public.exam_attempt_answers
  for select to authenticated using (user_id = (select auth.uid()) or public.exam_can_manage_bank(bank_id));

drop policy if exists "Staff read cooldown resets" on public.exam_cooldown_resets;
create policy "Staff read cooldown resets" on public.exam_cooldown_resets
  for select to authenticated using (user_id = (select auth.uid()) or public.exam_can_manage_bank(bank_id));

drop policy if exists "Read past papers for your units" on public.past_papers;
create policy "Read past papers for your units" on public.past_papers
  for select to authenticated using (public.exam_can_view_unit(course_unit_id));
drop policy if exists "Staff add past papers" on public.past_papers;
create policy "Staff add past papers" on public.past_papers
  for insert to authenticated with check (public.exam_can_manage_unit(course_unit_id));
drop policy if exists "Staff edit past papers" on public.past_papers;
create policy "Staff edit past papers" on public.past_papers
  for update to authenticated using (public.exam_can_manage_unit(course_unit_id)) with check (public.exam_can_manage_unit(course_unit_id));
drop policy if exists "Staff remove past papers" on public.past_papers;
create policy "Staff remove past papers" on public.past_papers
  for delete to authenticated using (public.exam_can_manage_unit(course_unit_id));

-- Assistant settings are readable by signed-in users (students see Chela's name and
-- whether she is on); only coordinators change them. Secrets and usage have no client
-- policies at all: the server uses the service role.
drop policy if exists "Signed-in users read assistants" on public.ai_assistants;
create policy "Signed-in users read assistants" on public.ai_assistants
  for select to authenticated using (true);
drop policy if exists "Coordinators update assistants" on public.ai_assistants;
create policy "Coordinators update assistants" on public.ai_assistants
  for update to authenticated using (public.is_coordinator_user()) with check (public.is_coordinator_user());

-- ---------------------------------------------------------------------------
-- Marking helpers
-- ---------------------------------------------------------------------------

create or replace function public.exam_answer_is_correct(chosen jsonb, correct jsonb)
returns boolean language sql immutable as $$
  select coalesce(jsonb_typeof(chosen) = 'array', false)
    and (select coalesce(array_agg(distinct v order by v), '{}') from jsonb_array_elements_text(chosen) v)
      = (select coalesce(array_agg(distinct v order by v), '{}') from jsonb_array_elements_text(correct) v);
$$;

-- Question as shown while answering: no key, options shuffled (true/false kept in order).
create or replace function public.exam_public_question(q public.exam_questions)
returns jsonb language sql volatile set search_path = public as $$
  select jsonb_build_object(
    'id', q.id,
    'topic_id', q.topic_id,
    'topic_name', (select name from public.exam_topics where id = q.topic_id),
    'kind', q.kind,
    'prompt', q.prompt,
    'image_url', q.image_url,
    'select_count', jsonb_array_length(q.correct),
    'options', case
      when q.kind = 'true_false' then q.options
      else (select jsonb_agg(o order by random()) from jsonb_array_elements(q.options) o)
    end
  );
$$;

-- When the student may start the next test in a bank (null = now).
create or replace function public.exam_next_allowed_at(target_bank uuid, target_user uuid)
returns timestamptz language sql stable security definer set search_path = public as $$
  select case
    when last.cooldown_until is null then null
    when last.cooldown_until <= now() then null
    when exists (
      select 1 from public.exam_cooldown_resets r
      where r.bank_id = target_bank and r.user_id = target_user and r.reset_at >= last.submitted_at
    ) then null
    else last.cooldown_until
  end
  from (select 1) dummy
  left join lateral (
    select a.cooldown_until, a.submitted_at from public.exam_attempts a
    where a.bank_id = target_bank and a.user_id = target_user and a.submitted_at is not null
    order by a.submitted_at desc limit 1
  ) last on true;
$$;

-- Full marked review of a submitted attempt.
create or replace function public.exam_attempt_review(target_attempt uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'attempt_id', a.id,
    'bank_id', a.bank_id,
    'bank_title', b.title,
    'is_random', a.is_random,
    'started_at', a.started_at,
    'submitted_at', a.submitted_at,
    'duration_seconds', a.duration_seconds,
    'score', a.score,
    'total', a.total,
    'percent', a.percent,
    'passed', a.passed,
    'pass_mark', b.pass_mark,
    'cooldown_minutes', a.cooldown_minutes,
    'cooldown_until', public.exam_next_allowed_at(a.bank_id, a.user_id),
    'topic_results', coalesce(a.topic_results, '{}'::jsonb),
    'questions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id,
        'topic_id', q.topic_id,
        'topic_name', t.name,
        'kind', q.kind,
        'prompt', q.prompt,
        'image_url', q.image_url,
        'options', q.options,
        'correct', q.correct,
        'chosen', coalesce(a.answers -> q.id::text, '[]'::jsonb),
        'is_correct', public.exam_answer_is_correct(a.answers -> q.id::text, q.correct),
        'explanation', q.explanation
      ) order by ord.n)
      from unnest(a.question_ids) with ordinality as ord(qid, n)
      join public.exam_questions q on q.id = ord.qid
      join public.exam_topics t on t.id = q.topic_id
    ), '[]'::jsonb)
  )
  from public.exam_attempts a
  join public.exam_banks b on b.id = a.bank_id
  where a.id = target_attempt;
$$;

-- Marks an attempt, records per-question results and sets the cooldown.
--
-- Cooldown = min + (max - min) x weight, where weight (0..1) grows with:
--   45%  test size (questions / bank maximum)
--   40%  how far below the pass mark the score was (0 when passed)
--   15%  rushing (average under 25 seconds per question)
-- So a short test that was passed waits about the minimum (30 min by default), and a
-- full 40-question test that was failed badly and rushed waits the maximum (60 min).
create or replace function public.exam_finalize_attempt(target_attempt uuid, submitted_answers jsonb)
returns void language plpgsql volatile security definer set search_path = public as $$
declare
  attempt public.exam_attempts;
  bank public.exam_banks;
  merged jsonb;
  right_count integer;
  question_total integer;
  pct numeric;
  did_pass boolean;
  took integer;
  weight numeric;
  minutes integer;
  per_topic jsonb;
begin
  select * into attempt from public.exam_attempts where id = target_attempt for update;
  if attempt.id is null or attempt.submitted_at is not null then return; end if;
  select * into bank from public.exam_banks where id = attempt.bank_id;

  merged := attempt.answers || coalesce(submitted_answers, '{}'::jsonb);
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into merged
  from jsonb_each(merged)
  where key in (select unnest(attempt.question_ids)::text) and jsonb_typeof(value) = 'array';

  insert into public.exam_attempt_answers (attempt_id, question_id, bank_id, topic_id, user_id, is_correct, answered)
  select attempt.id, q.id, q.bank_id, q.topic_id, attempt.user_id,
         public.exam_answer_is_correct(merged -> q.id::text, q.correct),
         coalesce(jsonb_array_length(merged -> q.id::text), 0) > 0
  from public.exam_questions q
  where q.id = any(attempt.question_ids)
  on conflict do nothing;

  select count(*) filter (where is_correct), count(*) into right_count, question_total
  from public.exam_attempt_answers where attempt_id = attempt.id;

  select coalesce(jsonb_object_agg(t.id::text, jsonb_build_object('name', t.name, 'right', x.r, 'total', x.n)), '{}'::jsonb)
    into per_topic
  from (
    select topic_id, count(*) filter (where is_correct) r, count(*) n
    from public.exam_attempt_answers where attempt_id = attempt.id group by topic_id
  ) x join public.exam_topics t on t.id = x.topic_id;

  pct := case when question_total > 0 then round(right_count * 100.0 / question_total, 2) else 0 end;
  did_pass := pct >= bank.pass_mark;
  took := greatest(1, least(extract(epoch from (now() - attempt.started_at))::integer,
                            extract(epoch from (attempt.deadline_at - attempt.started_at))::integer));

  weight := 0.45 * least(1, question_total::numeric / greatest(bank.max_questions, 1))
          + 0.40 * case when did_pass then 0 else (bank.pass_mark - pct) / bank.pass_mark end
          + 0.15 * greatest(0, least(1, (25 - took::numeric / greatest(question_total, 1)) / 25));
  minutes := round(bank.cooldown_min_minutes + (bank.cooldown_max_minutes - bank.cooldown_min_minutes) * least(1, greatest(0, weight)));

  update public.exam_attempts set
    answers = merged,
    submitted_at = now(),
    duration_seconds = took,
    score = right_count,
    total = question_total,
    percent = pct,
    passed = did_pass,
    cooldown_minutes = minutes,
    cooldown_until = now() + make_interval(mins => minutes),
    topic_results = per_topic
  where id = attempt.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Student functions
-- ---------------------------------------------------------------------------

-- Builds a test: chosen topics (or every active topic when random), 1..max questions,
-- spread evenly across the topics. Any unfinished earlier test is marked first.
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

  -- Close tests that were left unfinished; they count, so leaving is not a way around the cooldown.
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

  -- Round-robin across topics so each chosen topic gets a fair share.
  select array_agg(id) into picked from (
    select id from (
      select q.id, row_number() over (partition by q.topic_id order by random()) rn
      from public.exam_questions q
      where q.bank_id = target_bank and q.is_active and q.topic_id = any(topics)
    ) ranked
    order by rn, random()
    limit wanted
  ) chosen;

  if picked is null then raise exception 'There are no questions in the chosen topics yet.'; end if;

  -- Shuffle the final order so topics are mixed.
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

create or replace function public.submit_exam_attempt(target_attempt uuid, submitted_answers jsonb default '{}'::jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  if not exists (select 1 from public.exam_attempts where id = target_attempt and user_id = auth.uid()) then
    raise exception 'Test not found.';
  end if;
  perform public.exam_finalize_attempt(target_attempt, submitted_answers);
  return public.exam_attempt_review(target_attempt);
end;
$$;

create or replace function public.get_exam_attempt_review(target_attempt uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  attempt public.exam_attempts;
begin
  select * into attempt from public.exam_attempts where id = target_attempt;
  if attempt.id is null or not (attempt.user_id = auth.uid() or public.exam_can_manage_bank(attempt.bank_id)) then
    raise exception 'Test not found.';
  end if;
  if attempt.submitted_at is null then raise exception 'This test has not been submitted yet.'; end if;
  return public.exam_attempt_review(target_attempt);
end;
$$;

-- Topics with question counts, the student's per-topic record, wins/losses and cooldown.
create or replace function public.exam_my_progress(target_bank uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.exam_can_use_bank(target_bank) then raise exception 'You do not have access to this question bank.'; end if;
  return jsonb_build_object(
    'next_allowed_at', public.exam_next_allowed_at(target_bank, auth.uid()),
    'topics', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id,
        'name', t.name,
        'description', t.description,
        'question_count', (select count(*) from public.exam_questions q where q.topic_id = t.id and q.is_active),
        'answered', coalesce(s.n, 0),
        'correct', coalesce(s.r, 0),
        'recent_percent', s.recent
      ) order by t.position, t.name)
      from public.exam_topics t
      left join lateral (
        select count(*) n, count(*) filter (where is_correct) r,
          (select round(avg(case when x.is_correct then 100 else 0 end))
             from (select is_correct from public.exam_attempt_answers
                   where user_id = auth.uid() and topic_id = t.id order by created_at desc limit 10) x) recent
        from public.exam_attempt_answers a where a.user_id = auth.uid() and a.topic_id = t.id
      ) s on true
      where t.bank_id = target_bank and t.is_active
    ), '[]'::jsonb),
    'attempts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'is_random', a.is_random, 'submitted_at', a.submitted_at, 'score', a.score,
        'total', a.total, 'percent', a.percent, 'passed', a.passed, 'duration_seconds', a.duration_seconds,
        'topic_count', cardinality(a.topic_ids)
      ) order by a.submitted_at desc)
      from public.exam_attempts a
      where a.bank_id = target_bank and a.user_id = auth.uid() and a.submitted_at is not null
    ), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Staff functions
-- ---------------------------------------------------------------------------

create or replace function public.exam_bank_analytics(target_bank uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.exam_can_manage_bank(target_bank) then raise exception 'Only staff can see analytics for this bank.'; end if;
  return jsonb_build_object(
    'summary', (
      select jsonb_build_object(
        'students', count(distinct user_id),
        'attempts', count(*),
        'average', round(avg(percent)),
        'pass_rate', round(100.0 * count(*) filter (where passed) / nullif(count(*), 0)),
        'questions_answered', coalesce(sum(total), 0)
      )
      from public.exam_attempts where bank_id = target_bank and submitted_at is not null
    ),
    'topics', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'name', t.name,
        'question_count', (select count(*) from public.exam_questions q where q.topic_id = t.id and q.is_active),
        'answered', coalesce(s.n, 0), 'correct', coalesce(s.r, 0), 'students', coalesce(s.u, 0),
        'percent', case when s.n > 0 then round(100.0 * s.r / s.n) end
      ) order by t.position, t.name)
      from public.exam_topics t
      left join lateral (
        select count(*) n, count(*) filter (where is_correct) r, count(distinct user_id) u
        from public.exam_attempt_answers a where a.topic_id = t.id
      ) s on true
      where t.bank_id = target_bank
    ), '[]'::jsonb),
    'trend', coalesce((
      select jsonb_agg(jsonb_build_object('day', d, 'attempts', n, 'average', avg_pct, 'pass_rate', pr) order by d)
      from (
        select (submitted_at at time zone 'Africa/Kampala')::date d, count(*) n, round(avg(percent)) avg_pct,
               round(100.0 * count(*) filter (where passed) / count(*)) pr
        from public.exam_attempts
        where bank_id = target_bank and submitted_at is not null and submitted_at > now() - interval '90 days'
        group by 1
      ) days
    ), '[]'::jsonb),
    'students', coalesce((
      select jsonb_agg(row_to_json(s)::jsonb order by s.average desc nulls last)
      from (
        select u.id, u.full_name, u.student_registration_number as reg_number,
          count(a.id) attempts,
          count(a.id) filter (where a.passed) wins,
          count(a.id) filter (where not a.passed) losses,
          round(avg(a.percent)) average,
          max(a.percent) best,
          max(a.submitted_at) last_attempt,
          public.exam_next_allowed_at(target_bank, u.id) cooldown_until,
          (select jsonb_agg(jsonb_build_object('topic_id', x.topic_id, 'name', t.name, 'answered', x.n, 'correct', x.r,
                    'percent', round(100.0 * x.r / x.n)) order by t.position)
             from (select topic_id, count(*) n, count(*) filter (where is_correct) r
                   from public.exam_attempt_answers where user_id = u.id and bank_id = target_bank group by topic_id) x
             join public.exam_topics t on t.id = x.topic_id) topics
        from public.users u
        join public.exam_attempts a on a.user_id = u.id and a.bank_id = target_bank and a.submitted_at is not null
        group by u.id
      ) s
    ), '[]'::jsonb),
    'hardest_questions', coalesce((
      select jsonb_agg(row_to_json(h)::jsonb)
      from (
        select q.id, q.prompt, t.name topic, count(*) answered,
               round(100.0 * count(*) filter (where a.is_correct) / count(*)) percent
        from public.exam_attempt_answers a
        join public.exam_questions q on q.id = a.question_id
        join public.exam_topics t on t.id = q.topic_id
        where a.bank_id = target_bank
        group by q.id, q.prompt, t.name
        having count(*) >= 3
        order by 5 asc, 4 desc
        limit 10
      ) h
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.exam_reset_cooldown(target_bank uuid, target_user uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.exam_can_manage_bank(target_bank) then raise exception 'Only staff can reset cooldowns.'; end if;
  insert into public.exam_cooldown_resets (bank_id, user_id, reset_at, reset_by)
  values (target_bank, target_user, now(), auth.uid())
  on conflict (bank_id, user_id) do update set reset_at = now(), reset_by = auth.uid();
end;
$$;

-- Clears results for a bank (everyone, or one student). Questions are kept.
create or replace function public.exam_reset_progress(target_bank uuid, target_user uuid default null)
returns integer language plpgsql volatile security definer set search_path = public as $$
declare
  removed integer;
begin
  if not public.exam_can_manage_bank(target_bank) then raise exception 'Only staff can reset progress.'; end if;
  delete from public.exam_attempts
  where bank_id = target_bank and (target_user is null or user_id = target_user);
  get diagnostics removed = row_count;
  return removed;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function public.exam_attempt_review(uuid) from public, anon, authenticated;
revoke all on function public.exam_finalize_attempt(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.exam_public_question(public.exam_questions) from public, anon, authenticated;
revoke all on function public.exam_next_allowed_at(uuid, uuid) from public, anon, authenticated;

grant execute on function public.exam_can_manage_unit(uuid) to authenticated;
grant execute on function public.exam_is_enrolled(uuid) to authenticated;
grant execute on function public.exam_can_view_unit(uuid) to authenticated;
grant execute on function public.exam_can_manage_bank(uuid) to authenticated;
grant execute on function public.exam_can_use_bank(uuid) to authenticated;
grant execute on function public.exam_answer_is_correct(jsonb, jsonb) to authenticated;
grant execute on function public.start_exam_attempt(uuid, uuid[], integer) to authenticated;
grant execute on function public.submit_exam_attempt(uuid, jsonb) to authenticated;
grant execute on function public.get_exam_attempt_review(uuid) to authenticated;
grant execute on function public.exam_my_progress(uuid) to authenticated;
grant execute on function public.exam_bank_analytics(uuid) to authenticated;
grant execute on function public.exam_reset_cooldown(uuid, uuid) to authenticated;
grant execute on function public.exam_reset_progress(uuid, uuid) to authenticated;
revoke execute on function public.start_exam_attempt(uuid, uuid[], integer) from anon;
revoke execute on function public.submit_exam_attempt(uuid, jsonb) from anon;
revoke execute on function public.get_exam_attempt_review(uuid) from anon;
revoke execute on function public.exam_my_progress(uuid) from anon;
revoke execute on function public.exam_bank_analytics(uuid) from anon;
revoke execute on function public.exam_reset_cooldown(uuid, uuid) from anon;
revoke execute on function public.exam_reset_progress(uuid, uuid) from anon;

-- ---------------------------------------------------------------------------
-- Storage: past papers (private, path "<course unit id>/<file>") and question
-- images (public read, path "<user id>/<file>").
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit)
values ('past-papers', 'past-papers', false, 26214400)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('exam-media', 'exam-media', true, 5242880, array['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
on conflict (id) do nothing;

create or replace function public.exam_unit_from_path(object_name text)
returns uuid language plpgsql immutable as $$
begin
  return split_part(object_name, '/', 1)::uuid;
exception when others then
  return null;
end;
$$;
grant execute on function public.exam_unit_from_path(text) to authenticated;

drop policy if exists "Read past paper files for your units" on storage.objects;
create policy "Read past paper files for your units" on storage.objects
  for select to authenticated
  using (bucket_id = 'past-papers' and public.exam_can_view_unit(public.exam_unit_from_path(name)));
drop policy if exists "Staff upload past paper files" on storage.objects;
create policy "Staff upload past paper files" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'past-papers' and public.exam_can_manage_unit(public.exam_unit_from_path(name)));
drop policy if exists "Staff delete past paper files" on storage.objects;
create policy "Staff delete past paper files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'past-papers' and public.exam_can_manage_unit(public.exam_unit_from_path(name)));
drop policy if exists "Upload your own exam images" on storage.objects;
create policy "Upload your own exam images" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'exam-media' and split_part(name, '/', 1) = (select auth.uid())::text);
drop policy if exists "Delete your own exam images" on storage.objects;
create policy "Delete your own exam images" on storage.objects
  for delete to authenticated
  using (bucket_id = 'exam-media' and split_part(name, '/', 1) = (select auth.uid())::text);

-- New functions inherit EXECUTE for PUBLIC (which includes anon). Exam functions are for signed-in users only.
do $$
declare f text;
begin
  foreach f in array array[
    'public.exam_can_manage_unit(uuid)', 'public.exam_is_enrolled(uuid)', 'public.exam_can_view_unit(uuid)',
    'public.exam_can_manage_bank(uuid)', 'public.exam_can_use_bank(uuid)', 'public.exam_answer_is_correct(jsonb, jsonb)',
    'public.start_exam_attempt(uuid, uuid[], integer)', 'public.submit_exam_attempt(uuid, jsonb)',
    'public.get_exam_attempt_review(uuid)', 'public.exam_my_progress(uuid)', 'public.exam_bank_analytics(uuid)',
    'public.exam_reset_cooldown(uuid, uuid)', 'public.exam_reset_progress(uuid, uuid)', 'public.exam_unit_from_path(text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

alter function public.exam_answer_is_correct(jsonb, jsonb) set search_path = public;
alter function public.exam_unit_from_path(text) set search_path = public;
