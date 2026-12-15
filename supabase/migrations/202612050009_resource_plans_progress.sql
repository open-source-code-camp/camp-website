-- Track Microsoft Learn Resource Plans progress, shared transcripts, and certificate verification.

create table if not exists public.resource_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan_id text not null check (plan_id in ('basic', 'ai-ml', 'web-dev')),
  status text not null default 'not_started' check (status in ('not_started', 'in_progress', 'completed')),
  transcript_url text not null default '' check (
    transcript_url = ''
    or transcript_url ~ '^https://learn[.]microsoft[.]com/'
    or transcript_url ~ '^https://drive[.]google[.]com/'
  ),
  review_note text not null default '' check (char_length(review_note) <= 500),
  verified boolean not null default false,
  verified_by uuid references public.profiles(id) on delete set null,
  verified_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (user_id, plan_id)
);

create index if not exists resource_progress_user_idx on public.resource_progress(user_id, plan_id);

alter table public.resource_progress enable row level security;

create policy resource_progress_owner_or_staff_read on public.resource_progress
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.is_admin())
    or exists (select 1 from public.domain_mentors dm where dm.user_id = (select auth.uid()))
  );

revoke all on public.resource_progress from anon, authenticated;
grant select on public.resource_progress to authenticated;
grant all on public.resource_progress to service_role;

create or replace function public.upsert_resource_progress(
  p_actor uuid,
  p_plan_id text,
  p_status text,
  p_transcript_url text default ''
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  clean_url text := left(btrim(coalesce(p_transcript_url, '')), 500);
  saved public.resource_progress;
begin
  if p_actor is null or not exists (select 1 from public.profiles where id = p_actor) then
    raise exception 'Sign in with GitHub to track resource progress.' using errcode = '42501';
  end if;
  if p_plan_id not in ('basic', 'ai-ml', 'web-dev') then
    raise exception 'Choose a valid learning resource plan.';
  end if;
  if p_status not in ('not_started', 'in_progress', 'completed') then
    raise exception 'Choose a valid progress status.';
  end if;
  if clean_url <> ''
    and clean_url !~ '^https://learn[.]microsoft[.]com/'
    and clean_url !~ '^https://drive[.]google[.]com/' then
    raise exception 'Submit a Google Drive file URL or a Microsoft Learn transcript URL.';
  end if;
  if p_status = 'completed' and clean_url = '' then
    raise exception 'Submit either a Google Drive screenshot URL or a Microsoft Learn transcript URL before marking completed.';
  end if;

  insert into public.resource_progress (
    user_id,
    plan_id,
    status,
    transcript_url,
    updated_at
  )
  values (
    p_actor,
    p_plan_id,
    p_status,
    clean_url,
    now()
  )
  on conflict (user_id, plan_id) do update set
    status = excluded.status,
    transcript_url = excluded.transcript_url,
    verified = case
      when excluded.status <> 'completed'
        or excluded.transcript_url is distinct from public.resource_progress.transcript_url
      then false
      else public.resource_progress.verified
    end,
    verified_by = case
      when excluded.status <> 'completed'
        or excluded.transcript_url is distinct from public.resource_progress.transcript_url
      then null
      else public.resource_progress.verified_by
    end,
    verified_at = case
      when excluded.status <> 'completed'
        or excluded.transcript_url is distinct from public.resource_progress.transcript_url
      then null
      else public.resource_progress.verified_at
    end,
    review_note = '',
    updated_at = now()
  returning * into saved;

  insert into public.audit_logs (actor_id, action, entity_id, details)
  values (
    p_actor,
    'resource_progress.updated',
    p_plan_id,
    jsonb_build_object('status', saved.status, 'has_proof', saved.transcript_url <> '')
  );

  return jsonb_build_object(
    'id', saved.id,
    'user_id', saved.user_id,
    'plan_id', saved.plan_id,
    'status', saved.status,
    'transcript_url', saved.transcript_url,
    'has_proof', (saved.transcript_url <> ''),
    'verified', saved.verified,
    'verified_at', saved.verified_at,
    'review_note', saved.review_note,
    'updated_at', saved.updated_at
  );
end;
$$;

create or replace function public.verify_resource_progress(
  p_actor uuid,
  p_target_user uuid,
  p_plan_id text,
  p_verified boolean default true,
  p_review_note text default ''
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  clean_note text := left(btrim(coalesce(p_review_note, '')), 500);
  saved public.resource_progress;
begin
  if p_actor is null then
    raise exception 'Mentor or administrator access required.' using errcode = '42501';
  end if;
  if not (
    exists (select 1 from public.user_roles where user_id = p_actor and role in ('admin', 'mentor'))
    or exists (select 1 from public.domain_mentors where user_id = p_actor)
  ) then
    raise exception 'Mentor or administrator access required.' using errcode = '42501';
  end if;
  if p_actor = p_target_user then
    raise exception 'You cannot verify your own resource completion.' using errcode = '42501';
  end if;
  if p_plan_id not in ('basic', 'ai-ml', 'web-dev') then
    raise exception 'Choose a valid learning resource plan.';
  end if;
  if not exists (select 1 from public.profiles where id = p_target_user) then
    raise exception 'Contributor profile not found.';
  end if;

  insert into public.resource_progress (
    user_id,
    plan_id,
    status,
    verified,
    verified_by,
    verified_at,
    review_note,
    updated_at
  )
  values (
    p_target_user,
    p_plan_id,
    case when coalesce(p_verified, true) then 'completed' else 'in_progress' end,
    coalesce(p_verified, true),
    case when coalesce(p_verified, true) then p_actor else null end,
    case when coalesce(p_verified, true) then now() else null end,
    clean_note,
    now()
  )
  on conflict (user_id, plan_id) do update set
    status = case
      when coalesce(p_verified, true) then 'completed'
      when clean_note <> '' then 'in_progress'
      else public.resource_progress.status
    end,
    verified = coalesce(p_verified, true),
    verified_by = case when coalesce(p_verified, true) then p_actor else null end,
    verified_at = case when coalesce(p_verified, true) then now() else null end,
    review_note = clean_note,
    updated_at = now()
  returning * into saved;

  insert into public.audit_logs (actor_id, action, entity_id, details)
  values (
    p_actor,
    'resource_progress.verified',
    p_target_user::text || ':' || p_plan_id,
    jsonb_build_object(
      'plan_id', p_plan_id,
      'verified', saved.verified,
      'review_note', saved.review_note
    )
  );

  return jsonb_build_object(
    'id', saved.id,
    'user_id', saved.user_id,
    'plan_id', saved.plan_id,
    'status', saved.status,
    'transcript_url', saved.transcript_url,
    'has_proof', (saved.transcript_url <> ''),
    'verified', saved.verified,
    'verified_at', saved.verified_at,
    'review_note', saved.review_note,
    'updated_at', saved.updated_at
  );
end;
$$;

create or replace function private.public_resource_progress(p_user_id uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', rp.id,
        'user_id', rp.user_id,
        'plan_id', rp.plan_id,
        'status', rp.status,
        'transcript_url', case
          when rp.transcript_url ~ '^https://learn[.]microsoft[.]com/' then rp.transcript_url
          else ''
        end,
        'has_proof', (rp.transcript_url <> ''),
        'verified', rp.verified,
        'verified_at', rp.verified_at,
        'updated_at', rp.updated_at
      )
      order by case rp.plan_id when 'basic' then 1 when 'ai-ml' then 2 else 3 end
    )
    from public.resource_progress rp
    where rp.user_id = p_user_id
  ), '[]'::jsonb);
