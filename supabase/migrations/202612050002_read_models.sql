-- Additive read models and repository snapshots. All public reads obey RLS;
-- private workspaces additionally check the caller, never an actor supplied by UI.
alter table public.projects
  add column stars_count integer check (stars_count >= 0),
  add column open_issues_count integer check (open_issues_count >= 0),
  add column has_issues boolean,
  add column metadata_synced_at timestamptz,
  add column metadata_sync_error text;
create index contributions_project_date on public.pull_requests(project_id, merged_at desc);
create table public.camp_sync_status (
  id boolean primary key default true check(id),
  last_complete_sync_at timestamptz,
  last_run_at timestamptz
);
insert into public.camp_sync_status(id) values(true);
alter table public.camp_sync_status enable row level security;
revoke all on public.camp_sync_status from anon, authenticated;
grant select on public.camp_sync_status to anon, authenticated;
grant all on public.camp_sync_status to service_role;
create policy public_sync_summary on public.camp_sync_status for select to anon,authenticated using(true);

create view public.eligible_contributions with (security_invoker=true) as
select r.id,r.project_id,r.github_repo_id,r.pr_number,r.github_user_id,
  coalesce(u.username,r.author_login) as author_login,
  coalesce(nullif(u.avatar_url,''),r.author_avatar) as author_avatar,
  r.title,r.html_url,r.merged_at,p.title as project_title,p.domain_id
from public.pull_requests r
join public.projects p on p.id=r.project_id
cross join public.camp_settings s
left join public.profiles u on u.github_id=r.github_user_id
where p.status='approved' and r.merged_at>=greatest(p.approved_at,s.starts_at)
  and (s.ends_at is null or r.merged_at<=s.ends_at)
  and right(lower(r.author_login),5)<>'[bot]';
create view public.project_summaries with (security_invoker=true) as
select p.*,coalesce(u.avatar_url,'') as owner_avatar_url,coalesce(u.username,p.repo_owner) as owner_username,
  c.merged_prs,c.contributors_count
from public.projects p
left join public.profiles u on u.id=p.owner_id
cross join lateral (select count(*) as merged_prs,count(distinct r.github_user_id) as contributors_count from public.eligible_contributions r where r.project_id=p.id) c
where p.status='approved';
grant select on public.eligible_contributions,public.project_summaries to anon,authenticated,service_role;

create function public.get_sync_health() returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'last_complete_sync_at',(select last_complete_sync_at from public.camp_sync_status where id),
    'last_run_at',(select last_run_at from public.camp_sync_status where id),
    'pending_projects',count(*) filter(where last_synced_at is null),
    'failed_projects',count(*) filter(where last_sync_error is not null),
    'metadata_pending_projects',count(*) filter(where metadata_synced_at is null),
    'metadata_failed_projects',count(*) filter(where metadata_sync_error is not null)
  ) from public.projects where status='approved';
$$;

create function public.get_home_summary() returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'domains',coalesce((select jsonb_agg(to_jsonb(d) || jsonb_build_object('approved_projects',(select count(*) from public.projects p where p.domain_id=d.id and p.status='approved')) order by case d.id when 'web-dev' then 1 when 'game-dev' then 2 else 3 end) from public.domains d),'[]'::jsonb),
    'settings',(select to_jsonb(s) from public.camp_settings s where id),
    'mentors',coalesce((select jsonb_agg(to_jsonb(u) order by u.username) from public.profiles u where exists(select 1 from public.domain_mentors m where m.user_id=u.id)),'[]'::jsonb),
    'stats',jsonb_build_object('approved_projects',(select count(*) from public.projects where status='approved'),
      'merged_prs',(select count(*) from public.eligible_contributions),
      'available_slots',(select coalesce(sum(greatest(0,d.capacity-(select count(*) from public.projects p where p.domain_id=d.id and p.status='approved'))),0) from public.domains d)),
    'sync',public.get_sync_health()
  );
$$;

