-- Phase 2: Mentor Portal, Mentored Repo Details, and 30-day Daily Contribution Grid

create or replace function public.get_contributor(
  p_username text,
  p_page integer default 1,
  p_page_size integer default 25
) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with registered as (
    select * from public.profiles where lower(username) = lower(p_username)
  ),
  fallback as (
    select * from public.eligible_contributions
    where lower(author_login) = lower(p_username)
    order by merged_at desc, id
    limit 1
  ),
  identity as (
    select github_id, username, to_jsonb(u) as profile from registered u
    union all
    select
      github_user_id,
      author_login,
      jsonb_build_object(
        'id', 'github:' || github_user_id::text,
        'github_id', github_user_id,
        'username', author_login,
        'display_name', author_login,
        'avatar_url', author_avatar,
        'bio', ''
      )
    from fallback
    where not exists (select 1 from registered)
  ),
  activity as (
    select r.* from public.eligible_contributions r
    join identity i on i.github_id = r.github_user_id
  ),
  page_rows as (
    select * from activity
    order by merged_at desc, id
    limit least(50, greatest(1, p_page_size))
    offset ((greatest(1, p_page)::bigint - 1) * least(50, greatest(1, p_page_size)))
  ),
  daily_30d as (
    select
      to_char((r.merged_at at time zone 'UTC')::date, 'YYYY-MM-DD') as day_str,
      count(*)::integer as cnt
    from activity r
    where (r.merged_at at time zone 'UTC')::date >= ((now() at time zone 'UTC')::date - 29)
    group by 1
  )
  select jsonb_build_object(
    'profile', (select profile from identity),
    'registered', exists (select 1 from registered),
    'summary', jsonb_build_object(
      'github_id', coalesce((select github_id from identity), 0),
      'username', coalesce((select username from identity), ''),
      'merged_prs', (select count(*) from activity),
      'projects_count', (select count(distinct project_id) from activity)
    ),
    'contributions', coalesce((select jsonb_agg(to_jsonb(r) order by r.merged_at desc, r.id) from page_rows r), '[]'::jsonb),
    'daily_contributions', coalesce((select jsonb_agg(jsonb_build_object('date', day_str, 'count', cnt) order by day_str) from daily_30d), '[]'::jsonb),
    'total', (select count(*) from activity),
    'page', greatest(1, p_page),
    'page_size', least(50, greatest(1, p_page_size))
  );
$$;

create or replace function public.get_my_dashboard(
  p_page integer default 1,
  p_page_size integer default 25
) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  actor uuid := auth.uid();
  person public.profiles;
  activity jsonb;
begin
  if actor is null then raise exception 'Sign in to see your dashboard.' using errcode = '42501'; end if;
  select * into person from public.profiles where id = actor;
  if not found then raise exception 'GitHub profile not ready.' using errcode = '42501'; end if;
  activity := public.get_contributor(person.username, p_page, p_page_size);
  return jsonb_build_object(
    'projects', coalesce((
      select jsonb_agg(
        to_jsonb(p) || jsonb_build_object(
          'merged_prs', (select count(*) from public.eligible_contributions r where r.project_id = p.id),
          'contributors_count', (select count(distinct github_user_id) from public.eligible_contributions r where r.project_id = p.id),
          'owner_username', person.username,
          'owner_display_name', coalesce(nullif(person.display_name, ''), person.username),
          'owner_avatar_url', person.avatar_url,
          'mentor_username', coalesce((select m.username from public.profiles m where m.id = p.mentor_id), ''),
          'mentor_display_name', coalesce((select coalesce(nullif(m.display_name, ''), m.username) from public.profiles m where m.id = p.mentor_id), ''),
          'mentor_avatar_url', coalesce((select m.avatar_url from public.profiles m where m.id = p.mentor_id), ''),
          'slot_number', (select sl.slot_number from public.domain_slots sl where sl.id = p.slot_id)
        )
        order by p.created_at desc, p.id
      )
      from public.projects p
      where p.owner_id = actor or p.github_owner_id = person.github_id
    ), '[]'::jsonb),
    'mentored_projects', coalesce((
      select jsonb_agg(to_jsonb(ps) order by ps.domain_id, ps.slot_number nulls last, ps.created_at desc)
      from public.project_summaries ps
      where exists (
        select 1 from public.domain_mentors dm
        where dm.user_id = actor and dm.domain_id = ps.domain_id
      )
      or ps.mentor_id = actor
      or (ps.owner_id = actor and ps.source_type = 'mentor_personal')
    ), '[]'::jsonb),
    'reviews', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.created_at desc)
      from public.project_reviews r
      join public.projects p on p.id = r.project_id
      where p.owner_id = actor
    ), '[]'::jsonb),
    'mentor_assignments', coalesce((
      select jsonb_agg(
        to_jsonb(m) || jsonb_build_object(
          'domain_name', d.name,
          'slots', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'id', s.id,
                'status', s.status,
                'repo_owner', s.repo_owner,
                'repo_name', s.repo_name,
                'repo_url', s.repo_url,
                'slot_number', s.slot_number,
                'booked_project_id', s.booked_project_id,
                'booked_by_login', s.booked_by_login,
                'booked_project_title', coalesce((select p.title from public.projects p where p.id = s.booked_project_id), '')
              )
              order by s.slot_number
            )
            from public.domain_slots s where s.domain_id = m.domain_id
          ), '[]'::jsonb)
        )
        order by m.domain_id
      )
      from public.domain_mentors m
      join public.domains d on d.id = m.domain_id
      where m.user_id = actor
    ), '[]'::jsonb),
    'contributions', activity->'contributions',
    'daily_contributions', coalesce(activity->'daily_contributions', '[]'::jsonb),
    'mentor_daily_contributions', coalesce((
      select jsonb_agg(jsonb_build_object('date', day_str, 'count', cnt) order by day_str)
      from (
        select
          to_char((r.merged_at at time zone 'UTC')::date, 'YYYY-MM-DD') as day_str,
          count(*)::integer as cnt
        from public.eligible_contributions r
        join public.projects p on p.id = r.project_id
        where (r.merged_at at time zone 'UTC')::date >= ((now() at time zone 'UTC')::date - 29)
          and (
            exists (select 1 from public.domain_mentors dm where dm.user_id = actor and dm.domain_id = p.domain_id)
            or p.mentor_id = actor
            or (p.owner_id = actor and p.source_type = 'mentor_personal')
          )
        group by 1
      ) mentor_days
    ), '[]'::jsonb),
    'camp_daily_contributions', case
      when private.is_admin() then coalesce((
        select jsonb_agg(jsonb_build_object('date', day_str, 'count', cnt) order by day_str)
        from (
          select
            to_char((r.merged_at at time zone 'UTC')::date, 'YYYY-MM-DD') as day_str,
            count(*)::integer as cnt
          from public.eligible_contributions r
          where (r.merged_at at time zone 'UTC')::date >= ((now() at time zone 'UTC')::date - 29)
          group by 1
        ) camp_days
      ), '[]'::jsonb)
      else '[]'::jsonb
    end,
    'summary', activity->'summary',
    'total', activity->'total',
    'page', activity->'page',
    'page_size', activity->'page_size'
  );
end;
$$;
