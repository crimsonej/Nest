-- Chela autopilot: a scheduled job wakes Chela every two hours. For each question bank she
-- writes suggested questions where topics are running low or students have seen most of
-- them, and once a day posts a short note on how students are doing. Everything she does is
-- logged in chela_activity for coordinators. Suggestions still need staff approval.

create extension if not exists pg_cron;
create extension if not exists pg_net;

alter table public.ai_assistants add column if not exists autopilot_enabled boolean not null default true;
alter table public.ai_assistants add column if not exists autopilot_max_per_run integer not null default 10 check (autopilot_max_per_run between 1 and 40);
alter table public.ai_assistants add column if not exists autopilot_daily_insights boolean not null default true;
alter table public.ai_assistants add column if not exists autopilot_last_run_at timestamptz;
alter table public.ai_assistants add column if not exists autopilot_last_result text;

create table if not exists public.chela_activity (
  id bigint generated always as identity primary key,
  bank_id uuid references public.exam_banks(id) on delete cascade,
  kind text not null check (kind in ('autopilot', 'suggestions', 'insight', 'error', 'info')),
  title text not null,
  body text,
  data jsonb,
  created_at timestamptz not null default now()
);
create index if not exists chela_activity_created_idx on public.chela_activity (created_at desc);
create index if not exists chela_activity_bank_idx on public.chela_activity (bank_id, kind, created_at desc);

alter table public.chela_activity enable row level security;
drop policy if exists "Staff read Chela activity" on public.chela_activity;
create policy "Staff read Chela activity" on public.chela_activity
  for select to authenticated
  using (public.is_coordinator_user() or (bank_id is not null and public.exam_can_manage_bank(bank_id)));

-- Where the scheduler sends its wake-up call, and the token it proves itself with.
-- Server only (no client policies).
create table if not exists public.chela_autopilot_config (
  id integer primary key default 1 check (id = 1),
  site_url text not null default 'https://nest-df6.pages.dev',
  token text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  updated_at timestamptz not null default now()
);
insert into public.chela_autopilot_config (id) values (1) on conflict (id) do nothing;
alter table public.chela_autopilot_config enable row level security;

-- Let the server (service role) read analytics and freshness for autopilot.
create or replace function public.exam_is_service_role()
returns boolean language sql stable as $$
  select coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') = 'service_role'
$$;

do $$
declare
  def text;
begin
  -- exam_bank_analytics
  select pg_get_functiondef('public.exam_bank_analytics(uuid)'::regprocedure) into def;
  def := replace(def, 'if not public.exam_can_manage_bank(target_bank) then raise exception ''Only staff can see analytics for this bank.''',
                      'if not (public.exam_can_manage_bank(target_bank) or public.exam_is_service_role()) then raise exception ''Only staff can see analytics for this bank.''');
  execute def;
  -- exam_bank_freshness
  select pg_get_functiondef('public.exam_bank_freshness(uuid)'::regprocedure) into def;
  def := replace(def, 'if not public.exam_can_manage_bank(target_bank) then raise exception ''Only staff can see this.''',
                      'if not (public.exam_can_manage_bank(target_bank) or public.exam_is_service_role()) then raise exception ''Only staff can see this.''');
  execute def;
end $$;

grant execute on function public.exam_bank_analytics(uuid) to service_role;
grant execute on function public.exam_bank_freshness(uuid) to service_role;

-- Wake Chela every two hours (at minute 7 to avoid the top-of-hour rush).
select cron.unschedule(jobid) from cron.job where jobname = 'chela-autopilot';
select cron.schedule(
  'chela-autopilot',
  '7 */2 * * *',
  $cron$
    select net.http_post(
      url := (select site_url from public.chela_autopilot_config where id = 1) || '/api/chela/autopilot',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-chela-token', (select token from public.chela_autopilot_config where id = 1)),
      body := '{"source":"schedule"}'::jsonb,
      timeout_milliseconds := 120000
    );
  $cron$
);