create function public.list_projects(p_domain text default null,p_search text default '',p_technology text default null,p_page integer default 1,p_page_size integer default 25)
returns jsonb language sql stable security invoker set search_path='' as $$
  with filtered as (
    select * from public.project_summaries p where (p_domain is null or p.domain_id=p_domain)
      and (p_technology is null or p_technology=any(p.tech_stack))
      and concat_ws(' ',p.title,p.description,array_to_string(p.tech_stack,' '),p.help_needed) ilike '%'||left(coalesce(p_search,''),200)||'%'
  ), page_rows as (
    select * from filtered order by created_at desc,id limit least(50,greatest(1,p_page_size)) offset ((greatest(1,p_page)::bigint-1)*least(50,greatest(1,p_page_size)))
  ) select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc,p.id) from page_rows p),'[]'::jsonb),
      'total',(select count(*) from filtered),'page',greatest(1,p_page),'page_size',least(50,greatest(1,p_page_size)), 'all_projects',(select count(*) from public.project_summaries), 'technologies',to_jsonb(array(select distinct unnest(tech_stack) from public.project_summaries order by 1)));
$$;

create function public.get_project_details(p_project uuid,p_page integer default 1,p_page_size integer default 25)
returns jsonb language sql stable security invoker set search_path='' as $$
  with visible as (select p.*,coalesce(u.avatar_url,'') as owner_avatar_url,coalesce(u.username,p.repo_owner) as owner_username from public.projects p left join public.profiles u on u.id=p.owner_id where p.id=p_project),
  activity as (select r.* from public.eligible_contributions r where r.project_id=p_project and exists(select 1 from visible)),
  page_rows as (select * from activity order by merged_at desc,id limit least(50,greatest(1,p_page_size)) offset ((greatest(1,p_page)::bigint-1)*least(50,greatest(1,p_page_size))))
  select jsonb_build_object(
    'project',(select to_jsonb(p)||jsonb_build_object('merged_prs',(select count(*) from activity),'contributors_count',(select count(distinct github_user_id) from activity)) from visible p),
    'contributions',coalesce((select jsonb_agg(to_jsonb(r) order by r.merged_at desc,r.id) from page_rows r),'[]'::jsonb),
    'total',(select count(*) from activity),'page',greatest(1,p_page),'page_size',least(50,greatest(1,p_page_size)));
$$;

create function public.get_leaderboard(p_domain text default null,p_search text default '',p_page integer default 1,p_page_size integer default 25)
returns jsonb language sql stable security invoker set search_path='' as $$
  with totals as (
    select u.id as profile_id,u.github_id,u.username,u.display_name,u.avatar_url,count(*) as merged_prs,count(distinct r.project_id) as projects_count
    from public.eligible_contributions r join public.profiles u on u.github_id=r.github_user_id
    where p_domain is null or r.domain_id=p_domain group by u.id
  ), ranked as (
    select t.*,rank() over(order by merged_prs desc) as rank,
      (select count(*) from public.eligible_contributions c where c.github_user_id=t.github_id) as global_merged_prs,
      (select count(distinct c.project_id) from public.eligible_contributions c where c.github_user_id=t.github_id) as global_projects_count
    from totals t
  ), filtered as (select * from ranked where username ilike '%'||left(coalesce(p_search,''),100)||'%'),
  page_rows as (select * from filtered order by rank,lower(username),github_id limit least(50,greatest(1,p_page_size)) offset ((greatest(1,p_page)::bigint-1)*least(50,greatest(1,p_page_size))))
  select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(r) order by r.rank,lower(r.username),r.github_id) from page_rows r),'[]'::jsonb),
    'total',(select count(*) from filtered),'page',greatest(1,p_page),'page_size',least(50,greatest(1,p_page_size)),
    'stats',jsonb_build_object('merged_prs',(select coalesce(sum(merged_prs),0) from totals),'contributors',(select count(*) from totals),
      'projects',(select count(*) from public.projects where status='approved' and (p_domain is null or domain_id=p_domain))),
    'sync',public.get_sync_health());
$$;

