-- Chela chat sessions: conversations survive a page refresh and can be reopened later.
-- Each person sees only their own chats.

create table if not exists public.chela_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade default auth.uid(),
  title text not null default 'New chat',
  -- 'study' (Exam Prep), 'help' (Help page) or 'staff' (coordinator workspace)
  context text not null default 'study' check (context in ('study', 'help', 'staff')),
  bank_id uuid references public.exam_banks(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists chela_sessions_user_idx on public.chela_sessions (user_id, context, updated_at desc);

create table if not exists public.chela_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.chela_sessions(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  created_at timestamptz not null default now()
);

create index if not exists chela_messages_session_idx on public.chela_messages (session_id, created_at);

alter table public.chela_sessions enable row level security;
alter table public.chela_messages enable row level security;

drop policy if exists "Own chela sessions" on public.chela_sessions;
create policy "Own chela sessions" on public.chela_sessions
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "Own chela messages" on public.chela_messages;
create policy "Own chela messages" on public.chela_messages
  for all to authenticated
  using (exists (select 1 from public.chela_sessions s where s.id = session_id and s.user_id = auth.uid()))
  with check (exists (select 1 from public.chela_sessions s where s.id = session_id and s.user_id = auth.uid()));

grant select, insert, update, delete on public.chela_sessions, public.chela_messages to authenticated;
