-- Exclude mentors from public leaderboard and add mentor PR quality scoring (0-10 scale).

create table if not exists public.pull_request_scores (
  pull_request_id uuid primary key references public.pull_requests(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  score integer not null check (score between 0 and 10),
  feedback text not null default '' check (char_length(feedback) <= 1000),
  scored_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists pr_scores_project_idx on public.pull_request_scores(project_id);

alter table public.pull_request_scores enable row level security;

create policy approved_pr_scores_read on public.pull_request_scores
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.projects p
      where p.id = pull_request_scores.project_id and p.status = 'approved'
    )
  );

revoke all on public.pull_request_scores from anon, authenticated;
grant select on public.pull_request_scores to anon, authenticated;
grant all on public.pull_request_scores to service_role;

-- Append quality columns at the end so dependent views stay compatible.
create or replace view public.eligible_contributions with (security_invoker=true) as
select
  r.id,
  r.project_id,
  r.github_repo_id,
  r.pr_number,
  r.github_user_id,
  coalesce(u.username, r.author_login) as author_login,
  coalesce(nullif(u.avatar_url, ''), r.author_avatar) as author_avatar,
  r.title,
  r.html_url,
  r.merged_at,
  p.title as project_title,
  p.domain_id,
  prs.score as quality_score,
  coalesce(prs.feedback, '') as quality_feedback,
  prs.updated_at as quality_scored_at,
  prs.scored_by as quality_scored_by
from public.pull_requests r
join public.projects p on p.id = r.project_id
cross join public.camp_settings s
left join public.profiles u on u.github_id = r.github_user_id
left join public.domain_slots sl on sl.id = p.slot_id
left join public.pull_request_scores prs on prs.pull_request_id = r.id
where p.status = 'approved'
  and r.merged_at >= greatest(p.approved_at, s.starts_at)
  and (s.ends_at is null or r.merged_at <= s.ends_at)
  and (sl.booked_pr_number is null or r.pr_number <> sl.booked_pr_number)
  and right(lower(r.author_login), 5) <> '[bot]';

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
    'total', (select count(*) from activity),
    'page', greatest(1, p_page),
    'page_size', least(50, greatest(1, p_page_size))
  );
$$;

create or replace function private.is_mentor_user(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists(select 1 from public.domain_mentors where user_id = p_user)
      or exists(select 1 from public.user_roles where user_id = p_user and role = 'mentor');
$$;
revoke all on function private.is_mentor_user(uuid) from public;
grant execute on function private.is_mentor_user(uuid) to anon, authenticated, service_role;

create or replace function public.get_leaderboard(
  p_domain text default null,
  p_search text default '',
  p_page integer default 1,
  p_page_size integer default 25
) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with totals as (
    select
      u.id as profile_id,
      u.github_id,
      u.username,
      u.display_name,
      u.avatar_url,
      count(*) as merged_prs,
      count(distinct r.project_id) as projects_count,
      coalesce(sum(r.quality_score), 0)::integer as quality_score,
      count(r.quality_score)::integer as scored_prs,
      round(avg(r.quality_score), 1) as avg_quality
    from public.eligible_contributions r
    join public.profiles u on u.github_id = r.github_user_id
    where (p_domain is null or r.domain_id = p_domain)
      and not private.is_mentor_user(u.id)
    group by u.id
  ),
  ranked as (
    select
      t.*,
      rank() over (
        order by t.quality_score desc, coalesce(t.avg_quality, 0) desc, t.scored_prs desc, t.merged_prs desc
      ) as rank,
      (select count(*) from public.eligible_contributions c where c.github_user_id = t.github_id) as global_merged_prs,
      (select count(distinct c.project_id) from public.eligible_contributions c where c.github_user_id = t.github_id) as global_projects_count,
      coalesce((select sum(c.quality_score) from public.eligible_contributions c where c.github_user_id = t.github_id), 0)::integer as global_quality_score,
      (select count(c.quality_score) from public.eligible_contributions c where c.github_user_id = t.github_id)::integer as global_scored_prs,
      (select round(avg(c.quality_score), 1) from public.eligible_contributions c where c.github_user_id = t.github_id) as global_avg_quality
    from totals t
  ),
  filtered as (
    select * from ranked
    where username ilike '%' || left(coalesce(p_search, ''), 100) || '%'
  ),
  page_rows as (
    select * from filtered
    order by rank, lower(username), github_id
    limit least(50, greatest(1, p_page_size))
    offset ((greatest(1, p_page)::bigint - 1) * least(50, greatest(1, p_page_size)))
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(to_jsonb(r) order by r.rank, lower(r.username), r.github_id) from page_rows r), '[]'::jsonb),
    'total', (select count(*) from filtered),
    'page', greatest(1, p_page),
    'page_size', least(50, greatest(1, p_page_size)),
    'stats', jsonb_build_object(
      'merged_prs', (select coalesce(sum(merged_prs), 0) from totals),
      'quality_score', (select coalesce(sum(quality_score), 0) from totals),
      'scored_prs', (select coalesce(sum(scored_prs), 0) from totals),
      'contributors', (select count(*) from totals),
      'projects', (select count(*) from public.projects where status = 'approved' and (p_domain is null or domain_id = p_domain))
    ),
    'sync', public.get_sync_health()
  );