create function public.get_contributor(p_username text,p_page integer default 1,p_page_size integer default 25)
returns jsonb language sql stable security invoker set search_path='' as $$
  with registered as (select * from public.profiles where lower(username)=lower(p_username)),
  fallback as (select * from public.eligible_contributions where lower(author_login)=lower(p_username) order by merged_at desc,id limit 1),
  identity as (
    select github_id,username,to_jsonb(u) as profile from registered u
    union all select github_user_id,author_login,jsonb_build_object('id','github:'||github_user_id::text,'github_id',github_user_id,'username',author_login,'display_name',author_login,'avatar_url',author_avatar,'bio','') from fallback where not exists(select 1 from registered)
  ), activity as (select r.* from public.eligible_contributions r join identity i on i.github_id=r.github_user_id),
  page_rows as (select * from activity order by merged_at desc,id limit least(50,greatest(1,p_page_size)) offset ((greatest(1,p_page)::bigint-1)*least(50,greatest(1,p_page_size))))
  select jsonb_build_object('profile',(select profile from identity),'registered',exists(select 1 from registered),
    'summary',jsonb_build_object('github_id',coalesce((select github_id from identity),0),'username',coalesce((select username from identity),''),'merged_prs',(select count(*) from activity),'projects_count',(select count(distinct project_id) from activity)),
    'contributions',coalesce((select jsonb_agg(to_jsonb(r) order by r.merged_at desc,r.id) from page_rows r),'[]'::jsonb),'total',(select count(*) from activity),'page',greatest(1,p_page),'page_size',least(50,greatest(1,p_page_size)));
$$;

create function public.get_my_dashboard(p_page integer default 1,p_page_size integer default 25)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare actor uuid := auth.uid(); person public.profiles; activity jsonb;
begin
  if actor is null then raise exception 'Sign in to see your dashboard.' using errcode='42501'; end if;
  select * into person from public.profiles where id=actor;
  if not found then raise exception 'GitHub profile not ready.' using errcode='42501'; end if;
  activity:=public.get_contributor(person.username,p_page,p_page_size);
  return jsonb_build_object(
    'projects',coalesce((select jsonb_agg(to_jsonb(p)||jsonb_build_object('merged_prs',(select count(*) from public.eligible_contributions r where r.project_id=p.id),'contributors_count',(select count(distinct github_user_id) from public.eligible_contributions r where r.project_id=p.id)) order by p.created_at desc,p.id) from public.projects p where owner_id=actor),'[]'::jsonb),
    'reviews',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from public.project_reviews r join public.projects p on p.id=r.project_id where p.owner_id=actor),'[]'::jsonb),
    'contributions',activity->'contributions','summary',activity->'summary','total',activity->'total','page',activity->'page','page_size',activity->'page_size');
end;
$$;

create function public.list_review_proposals(p_domain text default null,p_page integer default 1,p_page_size integer default 25)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb;
begin
  if auth.uid() is null or (not private.is_admin() and not exists(select 1 from public.domain_mentors where user_id=auth.uid())) then raise exception 'Assigned mentor access required.' using errcode='42501'; end if;
  with filtered as (
    select p.* from public.projects p where status='pending' and (p_domain is null or p.domain_id=p_domain)
      and (private.is_admin() or private.is_domain_mentor(p.domain_id))
  ), page_rows as (select * from filtered order by created_at,id limit least(50,greatest(1,p_page_size)) offset ((greatest(1,p_page)::bigint-1)*least(50,greatest(1,p_page_size))))
  select jsonb_build_object('projects',coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at,p.id) from page_rows p),'[]'::jsonb),
    'domains',coalesce((select jsonb_agg(to_jsonb(d)||jsonb_build_object('approved_projects',(select count(*) from public.projects p where p.domain_id=d.id and p.status='approved')) order by d.id) from public.domains d where private.is_admin() or private.is_domain_mentor(d.id)),'[]'::jsonb),
    'total',(select count(*) from filtered),'page',greatest(1,p_page),'page_size',least(50,greatest(1,p_page_size))) into result;
  return result;
end;
$$;

