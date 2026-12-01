-- What the signed-in staff member may work with, for filtering staff pages.
create or replace function public.nest_my_scope()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'is_admin', public.is_admin_user(),
    'faculty_id', public.nest_my_faculty(),
    'course_ids', coalesce((
      select jsonb_agg(c.id) from public.courses c
      where public.is_admin_user() or c.faculty_id = public.nest_my_faculty()
    ), '[]'::jsonb),
    'owned_unit_ids', coalesce((
      select jsonb_agg(cu.id) from public.course_units cu
      where public.nest_can_edit_unit(cu.id)
    ), '[]'::jsonb),
    'unit_ids', coalesce((
      select jsonb_agg(cu.id) from public.course_units cu
      where public.nest_can_run_unit(cu.id)
    ), '[]'::jsonb)
  );
$$;
revoke execute on function public.nest_my_scope() from public, anon;
grant execute on function public.nest_my_scope() to authenticated;
