-- Help centre: sections (e.g. "Lab guides", "eNSP installation") hold articles with written
-- steps and attached files. Students read published content; staff write it.

create or replace function public.help_can_manage()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.users
    where id = auth.uid()
      and (role::text in ('admin', 'coordinator', 'lecturer') or status in ('admin', 'coordinator'))
  );
$$;

revoke execute on function public.help_can_manage() from public, anon;
grant execute on function public.help_can_manage() to authenticated;

create table if not exists public.help_sections (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) > 0),
  description text,
  icon text not null default 'book',
  sort_order integer not null default 0,
  is_published boolean not null default true,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.help_articles (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.help_sections(id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  summary text,
  body text not null default '',
  -- Which devices this applies to, e.g. {"windows-11","mac-apple-silicon"}. Empty = everyone.
  platforms text[] not null default '{}',
  sort_order integer not null default 0,
  is_published boolean not null default true,
  created_by uuid references public.users(id) on delete set null,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists help_articles_section_idx on public.help_articles (section_id, sort_order);

create table if not exists public.help_files (
  id uuid primary key default gen_random_uuid(),
  article_id uuid not null references public.help_articles(id) on delete cascade,
  file_path text not null,
  file_name text not null,
  mime_type text,
  size_bytes bigint,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists help_files_article_idx on public.help_files (article_id);

alter table public.help_sections enable row level security;
alter table public.help_articles enable row level security;
alter table public.help_files enable row level security;

drop policy if exists "Read published help sections" on public.help_sections;
create policy "Read published help sections" on public.help_sections
  for select to authenticated using (is_published or public.help_can_manage());
drop policy if exists "Staff manage help sections" on public.help_sections;
create policy "Staff manage help sections" on public.help_sections
  for all to authenticated using (public.help_can_manage()) with check (public.help_can_manage());

drop policy if exists "Read published help articles" on public.help_articles;
create policy "Read published help articles" on public.help_articles
  for select to authenticated using (
    public.help_can_manage()
    or (is_published and exists (select 1 from public.help_sections s where s.id = section_id and s.is_published))
  );
drop policy if exists "Staff manage help articles" on public.help_articles;
create policy "Staff manage help articles" on public.help_articles
  for all to authenticated using (public.help_can_manage()) with check (public.help_can_manage());

drop policy if exists "Read files of readable help articles" on public.help_files;
create policy "Read files of readable help articles" on public.help_files
  for select to authenticated using (exists (select 1 from public.help_articles a where a.id = article_id));
drop policy if exists "Staff manage help files" on public.help_files;
create policy "Staff manage help files" on public.help_files
  for all to authenticated using (public.help_can_manage()) with check (public.help_can_manage());

grant select, insert, update, delete on public.help_sections, public.help_articles, public.help_files to authenticated;

-- Files live in a private bucket; signed-in users can download, staff can upload and delete.
insert into storage.buckets (id, name, public, file_size_limit)
values ('help-files', 'help-files', false, 52428800)
on conflict (id) do nothing;

drop policy if exists "Signed-in users read help files" on storage.objects;
create policy "Signed-in users read help files" on storage.objects
  for select to authenticated using (bucket_id = 'help-files');
drop policy if exists "Staff upload help files" on storage.objects;
create policy "Staff upload help files" on storage.objects
  for insert to authenticated with check (bucket_id = 'help-files' and public.help_can_manage());
drop policy if exists "Staff delete help files" on storage.objects;
create policy "Staff delete help files" on storage.objects
  for delete to authenticated using (bucket_id = 'help-files' and public.help_can_manage());