$$;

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
      'projects_count', (select count(distinct project_id) from activity),
      'quality_score', coalesce((select sum(quality_score) from activity), 0),
      'scored_prs', (select count(quality_score) from activity),
      'avg_quality', (select round(avg(quality_score), 1) from activity)
    ),
    'contributions', coalesce((select jsonb_agg(to_jsonb(r) order by r.merged_at desc, r.id) from page_rows r), '[]'::jsonb),
    'daily_contributions', coalesce((select jsonb_agg(jsonb_build_object('date', day_str, 'count', cnt) order by day_str) from daily_30d), '[]'::jsonb),
    'resource_progress', coalesce(
      private.public_resource_progress((select id from registered)),
      '[]'::jsonb
    ),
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
    'mentor_merged_prs', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', r.id,
          'project_id', r.project_id,
          'project_title', r.project_title,
          'domain_id', r.domain_id,
          'repo_owner', p.repo_owner,
          'repo_name', p.repo_name,
          'repo_url', p.repo_url,
          'source_type', p.source_type,
          'pr_number', r.pr_number,
          'github_user_id', r.github_user_id,
          'author_login', r.author_login,
          'author_avatar', r.author_avatar,
          'title', r.title,
          'html_url', r.html_url,
          'merged_at', r.merged_at,
          'quality_score', r.quality_score,
          'quality_feedback', r.quality_feedback,
          'quality_scored_at', r.quality_scored_at
        )
        order by (r.quality_score is null) desc, r.merged_at desc, r.id
      )
      from public.eligible_contributions r
      join public.projects p on p.id = r.project_id
      where r.github_user_id <> person.github_id
        and (
          exists (select 1 from public.domain_mentors dm where dm.user_id = actor and dm.domain_id = p.domain_id)
          or p.mentor_id = actor
          or (p.owner_id = actor and p.source_type = 'mentor_personal')
          or private.is_admin()
        )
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
    'resource_progress', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', rp.id,
          'user_id', rp.user_id,
          'plan_id', rp.plan_id,
          'status', rp.status,
          'transcript_url', rp.transcript_url,
          'has_proof', (rp.transcript_url <> ''),
          'verified', rp.verified,
          'verified_at', rp.verified_at,
          'review_note', rp.review_note,
          'updated_at', rp.updated_at
        )
        order by case rp.plan_id when 'basic' then 1 when 'ai-ml' then 2 else 3 end
      )
      from public.resource_progress rp
      where rp.user_id = actor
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

