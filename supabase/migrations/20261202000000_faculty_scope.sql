-- Faculty-scoped access.
--
-- Rules agreed with the coordinator:
--   * Admins see and manage everything.
--   * A coordinator sees and manages their own faculty: its students, courses and course
--     units, plus units shared into the faculty.
--   * A shared unit is edited (unit details, coursework) only by its owning faculty; the
--     faculty it is shared with sees it and manages its own students in it.
--   * A lecturer sees only the unit they teach and the students enrolled in it.
--   * A selected coordinator (a student) manages groups only in their assigned units.
--   * Students see classmates (people who share a unit or a group with them) and staff.
--     They cannot change their own role or status.
--
-- Semester "scope" policies are RESTRICTIVE and are left untouched.

-- ───────────────────────── helpers ─────────────────────────

create or replace function public.nest_my_faculty()
returns uuid language sql stable security definer set search_path = public as $$
  select faculty_id from public.users where id = auth.uid();
$$;

create or replace function public.nest_is_faculty_coordinator()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.users
    where id = auth.uid() and (role::text = 'coordinator' or status = 'coordinator')
  );
$$;

-- The faculty that owns a unit: through its course, or the unit's own faculty column.
create or replace function public.nest_unit_owner(unit uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select coalesce(c.faculty_id, cu.faculty_id)
  from public.course_units cu
  left join public.courses c on c.id = cu.course_id
  where cu.id = unit;
$$;

create or replace function public.nest_unit_in_faculty(unit uuid, faculty uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select faculty is not null and (
    public.nest_unit_owner(unit) = faculty
    or exists (select 1 from public.course_unit_faculties where course_unit_id = unit and faculty_id = faculty)
  );
$$;

create or replace function public.nest_is_unit_lecturer(unit uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.course_units where id = unit and lecturer_id = auth.uid())
      or exists (select 1 from public.lecturers where id = auth.uid() and course_unit_id = unit);
$$;

create or replace function public.nest_is_unit_sc(unit uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.selected_coordinators where user_id = auth.uid() and course_unit_id = unit);
$$;

-- Edit the unit itself and its coursework: admins and the owning faculty's coordinators.
create or replace function public.nest_can_edit_unit(unit uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin_user()
      or (public.nest_is_faculty_coordinator() and public.nest_unit_owner(unit) = public.nest_my_faculty());
$$;

-- Run the unit day to day (groups, rosters): admins, coordinators of the owning or sharing
-- faculty, the unit's lecturer and its selected coordinators.
create or replace function public.nest_can_run_unit(unit uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin_user()
      or (public.nest_is_faculty_coordinator() and public.nest_unit_in_faculty(unit, public.nest_my_faculty()))
      or public.nest_is_unit_lecturer(unit)
      or public.nest_is_unit_sc(unit);
$$;

create or replace function public.nest_coursework_unit(coursework uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select course_unit_id from public.courseworks where id = coursework;
$$;

create or replace function public.nest_group_unit(target_group uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select cw.course_unit_id from public.groups g join public.courseworks cw on cw.id = g.coursework_id where g.id = target_group;
$$;

create or replace function public.nest_is_group_leader(target_group uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.groups where id = target_group and leader_id = auth.uid())
      or exists (select 1 from public.group_members where group_id = target_group and user_id = auth.uid() and role = 'leader');
$$;

create or replace function public.nest_is_group_member(target_group uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.group_members where group_id = target_group and user_id = auth.uid());
$$;

create or replace function public.nest_is_enrolled(unit uuid, student uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.student_course_units where course_unit_id = unit and user_id = student and status = 'active');
$$;

-- A student may enrol themselves only in units owned by or shared with their faculty.
create or replace function public.nest_unit_open_to_student(unit uuid, student uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.nest_unit_in_faculty(unit, (select faculty_id from public.users where id = student));
$$;

-- Manage a student's record: admins, and coordinators of the student's faculty.
create or replace function public.nest_can_manage_student(student uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin_user()
      or (
        public.nest_is_faculty_coordinator()
        and exists (
          select 1 from public.users
          where id = student and role::text = 'student'
            and faculty_id is not null and faculty_id = public.nest_my_faculty()
        )
      );
$$;

-- Enrol or remove a student in a unit.
create or replace function public.nest_can_manage_enrolment(unit uuid, student uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin_user()
      or public.nest_is_unit_lecturer(unit)
      or (
        public.nest_is_faculty_coordinator()
        and (
          public.nest_unit_owner(unit) = public.nest_my_faculty()
          or (
            public.nest_unit_in_faculty(unit, public.nest_my_faculty())
            and (select faculty_id from public.users where id = student) = public.nest_my_faculty()
          )
        )
      );
$$;

-- Put a student into or take them out of a group.
create or replace function public.nest_can_manage_member(target_group uuid, student uuid)
returns boolean language sql stable security definer set search_path = public as $$
  with u as (select public.nest_group_unit(target_group) as unit)
  select public.is_admin_user()
      or public.nest_is_unit_lecturer((select unit from u))
      or public.nest_is_unit_sc((select unit from u))
      or (
        public.nest_is_faculty_coordinator()
        and (
          public.nest_unit_owner((select unit from u)) = public.nest_my_faculty()
          or (
            public.nest_unit_in_faculty((select unit from u), public.nest_my_faculty())
            and (select faculty_id from public.users where id = student) = public.nest_my_faculty()
          )
        )
      );
$$;

-- Who may see a person's profile.
create or replace function public.nest_can_see_user(target uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select
    target = auth.uid()
    or public.is_admin_user()
    -- staff names are visible to everyone signed in
    or exists (
      select 1 from public.users t
      where t.id = target and (t.role::text in ('admin', 'coordinator', 'lecturer') or t.status in ('admin', 'coordinator'))
    )
    -- coordinators: their faculty's students, and anyone enrolled in a unit of their faculty
    or (
      public.nest_is_faculty_coordinator()
      and (
        exists (select 1 from public.users t where t.id = target and t.faculty_id is not null and t.faculty_id = public.nest_my_faculty())
        or exists (
          select 1 from public.student_course_units e
          where e.user_id = target and e.status = 'active'
            and public.nest_unit_in_faculty(e.course_unit_id, public.nest_my_faculty())
        )
      )
    )
    -- lecturers and selected coordinators: students in their units
    or exists (
      select 1 from public.student_course_units e
      where e.user_id = target and e.status = 'active'
        and (public.nest_is_unit_lecturer(e.course_unit_id) or public.nest_is_unit_sc(e.course_unit_id))
    )
    -- classmates: share an active unit
    or exists (
      select 1 from public.student_course_units mine
      join public.student_course_units theirs on theirs.course_unit_id = mine.course_unit_id
      where mine.user_id = auth.uid() and mine.status = 'active'
        and theirs.user_id = target and theirs.status = 'active'
    )
    -- group mates
    or exists (
      select 1 from public.group_members mine
      join public.group_members theirs on theirs.group_id = mine.group_id
      where mine.user_id = auth.uid() and theirs.user_id = target
    );
$$;

-- Students may self-form groups only for coursework in a unit they are enrolled in.
create or replace function public.nest_student_can_self_form(coursework uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.courseworks cw
    where cw.id = coursework and coalesce(cw.allow_self_formation, true)
      and public.nest_is_enrolled(cw.course_unit_id, auth.uid())
  );
$$;

do $$
declare fn text;
begin
  foreach fn in array array[
    'nest_my_faculty()', 'nest_is_faculty_coordinator()', 'nest_unit_owner(uuid)', 'nest_unit_in_faculty(uuid, uuid)',
    'nest_is_unit_lecturer(uuid)', 'nest_is_unit_sc(uuid)', 'nest_can_edit_unit(uuid)', 'nest_can_run_unit(uuid)',
    'nest_coursework_unit(uuid)', 'nest_group_unit(uuid)', 'nest_is_group_leader(uuid)', 'nest_is_group_member(uuid)',
    'nest_is_enrolled(uuid, uuid)', 'nest_unit_open_to_student(uuid, uuid)', 'nest_can_manage_student(uuid)',
    'nest_can_manage_enrolment(uuid, uuid)', 'nest_can_manage_member(uuid, uuid)', 'nest_can_see_user(uuid)',
    'nest_student_can_self_form(uuid)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', fn);
    execute format('grant execute on function public.%s to authenticated, service_role', fn);
  end loop;
end $$;

-- ───────────────────────── roles cannot be self-assigned ─────────────────────────

create or replace function public.nest_guard_user_privileges()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  actor uuid := auth.uid();
begin
  -- Server jobs (service role) and admins may set anything.
  if actor is null or public.is_admin_user() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- Self sign-up always creates a plain student (or a lecturer whose account an admin prepared).
    if exists (select 1 from public.lecturers where id = new.id) then
      new.role := 'lecturer';
    else
      new.role := 'student';
    end if;
    new.status := 'normal';
    new.selected_coordinator := false;
    return new;
  end if;

  if new.role is distinct from old.role then
    raise exception 'Only an administrator can change an account''s role.';
  end if;

  if new.status is distinct from old.status or new.selected_coordinator is distinct from old.selected_coordinator then
    -- A coordinator may give or remove selected-coordinator powers for their own faculty's students.
    if actor <> new.id
       and public.nest_can_manage_student(new.id)
       and coalesce(old.status, 'normal') in ('normal', 'selected_coordinator')
       and coalesce(new.status, 'normal') in ('normal', 'selected_coordinator') then
      return new;
    end if;
    raise exception 'You are not allowed to change this account''s status.';
  end if;

  if (new.flagged_for_review is distinct from old.flagged_for_review or new.flag_reason is distinct from old.flag_reason)
     and actor = new.id and not public.nest_is_faculty_coordinator() then
    new.flagged_for_review := old.flagged_for_review;
    new.flag_reason := old.flag_reason;
  end if;

  return new;
end;
$$;

drop trigger if exists nest_guard_user_privileges on public.users;
create trigger nest_guard_user_privileges
  before insert or update on public.users
  for each row execute function public.nest_guard_user_privileges();

-- ───────────────────────── users ─────────────────────────

drop policy if exists "Authenticated users can view all profiles" on public.users;
drop policy if exists "Users and coordinators can update user profiles" on public.users;
drop policy if exists "Users can update own profiles" on public.users;
drop policy if exists "Users can update own profile" on public.users;

create policy "See permitted profiles" on public.users
  for select to authenticated using (public.nest_can_see_user(id));

create policy "Update own or managed profiles" on public.users
  for update to authenticated
  using (
    id = auth.uid()
    or lower(email) = lower(auth.jwt() ->> 'email')
    or public.nest_can_manage_student(id)
  )
  with check (
    id = auth.uid()
    or lower(email) = lower(auth.jwt() ->> 'email')
    or public.is_admin_user()
    or (public.nest_is_faculty_coordinator() and role::text = 'student' and faculty_id = public.nest_my_faculty())
  );

-- ───────────────────────── faculties & sharing ─────────────────────────

drop policy if exists "Coordinators and admins can manage faculties" on public.faculties;
drop policy if exists "Coordinators can manage faculties" on public.faculties;

drop policy if exists "Admins and coordinators can manage course_unit_faculties" on public.course_unit_faculties;
create policy "Owning faculty manages sharing" on public.course_unit_faculties
  for all to authenticated
  using (public.nest_can_edit_unit(course_unit_id))
  with check (public.nest_can_edit_unit(course_unit_id));

-- ───────────────────────── courses ─────────────────────────

drop policy if exists "Coordinators and admins can insert courses" on public.courses;
drop policy if exists "Coordinators and admins can update courses" on public.courses;
drop policy if exists "Coordinators and admins can delete courses" on public.courses;

create policy "Faculty staff insert courses" on public.courses
  for insert to authenticated
  with check (public.is_admin_user() or (public.nest_is_faculty_coordinator() and faculty_id = public.nest_my_faculty()));
create policy "Faculty staff update courses" on public.courses
  for update to authenticated
  using (public.is_admin_user() or (public.nest_is_faculty_coordinator() and faculty_id = public.nest_my_faculty()))
  with check (public.is_admin_user() or (public.nest_is_faculty_coordinator() and faculty_id = public.nest_my_faculty()));
create policy "Faculty staff delete courses" on public.courses
  for delete to authenticated
  using (public.is_admin_user() or (public.nest_is_faculty_coordinator() and faculty_id = public.nest_my_faculty()));

-- ───────────────────────── course units ─────────────────────────

drop policy if exists "Coordinators and admins can insert course units" on public.course_units;
drop policy if exists "Coordinators and admins can update course units" on public.course_units;
drop policy if exists "Coordinators and admins can delete course units" on public.course_units;

create policy "Owning faculty inserts units" on public.course_units
  for insert to authenticated
  with check (
    public.is_admin_user()
    or (
      public.nest_is_faculty_coordinator()
      and coalesce((select c.faculty_id from public.courses c where c.id = course_id), faculty_id) = public.nest_my_faculty()
    )
  );
create policy "Owning faculty updates units" on public.course_units
  for update to authenticated
  using (public.nest_can_edit_unit(id))
  with check (
    public.is_admin_user()
    or (
      public.nest_is_faculty_coordinator()
      and coalesce((select c.faculty_id from public.courses c where c.id = course_id), faculty_id) = public.nest_my_faculty()
    )
  );
create policy "Owning faculty deletes units" on public.course_units
  for delete to authenticated using (public.nest_can_edit_unit(id));

-- ───────────────────────── coursework ─────────────────────────

drop policy if exists "Coordinators and admins can insert courseworks" on public.courseworks;
drop policy if exists "Coordinators and admins can update courseworks" on public.courseworks;
drop policy if exists "Coordinators and admins can delete courseworks" on public.courseworks;

create policy "Owning faculty inserts coursework" on public.courseworks
  for insert to authenticated with check (public.nest_can_edit_unit(course_unit_id));
create policy "Owning faculty updates coursework" on public.courseworks
  for update to authenticated using (public.nest_can_edit_unit(course_unit_id)) with check (public.nest_can_edit_unit(course_unit_id));
create policy "Owning faculty deletes coursework" on public.courseworks
  for delete to authenticated using (public.nest_can_edit_unit(course_unit_id));

drop policy if exists "Course staff can manage coursework roster" on public.coursework_roster;
create policy "Unit staff manage coursework roster" on public.coursework_roster
  for all to authenticated
  using (public.nest_can_run_unit(public.nest_coursework_unit(coursework_id)))
  with check (public.nest_can_run_unit(public.nest_coursework_unit(coursework_id)));

-- ───────────────────────── enrolments ─────────────────────────

drop policy if exists "Coordinators and admins can manage student_course_units" on public.student_course_units;
drop policy if exists "Authenticated users can insert student course units" on public.student_course_units;
drop policy if exists "Authenticated users can update student course units" on public.student_course_units;
drop policy if exists "Authenticated users can delete student course units" on public.student_course_units;
drop policy if exists "Authenticated users can view student course units" on public.student_course_units;
drop policy if exists "Students can read their course unit enrollments" on public.student_course_units;

create policy "See enrolments of own units" on public.student_course_units
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.nest_can_run_unit(course_unit_id)
    or public.nest_can_manage_student(user_id)
    or public.nest_is_enrolled(course_unit_id, auth.uid())
  );
create policy "Enrol self or managed students" on public.student_course_units
  for insert to authenticated
  with check (
    (user_id = auth.uid() and public.nest_unit_open_to_student(course_unit_id, auth.uid()))
    or public.nest_can_manage_enrolment(course_unit_id, user_id)
  );
create policy "Update own or managed enrolments" on public.student_course_units
  for update to authenticated
  using (user_id = auth.uid() or public.nest_can_manage_enrolment(course_unit_id, user_id))
  with check (
    (user_id = auth.uid() and public.nest_unit_open_to_student(course_unit_id, auth.uid()))
    or public.nest_can_manage_enrolment(course_unit_id, user_id)
  );
create policy "Remove own or managed enrolments" on public.student_course_units
  for delete to authenticated
  using (user_id = auth.uid() or public.nest_can_manage_enrolment(course_unit_id, user_id));

-- ───────────────────────── selected coordinators ─────────────────────────

drop policy if exists "Authenticated users can manage selected coordinators" on public.selected_coordinators;
create policy "Owning faculty assigns selected coordinators" on public.selected_coordinators
  for all to authenticated
  using (public.nest_can_edit_unit(course_unit_id))
  with check (public.nest_can_edit_unit(course_unit_id) and public.nest_can_manage_student(user_id));

-- ───────────────────────── groups ─────────────────────────

drop policy if exists "Authenticated users can insert groups" on public.groups;
drop policy if exists "Authenticated users can update groups" on public.groups;
drop policy if exists "Authenticated users can delete groups" on public.groups;

create policy "Create groups" on public.groups
  for insert to authenticated
  with check (
    public.nest_can_run_unit(public.nest_coursework_unit(coursework_id))
    or (leader_id = auth.uid() and public.nest_student_can_self_form(coursework_id))
  );
create policy "Update groups" on public.groups
  for update to authenticated
  using (
    public.nest_can_run_unit(public.nest_coursework_unit(coursework_id))
    or leader_id = auth.uid()
    or public.nest_is_group_member(id)
  )
  with check (
    public.nest_can_run_unit(public.nest_coursework_unit(coursework_id))
    or leader_id = auth.uid()
    or public.nest_is_group_member(id)
  );
create policy "Delete groups" on public.groups
  for delete to authenticated
  using (public.nest_can_run_unit(public.nest_coursework_unit(coursework_id)) or leader_id = auth.uid());

-- ───────────────────────── group members ─────────────────────────

drop policy if exists "Authenticated users can insert group members" on public.group_members;
drop policy if exists "Authenticated users can update group members" on public.group_members;
drop policy if exists "Authenticated users can delete group members" on public.group_members;

create policy "Add group members" on public.group_members
  for insert to authenticated
  with check (
    public.nest_can_manage_member(group_id, user_id)
    or (user_id = auth.uid() and public.nest_is_enrolled(public.nest_group_unit(group_id), auth.uid()))
    or (public.nest_is_group_leader(group_id) and public.nest_is_enrolled(public.nest_group_unit(group_id), user_id))
  );
create policy "Update group members" on public.group_members
  for update to authenticated
  using (public.nest_can_manage_member(group_id, user_id) or public.nest_is_group_leader(group_id))
  with check (
    public.nest_can_manage_member(group_id, user_id)
    or (public.nest_is_group_leader(group_id) and public.nest_is_enrolled(public.nest_group_unit(group_id), user_id))
  );
create policy "Remove group members" on public.group_members
  for delete to authenticated
  using (user_id = auth.uid() or public.nest_can_manage_member(group_id, user_id) or public.nest_is_group_leader(group_id));

-- ───────────────────────── requests ─────────────────────────

drop policy if exists "Authenticated users can manage group join requests" on public.group_join_requests;
drop policy if exists "Authenticated users can manage join requests" on public.group_join_requests;
drop policy if exists "Anyone can read group join requests" on public.group_join_requests;

create policy "See join requests" on public.group_join_requests
  for select to authenticated
  using (user_id = auth.uid() or public.nest_is_group_leader(group_id) or public.nest_can_run_unit(public.nest_group_unit(group_id)));
create policy "Ask to join a group" on public.group_join_requests
  for insert to authenticated
  with check (user_id = auth.uid() and public.nest_is_enrolled(public.nest_group_unit(group_id), auth.uid()));
create policy "Answer join requests" on public.group_join_requests
  for update to authenticated
  using (public.nest_is_group_leader(group_id) or public.nest_can_run_unit(public.nest_group_unit(group_id)))
  with check (public.nest_is_group_leader(group_id) or public.nest_can_run_unit(public.nest_group_unit(group_id)));
create policy "Withdraw or clear join requests" on public.group_join_requests
  for delete to authenticated
  using (user_id = auth.uid() or public.nest_is_group_leader(group_id) or public.nest_can_run_unit(public.nest_group_unit(group_id)));

drop policy if exists "Authenticated users can manage group change requests" on public.group_change_requests;
drop policy if exists "Anyone can read group change requests" on public.group_change_requests;
create policy "Unit staff handle change requests" on public.group_change_requests
  for all to authenticated
  using (public.nest_can_run_unit(target_course_unit_id))
  with check (public.nest_can_run_unit(target_course_unit_id));

-- ───────────────────────── tasks & resources ─────────────────────────

drop policy if exists "Authenticated users can manage tasks" on public.tasks;
drop policy if exists "Anyone can read tasks" on public.tasks;
drop policy if exists "Authenticated users can view tasks" on public.tasks;

create policy "See own and group tasks" on public.tasks
  for select to authenticated
  using (
    user_id = auth.uid()
    or (group_id is not null and public.nest_is_group_member(group_id))
    or public.nest_can_run_unit(public.nest_coursework_unit(coursework_id))
  );
create policy "Create own tasks" on public.tasks
  for insert to authenticated
  with check (user_id = auth.uid() and (group_id is null or public.nest_is_group_member(group_id)));
create policy "Update own and group tasks" on public.tasks
  for update to authenticated
  using (user_id = auth.uid() or (group_id is not null and public.nest_is_group_member(group_id)))
  with check (user_id = auth.uid() or (group_id is not null and public.nest_is_group_member(group_id)));
create policy "Delete own tasks" on public.tasks
  for delete to authenticated
  using (user_id = auth.uid() or (group_id is not null and public.nest_is_group_leader(group_id)));

drop policy if exists "Authenticated users can manage resources" on public.resources;
drop policy if exists "Anyone can read resources" on public.resources;
create policy "Group resources" on public.resources
  for select to authenticated
  using (public.nest_is_group_member(group_id) or public.nest_can_run_unit(public.nest_group_unit(group_id)));
create policy "Share group resources" on public.resources
  for insert to authenticated
  with check (uploaded_by = auth.uid() and public.nest_is_group_member(group_id));
create policy "Manage own group resources" on public.resources
  for delete to authenticated
  using (uploaded_by = auth.uid() or public.nest_can_run_unit(public.nest_group_unit(group_id)));