create function public.get_admin_overview(p_profile_query text default '',p_page integer default 1,p_page_size integer default 25)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb;
begin
  if not private.is_admin() then raise exception 'Administrator access required.' using errcode='42501'; end if;
  select jsonb_build_object(
    'projects',coalesce((select jsonb_agg(to_jsonb(p) order by p.title) from public.project_summaries p),'[]'::jsonb),
    'profiles',coalesce((select jsonb_agg(to_jsonb(u) order by u.username) from (select * from public.profiles where username ilike '%'||left(coalesce(p_profile_query,''),100)||'%' order by username limit 25) u),'[]'::jsonb),
    'mentor_profiles',coalesce((select jsonb_agg(to_jsonb(u) order by u.username) from public.profiles u where exists(select 1 from public.domain_mentors m where m.user_id=u.id)),'[]'::jsonb),
    'total_profiles',(select count(*) from public.profiles where username ilike '%'||left(coalesce(p_profile_query,''),100)||'%'),
    'domains',(public.get_home_summary()->'domains'),
    'mentors',coalesce((select jsonb_agg(to_jsonb(m) order by m.domain_id,m.user_id) from public.domain_mentors m),'[]'::jsonb),
    'settings',(select to_jsonb(s) from public.camp_settings s where id),
    'sync_runs',coalesce((select jsonb_agg(to_jsonb(r) order by r.started_at desc,r.id) from (select * from public.sync_runs order by started_at desc,id limit 25) r),'[]'::jsonb),
    'audit_logs',coalesce((select jsonb_agg(to_jsonb(a)||jsonb_build_object('actor_username',(select username from public.profiles where id=a.actor_id)) order by a.created_at desc,a.id) from (select * from public.audit_logs order by created_at desc,id limit least(50,greatest(1,p_page_size)) offset ((greatest(1,p_page)::bigint-1)*least(50,greatest(1,p_page_size)))) a),'[]'::jsonb),
    'total_audit_logs',(select count(*) from public.audit_logs),'page',greatest(1,p_page),'page_size',least(50,greatest(1,p_page_size)),
    'sync',public.get_sync_health()) into result;
  return result;
end;
$$;

create function public.save_repository_metadata(p_project uuid,p_repository jsonb,p_open_issues integer,p_synced timestamptz)
returns void language plpgsql security invoker set search_path='' as $$
begin
  if p_synced is null or (p_repository->>'stargazers_count') is null or ((p_repository->>'has_issues')::boolean and p_open_issues is null) then raise exception 'Repository metadata snapshot is incomplete.'; end if;
  update public.projects set stars_count=(p_repository->>'stargazers_count')::integer,
    has_issues=(p_repository->>'has_issues')::boolean,open_issues_count=case when (p_repository->>'has_issues')::boolean then p_open_issues else null end,
    metadata_synced_at=p_synced,metadata_sync_error=null
  where id=p_project and status='approved' and github_repo_id=(p_repository->>'id')::bigint
    and github_owner_id=(p_repository->'owner'->>'id')::bigint and not (p_repository->>'private')::boolean;
  if not found then raise exception 'Repository identity or visibility changed.'; end if;
end;
$$;

revoke all on function public.get_sync_health(),public.get_home_summary(),public.list_projects(text,text,text,integer,integer),public.get_project_details(uuid,integer,integer),public.get_leaderboard(text,text,integer,integer),public.get_contributor(text,integer,integer),public.get_my_dashboard(integer,integer),public.list_review_proposals(text,integer,integer),public.get_admin_overview(text,integer,integer),public.save_repository_metadata(uuid,jsonb,integer,timestamptz) from public,anon,authenticated;
grant execute on function public.get_sync_health(),public.get_home_summary(),public.list_projects(text,text,text,integer,integer),public.get_project_details(uuid,integer,integer),public.get_leaderboard(text,text,integer,integer),public.get_contributor(text,integer,integer) to anon,authenticated,service_role;
grant execute on function public.get_my_dashboard(integer,integer),public.list_review_proposals(text,integer,integer),public.get_admin_overview(text,integer,integer) to authenticated,service_role;
grant execute on function public.save_repository_metadata(uuid,jsonb,integer,timestamptz) to service_role;