create or replace function public.get_admin_overview(
  p_profile_query text default '',
  p_page integer default 1,
  p_page_size integer default 25
) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare result jsonb;
begin
  if not private.is_admin() then raise exception 'Administrator access required.' using errcode = '42501'; end if;
  select jsonb_build_object(
    'projects', coalesce((select jsonb_agg(to_jsonb(p) order by p.title) from public.project_summaries p), '[]'::jsonb),
    'profiles', coalesce((
      select jsonb_agg(to_jsonb(u) order by u.username)
      from (
        select * from public.profiles
        where username ilike '%' || left(coalesce(p_profile_query, ''), 100) || '%'
        order by username limit 25
      ) u
    ), '[]'::jsonb),
    'mentor_profiles', coalesce((
      select jsonb_agg(to_jsonb(u) order by u.username)
      from public.profiles u
      where exists (select 1 from public.domain_mentors m where m.user_id = u.id)
    ), '[]'::jsonb),
    'total_profiles', (
      select count(*) from public.profiles
      where username ilike '%' || left(coalesce(p_profile_query, ''), 100) || '%'
    ),
    'domains', (public.get_home_summary()->'domains'),
    'mentors', coalesce((select jsonb_agg(to_jsonb(m) order by m.domain_id, m.user_id) from public.domain_mentors m), '[]'::jsonb),
    'slots', coalesce((select jsonb_agg(to_jsonb(s) order by s.domain_id, s.slot_number) from public.domain_slots s), '[]'::jsonb),
    'settings', (select to_jsonb(s) from public.camp_settings s where id),
    'resource_submissions', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', rp.id,
          'user_id', rp.user_id,
          'username', u.username,
          'display_name', coalesce(nullif(u.display_name, ''), u.username),
          'avatar_url', u.avatar_url,
          'plan_id', rp.plan_id,
          'status', rp.status,
          'transcript_url', rp.transcript_url,
          'has_proof', (rp.transcript_url <> ''),
          'verified', rp.verified,
          'verified_at', rp.verified_at,
          'review_note', rp.review_note,
          'updated_at', rp.updated_at
        )
        order by rp.verified asc, rp.updated_at desc, rp.id
      )
      from public.resource_progress rp
      join public.profiles u on u.id = rp.user_id
      where u.username ilike '%' || left(coalesce(p_profile_query, ''), 100) || '%'
    ), '[]'::jsonb),
    'sync_runs', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.started_at desc, r.id)
      from (select * from public.sync_runs order by started_at desc, id limit 25) r
    ), '[]'::jsonb),
    'audit_logs', coalesce((
      select jsonb_agg(
        to_jsonb(a) || jsonb_build_object('actor_username', (select username from public.profiles where id = a.actor_id))
        order by a.created_at desc, a.id
      )
      from (
        select * from public.audit_logs
        order by created_at desc, id
        limit least(50, greatest(1, p_page_size))
        offset ((greatest(1, p_page)::bigint - 1) * least(50, greatest(1, p_page_size)))
      ) a
    ), '[]'::jsonb),
    'total_audit_logs', (select count(*) from public.audit_logs),
    'page', greatest(1, p_page),
    'page_size', least(50, greatest(1, p_page_size)),
    'sync', public.get_sync_health()
  ) into result;
  return result;
end;
$$;

revoke all on function public.upsert_resource_progress(uuid, text, text, text), public.verify_resource_progress(uuid, uuid, text, boolean, text) from public, anon, authenticated;
grant execute on function public.upsert_resource_progress(uuid, text, text, text), public.verify_resource_progress(uuid, uuid, text, boolean, text) to service_role;
grant execute on function private.public_resource_progress(uuid) to anon, authenticated, service_role;
grant execute on function public.get_contributor(text, integer, integer) to anon, authenticated, service_role;
grant execute on function public.get_my_dashboard(integer, integer), public.get_admin_overview(text, integer, integer) to authenticated, service_role;
