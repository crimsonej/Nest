-- No cooldown between practice tests: students can start the next test straight away.
create or replace function public.exam_next_allowed_at(target_bank uuid, target_user uuid)
returns timestamptz
language sql
stable
set search_path = public
as $$
  select null::timestamptz;
$$;

update public.exam_banks set cooldown_min_minutes = 0, cooldown_max_minutes = 0;
alter table public.exam_banks alter column cooldown_min_minutes set default 0;
alter table public.exam_banks alter column cooldown_max_minutes set default 0;
update public.exam_attempts set cooldown_until = null, cooldown_minutes = 0 where cooldown_until is not null;
