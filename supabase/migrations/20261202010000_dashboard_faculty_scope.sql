-- Coordinator dashboard, scoped to the coordinator's faculty (admins see everything), for the
-- semester being viewed. Figures:
--   activeCourseUnits  units owned by or shared with the faculty
--   totalCourses       the faculty's courses
--   totalStudents      the faculty's students (not counting coordinators)
--   totalGroups        forming or active groups in those units
--   formation          for every group-work coursework, each enrolled student is one "place";
--                      formationRate = places filled / places, unassignedStudents = students
--                      missing a group in at least one of them
--   pendingJoinRequests  waiting requests to join groups in those units
-- In a shared unit, the owning faculty counts all its students; the sharing faculty counts
-- only its own.

create or replace function public.coordinator_dashboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  is_admin boolean := public.is_admin_user();
  fac uuid := public.nest_my_faculty();
  sem uuid := public.viewing_semester_id();
  result jsonb;
begin
  if not (is_admin or public.nest_is_faculty_coordinator()) then
    raise exception 'Not allowed';
  end if;

  with scope_units as (
    select cu.id, public.nest_unit_owner(cu.id) as owner
    from public.course_units cu
    where cu.is_active
      and (sem is null or cu.semester_id = sem)
      and (is_admin or public.nest_unit_in_faculty(cu.id, fac))
  ),
  scope_students as (
    select u.id, u.full_name, u.email, u.student_registration_number, u.course, u.whatsapp_phone, u.faculty_id
    from public.users u
    where u.role::text = 'student' and coalesce(u.status, 'normal') not in ('coordinator', 'admin')
      and (is_admin or u.faculty_id = fac)
  ),
  group_work as (
    select cw.id, cw.course_unit_id, su.owner
    from public.courseworks cw
    join scope_units su on su.id = cw.course_unit_id
    where coalesce(cw.work_style, 'group_work') <> 'personal'
  ),
  places as (
    select gw.id as coursework_id, e.user_id,
      exists (
        select 1 from public.group_members gm join public.groups g on g.id = gm.group_id
        where g.coursework_id = gw.id and gm.user_id = e.user_id
      ) as filled
    from group_work gw
    join public.student_course_units e on e.course_unit_id = gw.course_unit_id and e.status = 'active'
    join public.users u on u.id = e.user_id
      and u.role::text = 'student' and coalesce(u.status, 'normal') not in ('coordinator', 'admin')
    where is_admin or gw.owner = fac or u.faculty_id = fac
  ),
  scope_groups as (
    select g.* from public.groups g
    join public.courseworks cw on cw.id = g.coursework_id
    join scope_units su on su.id = cw.course_unit_id
  ),
  missing as (
    select distinct user_id from places where not filled
  )
  select jsonb_build_object(
    'metrics', jsonb_build_object(
      'activeCourseUnits', (select count(*) from scope_units),
      'totalCourses', (select count(*) from public.courses c where c.is_active and (is_admin or c.faculty_id = fac)),
      'totalStudents', (select count(*) from scope_students),
      'totalGroups', (select count(*) from scope_groups where status in ('forming', 'active')),
      'places', (select count(*) from places),
      'placesFilled', (select count(*) from places where filled),
      'formationRate', (select case when count(*) = 0 then 0 else round(100.0 * count(*) filter (where filled) / count(*)) end from places),
      'unassignedStudents', (select count(*) from missing),
      'groupedStudents', (select count(distinct user_id) from places where filled),
      'pendingJoinRequests', (
        select count(*) from public.group_join_requests r
        where r.status = 'pending' and r.group_id in (select id from scope_groups)
      ),
      'studentsWithoutFaculty', case when is_admin then (select count(*) from public.users where role::text = 'student' and faculty_id is null) else 0 end
    ),
    'recentGroups', coalesce((
      select jsonb_agg(row_data order by created_at desc)
      from (
        select g.created_at,
          to_jsonb(g) || jsonb_build_object(
            'coursework', (
              select jsonb_build_object('title', cw.title, 'course_unit',
                (select jsonb_build_object('code', cu.code) from public.course_units cu where cu.id = cw.course_unit_id))
              from public.courseworks cw where cw.id = g.coursework_id
            ),
            'leader', (select jsonb_build_object('full_name', u.full_name) from public.users u where u.id = g.leader_id),
            'members', jsonb_build_array(jsonb_build_object('count', (select count(*) from public.group_members m where m.group_id = g.id)))
          ) as row_data
        from scope_groups g
        order by g.created_at desc
        limit 10
      ) recent
    ), '[]'::jsonb),
    'recentCourseworks', coalesce((
      select jsonb_agg(row_data order by created_at desc)
      from (
        select cw.created_at,
          to_jsonb(cw) || jsonb_build_object(
            'course_unit', (select jsonb_build_object('code', cu.code) from public.course_units cu where cu.id = cw.course_unit_id),
            'groups', jsonb_build_array(jsonb_build_object('count', (select count(*) from public.groups g where g.coursework_id = cw.id)))
          ) as row_data
        from public.courseworks cw
        where cw.course_unit_id in (select id from scope_units)
        order by cw.created_at desc
        limit 5
      ) recent
    ), '[]'::jsonb),
    'unassignedStudents', coalesce((
      select jsonb_agg(to_jsonb(s) order by s.full_name)
      from (
        select u.id, u.full_name, u.email, u.student_registration_number, u.course, u.whatsapp_phone
        from public.users u
        where u.id in (select user_id from missing)
        order by u.full_name
        limit 10
      ) s
    ), '[]'::jsonb)
  ) into result;

  return result;
end;
$$;

revoke execute on function public.coordinator_dashboard() from public, anon;
grant execute on function public.coordinator_dashboard() to authenticated;