-- Repository counts are trusted verification output, never user-form values.
create or replace function public.submit_proposal(p_actor uuid, p_input jsonb, p_repository jsonb) returns uuid language plpgsql security invoker set search_path = '' as $$
declare project_id uuid := coalesce(nullif(p_input->>'id','')::uuid, gen_random_uuid()); actor_github bigint; old_project public.projects;
begin
  if not (select registration_open from public.camp_settings where id) then raise exception 'Project registration is currently closed.'; end if;
  select github_id into actor_github from public.profiles where id = p_actor;
  if actor_github is null or actor_github <> (p_repository->'owner'->>'id')::bigint or p_repository->'owner'->>'type' <> 'User' or (p_repository->>'private')::boolean then
    raise exception 'Register a public repository owned by your personal GitHub account.';
  end if;
  select * into old_project from public.projects where id = project_id for update;
  if found and (old_project.owner_id <> p_actor or old_project.status not in ('changes_requested', 'rejected')) then raise exception 'This proposal cannot be resubmitted.'; end if;
  if not found and nullif(p_input->>'id','') is not null then raise exception 'Proposal not found.'; end if;
  insert into public.projects(id, owner_id, github_repo_id, github_owner_id, repo_owner, repo_name, repo_url, title, description, domain_id, tech_stack, help_needed, deployment_url, stars_count, has_issues)
  values(project_id, p_actor, (p_repository->>'id')::bigint, actor_github, p_repository->'owner'->>'login', p_repository->>'name', p_repository->>'html_url',
    btrim(p_input->>'title'), btrim(p_input->>'description'), p_input->>'domain_id', array(select jsonb_array_elements_text(p_input->'tech_stack')), btrim(p_input->>'help_needed'), coalesce(p_input->>'deployment_url',''), (p_repository->>'stargazers_count')::integer, (p_repository->>'has_issues')::boolean)
  on conflict(id) do update set github_repo_id=excluded.github_repo_id, github_owner_id=excluded.github_owner_id, repo_owner=excluded.repo_owner,
    repo_name=excluded.repo_name, repo_url=excluded.repo_url, title=excluded.title, description=excluded.description, domain_id=excluded.domain_id,
    tech_stack=excluded.tech_stack, help_needed=excluded.help_needed, deployment_url=excluded.deployment_url, stars_count=excluded.stars_count, has_issues=excluded.has_issues, open_issues_count=null, metadata_synced_at=null, metadata_sync_error=null, status='pending', updated_at=now();
  insert into public.audit_logs(actor_id, action, entity_id) values(p_actor, 'project.submitted', project_id::text);
  return project_id;
end;
$$;

-- A camp-window edit invalidates the public complete-run time, just as it resets
-- PR checkpoints in change_camp_settings. This also covers direct organizer edits.
create function private.invalidate_sync_summary() returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.camp_sync_status set last_complete_sync_at=null where id;
  update public.projects set last_synced_at=null where status='approved';
  return new;
end;
$$;
revoke all on function private.invalidate_sync_summary() from public,anon,authenticated;
create trigger camp_window_sync_reset after update of starts_at,ends_at on public.camp_settings
  for each row when (old.starts_at is distinct from new.starts_at or old.ends_at is distinct from new.ends_at)
  execute function private.invalidate_sync_summary();

-- Finalize under the same camp-settings lock used by the per-repository checkpoint.
-- A new approval or date edit during a run cannot be advertised as a complete sync.
create function public.finish_sync_run(p_run uuid,p_started timestamptz,p_starts timestamptz,p_ends timestamptz,p_checked integer,p_failed integer)
returns boolean language plpgsql security invoker set search_path='' as $$
declare settings public.camp_settings; complete boolean; finished timestamptz:=clock_timestamp();
begin
  select * into settings from public.camp_settings where id for share;
  complete:=p_failed=0 and settings.starts_at is not distinct from p_starts and settings.ends_at is not distinct from p_ends
    and not exists(select 1 from public.projects where status='approved' and (last_synced_at is null or last_synced_at<p_started or metadata_synced_at is null or metadata_synced_at<p_started or last_sync_error is not null or metadata_sync_error is not null));
  update public.camp_sync_status set last_run_at=finished,last_complete_sync_at=case when complete then finished else last_complete_sync_at end where id;
  update public.sync_runs set completed_at=finished,status=case when complete then 'success' when p_checked>p_failed then 'partial' else 'failed' end,projects_checked=p_checked,failed_projects=p_failed where id=p_run;
  return complete;
end;
$$;
revoke all on function public.finish_sync_run(uuid,timestamptz,timestamptz,timestamptz,integer,integer) from public,anon,authenticated;
grant execute on function public.finish_sync_run(uuid,timestamptz,timestamptz,timestamptz,integer,integer) to service_role;
