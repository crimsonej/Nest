-- Students still missing a group, one row per group coursework they need one for, limited to
-- the units the caller may run (faculty-owned and shared units; lecturers and SCs their own).
create or replace function public.nest_students_missing_groups()
returns table (
  id uuid, full_name text, email text, student_registration_number text, course text,
  coursework_id uuid, coursework_title text, course_unit_id uuid, course_unit_code text
)
language sql stable security definer set search_path = public as $$
  select u.id, u.full_name, u.email, u.student_registration_number, u.course,
         cw.id, cw.title, cu.id, cu.code
  from public.courseworks cw
  join public.course_units cu on cu.id = cw.course_unit_id and cu.is_active
  join public.student_course_units e on e.course_unit_id = cu.id and e.status = 'active'
  join public.users u on u.id = e.user_id
    and u.role::text = 'student' and coalesce(u.status, 'normal') not in ('coordinator', 'admin')
  where coalesce(cw.work_style, 'group_work') <> 'personal'
    and (public.viewing_semester_id() is null or cu.semester_id = public.viewing_semester_id())
    and public.nest_can_run_unit(cu.id)
    and (
      public.is_admin_user()
      or not public.nest_is_faculty_coordinator()
      or public.nest_unit_owner(cu.id) = public.nest_my_faculty()
      or u.faculty_id = public.nest_my_faculty()
    )
    and not exists (
      select 1 from public.group_members gm join public.groups g on g.id = gm.group_id
      where g.coursework_id = cw.id and gm.user_id = u.id
    )
  order by u.full_name, cu.code;
$$;
revoke execute on function public.nest_students_missing_groups() from public, anon;
grant execute on function public.nest_students_missing_groups() to authenticated;
