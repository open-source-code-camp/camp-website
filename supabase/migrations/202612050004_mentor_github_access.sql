-- Track GitHub org team membership and slot-repo write access for assigned domain mentors.

alter table public.domain_mentors
  add column github_team_slug text not null default '',
  add column github_access_state text not null default 'not_synced'
    check (github_access_state in ('not_synced', 'pending', 'active', 'failed')),
  add column github_access_repos integer not null default 0 check (github_access_repos >= 0),
  add column github_access_error text,
  add column github_synced_at timestamptz;

create or replace function public.update_mentor_github_access(
  p_user uuid,
  p_domain text,
  p_team_slug text,
  p_state text,
  p_repos integer,
  p_error text default null
) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if p_state not in ('not_synced', 'pending', 'active', 'failed') then
    raise exception 'Invalid GitHub access state.';
  end if;
  update public.domain_mentors set
    github_team_slug = coalesce(p_team_slug, ''),
    github_access_state = p_state,
    github_access_repos = greatest(0, coalesce(p_repos, 0)),
    github_access_error = p_error,
    github_synced_at = now()
  where user_id = p_user and domain_id = p_domain;
end;
$$;

revoke all on function public.update_mentor_github_access(uuid, text, text, text, integer, text)
from public, anon, authenticated;
grant execute on function public.update_mentor_github_access(uuid, text, text, text, integer, text)
to service_role;

create or replace function public.get_home_summary() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'domains', coalesce((
      select jsonb_agg(
        to_jsonb(d) || jsonb_build_object(
          'approved_projects', (
            select count(*) from public.projects p
            where p.domain_id = d.id and p.status = 'approved' and p.source_type <> 'mentor_personal'
          ),
          'mentor_projects', (
            select count(*) from public.projects p
            where p.domain_id = d.id and p.status = 'approved' and p.source_type = 'mentor_personal'
          ),
          'open_slots', (
            select count(*) from public.domain_slots s
            where s.domain_id = d.id and s.status = 'open'
          ),
          'booked_slots', (
            select count(*) from public.domain_slots s
            where s.domain_id = d.id and s.status = 'booked'
          )
        )
        order by case d.id when 'web-dev' then 1 when 'game-dev' then 2 else 3 end
      )
      from public.domains d
    ), '[]'::jsonb),
    'settings', (select to_jsonb(s) from public.camp_settings s where id),
    'mentors', coalesce((
      select jsonb_agg(to_jsonb(u) order by u.username)
      from public.profiles u
      where exists (select 1 from public.domain_mentors m where m.user_id = u.id)
    ), '[]'::jsonb),
    'domain_mentors', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'user_id', m.user_id,
          'domain_id', m.domain_id,
          'username', u.username,
          'display_name', coalesce(nullif(u.display_name, ''), u.username),
          'avatar_url', u.avatar_url,
          'github_team_slug', m.github_team_slug,
          'github_access_state', m.github_access_state,
          'github_access_repos', m.github_access_repos
        )
        order by m.domain_id, u.username
      )
      from public.domain_mentors m
      join public.profiles u on u.id = m.user_id
    ), '[]'::jsonb),
    'slots', coalesce((
      select jsonb_agg(to_jsonb(s) order by s.domain_id, s.slot_number)
      from public.domain_slots s
    ), '[]'::jsonb),
    'stats', jsonb_build_object(
      'approved_projects', (select count(*) from public.projects where status = 'approved'),
      'mentor_projects', (select count(*) from public.projects where status = 'approved' and source_type = 'mentor_personal'),
      'merged_prs', (select count(*) from public.eligible_contributions),
      'available_slots', (
        select coalesce(sum(greatest(0, d.capacity - (
          select count(*) from public.projects p
          where p.domain_id = d.id and p.status = 'approved' and p.source_type <> 'mentor_personal'
        ))), 0)
        from public.domains d
      )
    ),
    'sync', public.get_sync_health()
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
              jsonb_build_object('repo_owner', s.repo_owner, 'repo_name', s.repo_name, 'repo_url', s.repo_url, 'slot_number', s.slot_number)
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
    'summary', activity->'summary',
    'total', activity->'total',
    'page', activity->'page',
    'page_size', activity->'page_size'
  );
end;
$$;
