-- Selected coordinators manage particular course units, so they can pause students enrolled in
-- those units (but not other selected coordinators or staff).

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
    select role::text as role, coalesce(status, 'normal') as status, coalesce(selected_coordinator, false) as is_sc
    from public.users where id = target
  )
  select
    target is not null
    and target <> auth.uid()
    and exists (select 1 from them where role = 'student' and status in ('normal', 'selected_coordinator'))
    and not exists (select 1 from public.lecturers where id = target)
    and (
      -- Coordinators and admins: any student.
      exists (select 1 from me where role in ('admin', 'coordinator') or status in ('admin', 'coordinator'))
      -- Lecturers: students in their course unit.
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
      -- Selected coordinators: ordinary students in the course units they manage.
      or (
        exists (select 1 from public.selected_coordinators sc where sc.user_id = auth.uid())
        and exists (select 1 from them where status = 'normal' and not is_sc)
        and not exists (select 1 from public.selected_coordinators sc where sc.user_id = target)
        and exists (
          select 1
          from public.student_course_units scu
          join public.selected_coordinators sc on sc.course_unit_id = scu.course_unit_id and sc.user_id = auth.uid()
          where scu.user_id = target and scu.status = 'active'
        )
      )
    );
$$;

-- Everyone who can pause a student can see whether that student is paused.
drop policy if exists "Staff can see pauses" on public.account_pauses;
create policy "Staff can see pauses" on public.account_pauses
  for select to authenticated
  using (
    public.is_admin_user()
    or public.is_lecturer_user()
    or exists (select 1 from public.users where id = auth.uid() and (role::text = 'coordinator' or status = 'coordinator'))
    or public.can_pause_account(user_id)
  );

-- The students the signed-in user may pause, so the pause button only shows where it works.
create or replace function public.pausable_student_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select u.id from public.users u
  where u.role::text = 'student' and public.can_pause_account(u.id);
$$;

revoke execute on function public.pausable_student_ids() from public, anon;
grant execute on function public.pausable_student_ids() to authenticated;
