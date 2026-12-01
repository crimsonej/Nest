-- Staff can temporarily pause a student's account. A paused student only sees a page saying
-- "Account temporarily paused": who paused it and when is kept here, readable by staff only.

create table if not exists public.account_pauses (
  user_id uuid primary key references public.users(id) on delete cascade,
  paused_by uuid references public.users(id) on delete set null,
  paused_at timestamptz not null default now()
);

alter table public.account_pauses enable row level security;

-- Who may pause or unpause this account:
--   admins and coordinators: any student (including selected coordinators);
--   lecturers: students enrolled in one of their course units.
-- Staff accounts (coordinators, admins, lecturers) can never be paused.
create or replace function public.can_pause_account(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  with me as (
    select role::text as role, coalesce(status, 'normal') as status from public.users where id = auth.uid()
  ), them as (
    select role::text as role, coalesce(status, 'normal') as status from public.users where id = target
  )
  select
    target is not null
    and target <> auth.uid()
    and exists (select 1 from them where role = 'student' and status in ('normal', 'selected_coordinator'))
    and not exists (select 1 from public.lecturers where id = target)
    and (
      exists (select 1 from me where role in ('admin', 'coordinator') or status in ('admin', 'coordinator'))
      or (
        exists (select 1 from me where role = 'lecturer')
        and exists (
          select 1
          from public.student_course_units scu
          join public.course_units cu on cu.id = scu.course_unit_id
          where scu.user_id = target
            and scu.status = 'active'
            and (
              cu.lecturer_id = auth.uid()
              or cu.id in (select l.course_unit_id from public.lecturers l where l.id = auth.uid())
            )
        )
      )
    );
$$;

drop policy if exists "Staff can see pauses" on public.account_pauses;
create policy "Staff can see pauses" on public.account_pauses
  for select to authenticated
  using (
    public.is_admin_user()
    or public.is_lecturer_user()
    or exists (select 1 from public.users where id = auth.uid() and (role::text = 'coordinator' or status = 'coordinator'))
  );

drop policy if exists "Allowed staff can pause" on public.account_pauses;
create policy "Allowed staff can pause" on public.account_pauses
  for insert to authenticated
  with check (public.can_pause_account(user_id) and paused_by = auth.uid());

drop policy if exists "Allowed staff can unpause" on public.account_pauses;
create policy "Allowed staff can unpause" on public.account_pauses
  for delete to authenticated
  using (public.can_pause_account(user_id));

-- The only thing a student can learn: whether their own account is paused.
create or replace function public.am_i_paused()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.account_pauses where user_id = auth.uid());
$$;

create or replace function public.is_account_paused(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.account_pauses where user_id = target);
$$;

revoke execute on function public.can_pause_account(uuid) from public, anon;
revoke execute on function public.am_i_paused() from public, anon;
revoke execute on function public.is_account_paused(uuid) from public, anon;
grant execute on function public.can_pause_account(uuid) to authenticated;
grant execute on function public.am_i_paused() to authenticated;
grant execute on function public.is_account_paused(uuid) to service_role;
revoke execute on function public.is_account_paused(uuid) from authenticated;

grant select, insert, delete on public.account_pauses to authenticated;

-- A paused student cannot start practice tests even by calling the database directly.
create or replace function public.block_paused_exam_attempt()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.account_pauses where user_id = new.user_id) then
    raise exception 'Account temporarily paused';
  end if;
  return new;
end;
$$;

drop trigger if exists block_paused_exam_attempt on public.exam_attempts;
create trigger block_paused_exam_attempt
  before insert on public.exam_attempts
  for each row execute function public.block_paused_exam_attempt();
