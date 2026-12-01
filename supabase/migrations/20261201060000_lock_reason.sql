-- Why the portal is locked decides what students see: a semester-end screen, a maintenance
-- screen, or a plain "closed" screen. Semester-end announcements only show during a
-- semester-end lock.

alter table public.student_access
  add column if not exists reason text not null default 'maintenance'
  check (reason in ('semester_ended', 'maintenance', 'other'));

alter table public.announcements
  add column if not exists kind text not null default 'general'
  check (kind in ('general', 'semester_end'));

-- Announcements made by "End semester".
update public.announcements
set kind = 'semester_end'
where semester_id is not null and title like '% has ended';

-- The current lock came from ending Semester 1.
update public.student_access
set reason = case
  when exists (select 1 from public.semesters where is_current and status = 'ended') then 'semester_ended'
  else 'maintenance'
end;
