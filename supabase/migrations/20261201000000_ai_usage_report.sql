-- Chela usage monitoring: messages Chela refuses (because they break the coordinator's
-- rules) are flagged with a short excerpt so coordinators can review misuse; hitting the
-- daily limit is logged as kind 'limit'. Normal messages store no content.

alter table public.ai_usage add column if not exists flagged boolean not null default false;
alter table public.ai_usage add column if not exists excerpt text;
create index if not exists ai_usage_flagged_idx on public.ai_usage (assistant_id, created_at desc) where flagged;

create or replace function public.ai_usage_report(target_assistant text, days integer default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  since timestamptz := now() - make_interval(days => greatest(1, least(days, 365)));
begin
  if not public.is_coordinator_user() then raise exception 'Only coordinators can see AI usage.'; end if;
  return jsonb_build_object(
    'days', greatest(1, least(days, 365)),
    'summary', (
      select jsonb_build_object(
        'users', count(distinct u.user_id) filter (where u.kind <> 'limit'),
        'students', count(distinct u.user_id) filter (where u.kind <> 'limit' and coalesce(p.role::text, 'student') = 'student'),
        'messages', count(*) filter (where u.kind in ('chat', 'explain')),
        'explains', count(*) filter (where u.kind = 'explain'),
        'drafts', count(*) filter (where u.kind = 'generate'),
        'flagged', count(*) filter (where u.flagged),
        'flagged_users', count(distinct u.user_id) filter (where u.flagged),
        'limit_hits', count(*) filter (where u.kind = 'limit'),
        'limit_users', count(distinct u.user_id) filter (where u.kind = 'limit')
      )
      from public.ai_usage u left join public.users p on p.id = u.user_id
      where u.assistant_id = target_assistant and u.created_at >= since
    ),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object('day', d, 'messages', m, 'users', n, 'flagged', f) order by d)
      from (
        select (created_at at time zone 'Africa/Kampala')::date d,
               count(*) filter (where kind in ('chat', 'explain')) m,
               count(distinct user_id) filter (where kind <> 'limit') n,
               count(*) filter (where flagged) f
        from public.ai_usage where assistant_id = target_assistant and created_at >= since group by 1
      ) x
    ), '[]'::jsonb),
    'users', coalesce((
      select jsonb_agg(row_to_json(r)::jsonb order by r.flagged desc, r.messages desc)
      from (
        select u.user_id as id, p.full_name, p.student_registration_number as reg_number, coalesce(p.role::text, 'student') as role,
               count(*) filter (where u.kind in ('chat', 'explain')) messages,
               count(*) filter (where u.flagged) flagged,
               count(*) filter (where u.kind = 'limit') limit_hits,
               max(u.created_at) last_used
        from public.ai_usage u left join public.users p on p.id = u.user_id
        where u.assistant_id = target_assistant and u.created_at >= since
        group by u.user_id, p.full_name, p.student_registration_number, p.role
        limit 500
      ) r
    ), '[]'::jsonb),
    'flagged_messages', coalesce((
      select jsonb_agg(jsonb_build_object('created_at', u.created_at, 'full_name', p.full_name, 'reg_number', p.student_registration_number, 'excerpt', u.excerpt) order by u.created_at desc)
      from (select * from public.ai_usage where assistant_id = target_assistant and flagged and created_at >= since order by created_at desc limit 100) u
      left join public.users p on p.id = u.user_id
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.ai_usage_report(text, integer) from public, anon;
grant execute on function public.ai_usage_report(text, integer) to authenticated;