$$;

create or replace function public.score_pull_request(
  p_actor uuid,
  p_pull_request uuid,
  p_score integer,
  p_feedback text default ''
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  pr public.pull_requests;
  proj public.projects;
  slot public.domain_slots;
  settings public.camp_settings;
  actor_github bigint;
  clean_feedback text := left(btrim(coalesce(p_feedback, '')), 1000);
  saved public.pull_request_scores;
begin
  if p_actor is null then
    raise exception 'Sign in to score pull requests.' using errcode = '42501';
  end if;
  if p_score is null or p_score < 0 or p_score > 10 then
    raise exception 'Quality score must be an integer between 0 and 10.';
  end if;

  select * into pr from public.pull_requests where id = p_pull_request;
  if not found then
    raise exception 'Pull request not found.';
  end if;

  select * into proj from public.projects where id = pr.project_id;
  if not found or proj.status <> 'approved' then
    raise exception 'Only pull requests on approved projects can be scored.';
  end if;

  select * into settings from public.camp_settings where id;
  if proj.slot_id is not null then
    select * into slot from public.domain_slots where id = proj.slot_id;
  end if;

  if pr.merged_at < greatest(proj.approved_at, settings.starts_at)
     or (settings.ends_at is not null and pr.merged_at > settings.ends_at)
     or (slot.booked_pr_number is not null and pr.pr_number = slot.booked_pr_number)
     or right(lower(pr.author_login), 5) = '[bot]' then
    raise exception 'Only eligible contributor pull requests can be scored.';
  end if;

  if not (
    exists (select 1 from public.user_roles where user_id = p_actor and role = 'admin')
    or exists (select 1 from public.domain_mentors where user_id = p_actor and domain_id = proj.domain_id)
    or proj.mentor_id = p_actor
    or (proj.owner_id = p_actor and proj.source_type = 'mentor_personal')
  ) then
    raise exception 'Assigned domain mentor or administrator access required.' using errcode = '42501';
  end if;

  select github_id into actor_github from public.profiles where id = p_actor;
  if actor_github is not null and actor_github = pr.github_user_id then
    raise exception 'Mentors cannot score their own pull requests.' using errcode = '42501';
  end if;

  insert into public.pull_request_scores (
    pull_request_id,
    project_id,
    score,
    feedback,
    scored_by,
    updated_at
  )
  values (
    pr.id,
    proj.id,
    p_score,
    clean_feedback,
    p_actor,
    now()
  )
  on conflict (pull_request_id) do update set
    score = excluded.score,
    feedback = excluded.feedback,
    scored_by = excluded.scored_by,
    updated_at = now()
  returning * into saved;

  insert into public.audit_logs (actor_id, action, entity_id, details)
  values (
    p_actor,
    'pull_request.scored',
    pr.id::text,
    jsonb_build_object(
      'project_id', proj.id,
      'pr_number', pr.pr_number,
      'score', saved.score
    )
  );

  return to_jsonb(saved);
end;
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

revoke all on function public.score_pull_request(uuid, uuid, integer, text) from public, anon, authenticated;
grant execute on function public.score_pull_request(uuid, uuid, integer, text) to service_role;
grant execute on function public.get_contributor(text, integer, integer), public.get_leaderboard(text, text, integer, integer) to anon, authenticated, service_role;
grant execute on function public.get_my_dashboard(integer, integer) to authenticated, service_role;
