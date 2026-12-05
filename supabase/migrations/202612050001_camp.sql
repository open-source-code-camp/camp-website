-- The browser has SELECT-only access. All mutations pass through an authenticated
-- Edge Function and narrowly granted, transactional service-role RPCs.
create schema if not exists private;
create type public.project_status as enum ('pending', 'changes_requested', 'approved', 'rejected');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  github_id bigint not null unique check (github_id > 0),
  username text not null check (username ~ '^[A-Za-z0-9-]{1,39}$'),
  display_name text not null default '', avatar_url text not null default '', bio text not null default ''
);
create unique index profiles_username_unique on public.profiles(lower(username));
create table public.user_roles (
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('admin', 'mentor')), primary key(user_id, role)
);
create table public.domains (
  id text primary key check (id in ('web-dev', 'game-dev', 'ai-ml')),
  name text not null, biome text not null, description text not null,
  capacity integer not null default 12 check (capacity between 0 and 1000)
);
insert into public.domains(id, name, biome, description) values
  ('web-dev', 'Web Development', 'Builder’s Village', 'Craft the web, one component at a time. Build tools that make everyday life a little better.'),
  ('game-dev', 'Game Development', 'Arcade Valley', 'Turn a small idea into a world worth exploring. Make games that bring people together.'),
  ('ai-ml', 'AI & Machine Learning', 'Circuit Caverns', 'Dig into data, experiment with models, and discover what a little intelligence can do.');
create table public.domain_mentors (
  user_id uuid not null references public.profiles(id) on delete cascade,
  domain_id text not null references public.domains(id), primary key(user_id, domain_id)
);
create table public.camp_settings (
  id boolean primary key default true check (id), name text not null default 'Open Source Code Camp',
  starts_at timestamptz not null default now(), ends_at timestamptz,
  registration_open boolean not null default false,
  check (ends_at is null or ends_at > starts_at)
);
insert into public.camp_settings(id) values (true);
create table public.projects (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references public.profiles(id),
  github_repo_id bigint not null unique check (github_repo_id > 0), github_owner_id bigint not null check (github_owner_id > 0),
  repo_owner text not null, repo_name text not null, repo_url text not null,
  title text not null check (char_length(title) between 3 and 100),
  description text not null check (char_length(description) between 40 and 3000),
  domain_id text not null references public.domains(id),
  tech_stack text[] not null default '{}' check (cardinality(tech_stack) <= 10),
  help_needed text not null check (char_length(help_needed) between 1 and 1000),
  deployment_url text not null default '' check (deployment_url = '' or deployment_url ~ '^https://'),
  status public.project_status not null default 'pending',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), approved_at timestamptz,
  last_synced_at timestamptz, last_sync_error text,
  unique(id, github_repo_id), check (status <> 'approved' or approved_at is not null)
);
create unique index one_active_project_per_owner on public.projects(owner_id) where status <> 'rejected';
create index projects_domain_status on public.projects(domain_id, status);
create table public.project_reviews (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id) on delete cascade,
  reviewer_id uuid not null references public.profiles(id), decision public.project_status not null check (decision <> 'pending'),
  feedback text not null default '' check (char_length(feedback) <= 3000), created_at timestamptz not null default now()
);
create index reviews_project on public.project_reviews(project_id);
create table public.pull_requests (
  id uuid primary key default gen_random_uuid(), project_id uuid not null, github_repo_id bigint not null,
  pr_number integer not null check (pr_number > 0), github_user_id bigint not null check (github_user_id > 0),
  author_login text not null, author_avatar text not null default '', title text not null,
  html_url text not null check (html_url ~ '^https://github[.]com/'), merged_at timestamptz not null,
  unique(github_repo_id, pr_number), foreign key (project_id, github_repo_id) references public.projects(id, github_repo_id) on delete cascade
);
create index contributions_author on public.pull_requests(github_user_id, merged_at desc);
create table public.sync_runs (
  id uuid primary key default gen_random_uuid(), started_at timestamptz not null default now(), completed_at timestamptz,
  status text not null default 'running' check (status in ('running', 'success', 'partial', 'failed')),
  projects_checked integer not null default 0, failed_projects integer not null default 0
);
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(), actor_id uuid references public.profiles(id) on delete set null,
  action text not null, entity_id text, details jsonb not null default '{}', created_at timestamptz not null default now()
);
create table public.api_rate_limits (
  user_id uuid not null references public.profiles(id) on delete cascade, bucket timestamptz not null,
  requests integer not null default 1, primary key(user_id, bucket)
);

create function private.is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.user_roles where user_id = (select auth.uid()) and role = 'admin');
$$;
create function private.is_domain_mentor(domain text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.domain_mentors where user_id = (select auth.uid()) and domain_id = domain);
$$;
revoke all on function private.is_admin() from public;
revoke all on function private.is_domain_mentor(text) from public;
grant usage on schema private to anon, authenticated, service_role;
grant execute on function private.is_admin(), private.is_domain_mentor(text) to anon, authenticated, service_role;

alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.domains enable row level security;
alter table public.domain_mentors enable row level security;
alter table public.camp_settings enable row level security;
alter table public.projects enable row level security;
alter table public.project_reviews enable row level security;
alter table public.pull_requests enable row level security;
alter table public.sync_runs enable row level security;
alter table public.audit_logs enable row level security;
alter table public.api_rate_limits enable row level security;

create policy public_profiles on public.profiles for select to anon, authenticated using (true);
create policy own_roles on public.user_roles for select to anon, authenticated using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy public_domains on public.domains for select to anon, authenticated using (true);
create policy public_mentor_assignments on public.domain_mentors for select to anon, authenticated using (true);
create policy public_camp_settings on public.camp_settings for select to anon, authenticated using (true);
create policy visible_projects on public.projects for select to anon, authenticated using (
  status = 'approved' or owner_id = (select auth.uid()) or (select private.is_admin()) or private.is_domain_mentor(domain_id)
);
create policy private_review_feedback on public.project_reviews for select to anon, authenticated using (
  exists(select 1 from public.projects p where p.id = project_id and (p.owner_id = (select auth.uid()) or (select private.is_admin()) or private.is_domain_mentor(p.domain_id)))
);
create policy verified_camp_contributions on public.pull_requests for select to anon, authenticated using (
  exists(select 1 from public.projects p cross join public.camp_settings s where p.id = project_id and p.status = 'approved'
    and merged_at >= greatest(p.approved_at, s.starts_at) and (s.ends_at is null or merged_at <= s.ends_at))
);
create policy admin_sync_history on public.sync_runs for select to authenticated using ((select private.is_admin()));
create policy admin_audit_history on public.audit_logs for select to authenticated using ((select private.is_admin()));
revoke all on public.profiles, public.user_roles, public.domains, public.domain_mentors, public.camp_settings, public.projects,
  public.project_reviews, public.pull_requests, public.sync_runs, public.audit_logs, public.api_rate_limits from anon, authenticated;
grant select on public.profiles, public.user_roles, public.domains, public.domain_mentors, public.camp_settings,
  public.projects, public.project_reviews, public.pull_requests to anon, authenticated;
grant select on public.sync_runs, public.audit_logs to authenticated;
grant all on public.profiles, public.user_roles, public.domains, public.domain_mentors, public.camp_settings, public.projects,
  public.project_reviews, public.pull_requests, public.sync_runs, public.audit_logs, public.api_rate_limits to service_role;

-- Identity fields come from the protected provider identity, never editable user metadata.
create function private.sync_github_profile() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.provider = 'github' and new.provider_id ~ '^[0-9]+$' then
    insert into public.profiles(id, github_id, username, display_name, avatar_url, bio)
    values (new.user_id, new.provider_id::bigint,
      coalesce(new.identity_data->>'user_name', new.identity_data->>'preferred_username'),
      left(coalesce(new.identity_data->>'full_name', new.identity_data->>'name', ''), 200),
      coalesce(new.identity_data->>'avatar_url', ''), '')
    on conflict(id) do update set github_id = excluded.github_id, username = excluded.username,
      display_name = excluded.display_name, avatar_url = excluded.avatar_url;
  end if;
  return new;
end;
$$;
revoke all on function private.sync_github_profile() from public;
create trigger camp_github_identity after insert or update of identity_data on auth.identities for each row execute function private.sync_github_profile();
insert into public.profiles(id, github_id, username, display_name, avatar_url)
select user_id, provider_id::bigint, coalesce(identity_data->>'user_name', identity_data->>'preferred_username'),
  left(coalesce(identity_data->>'full_name', identity_data->>'name', ''), 200), coalesce(identity_data->>'avatar_url', '')
from auth.identities where provider = 'github' and provider_id ~ '^[0-9]+$'
on conflict (id) do nothing;

create function public.check_api_rate_limit(p_actor uuid) returns void language plpgsql security invoker set search_path = '' as $$
declare n integer; window_start timestamptz := date_bin('10 minutes', now(), '2026-01-01'::timestamptz);
begin
  insert into public.api_rate_limits(user_id, bucket) values (p_actor, window_start)
  on conflict(user_id, bucket) do update set requests = public.api_rate_limits.requests + 1 returning requests into n;
  if n > 30 then raise exception 'Too many requests. Please wait before trying again.'; end if;
  delete from public.api_rate_limits where bucket < now() - interval '1 day';
end;
$$;
create function public.submit_proposal(p_actor uuid, p_input jsonb, p_repository jsonb) returns uuid language plpgsql security invoker set search_path = '' as $$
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
  insert into public.projects(id, owner_id, github_repo_id, github_owner_id, repo_owner, repo_name, repo_url, title, description, domain_id, tech_stack, help_needed, deployment_url)
  values(project_id, p_actor, (p_repository->>'id')::bigint, actor_github, p_repository->'owner'->>'login', p_repository->>'name', p_repository->>'html_url',
    btrim(p_input->>'title'), btrim(p_input->>'description'), p_input->>'domain_id', array(select jsonb_array_elements_text(p_input->'tech_stack')), btrim(p_input->>'help_needed'), coalesce(p_input->>'deployment_url',''))
  on conflict(id) do update set github_repo_id=excluded.github_repo_id, github_owner_id=excluded.github_owner_id, repo_owner=excluded.repo_owner,
    repo_name=excluded.repo_name, repo_url=excluded.repo_url, title=excluded.title, description=excluded.description, domain_id=excluded.domain_id,
    tech_stack=excluded.tech_stack, help_needed=excluded.help_needed, deployment_url=excluded.deployment_url, status='pending', updated_at=now();
  insert into public.audit_logs(actor_id, action, entity_id) values(p_actor, 'project.submitted', project_id::text);
  return project_id;
end;
$$;
create function public.review_proposal(p_actor uuid, p_project uuid, p_decision public.project_status, p_feedback text) returns void language plpgsql security invoker set search_path = '' as $$
declare proposal public.projects; capacity_limit integer; occupied integer;
begin
  select * into proposal from public.projects where id = p_project for update;
  if not found then raise exception 'Proposal not found.'; end if;
  if not exists(select 1 from public.user_roles where user_id=p_actor and role='admin') and not exists(select 1 from public.domain_mentors where user_id=p_actor and domain_id=proposal.domain_id) then
    raise exception 'You are not assigned to review this domain.';
  end if;
  if proposal.owner_id = p_actor then raise exception 'Another mentor or administrator must review your own proposal.'; end if;
  if proposal.status <> 'pending' then raise exception 'This proposal is no longer awaiting review.'; end if;
  if p_decision not in ('approved','rejected','changes_requested') then raise exception 'Choose a valid review decision.'; end if;
  if p_decision <> 'approved' and char_length(btrim(coalesce(p_feedback,''))) = 0 then raise exception 'Add feedback so the owner knows what to do next.'; end if;
  if p_decision = 'approved' then
    select capacity into capacity_limit from public.domains where id=proposal.domain_id for update;
    select count(*) into occupied from public.projects where domain_id=proposal.domain_id and status='approved';
    if occupied >= capacity_limit then raise exception 'This domain is full. No slot was reserved.'; end if;
  end if;
  update public.projects set status=p_decision, approved_at=case when p_decision='approved' then now() else null end, updated_at=now() where id=p_project;
  insert into public.project_reviews(project_id, reviewer_id, decision, feedback) values(p_project, p_actor, p_decision, btrim(coalesce(p_feedback,'')));
  insert into public.audit_logs(actor_id, action, entity_id, details) values(p_actor, 'project.reviewed', p_project::text, jsonb_build_object('decision',p_decision));
end;
$$;
create function public.edit_approved_project(p_actor uuid, p_project uuid, p_description text, p_deployment_url text) returns void language plpgsql security invoker set search_path = '' as $$
begin
  update public.projects set description=btrim(p_description), deployment_url=p_deployment_url, updated_at=now() where id=p_project and owner_id=p_actor and status='approved';
  if not found then raise exception 'Only the owner can edit an approved project.'; end if;
  insert into public.audit_logs(actor_id, action, entity_id) values(p_actor, 'project.updated', p_project::text);
end;
$$;
create function public.set_domain_capacity(p_actor uuid, p_domain text, p_capacity integer) returns void language plpgsql security invoker set search_path = '' as $$
declare occupied integer;
begin
  if not exists(select 1 from public.user_roles where user_id=p_actor and role='admin') then raise exception 'Administrator access required.'; end if;
  perform 1 from public.domains where id=p_domain for update;
  if not found then raise exception 'Domain not found.'; end if;
  select count(*) into occupied from public.projects where domain_id=p_domain and status='approved';
  if p_capacity < occupied or p_capacity < 0 or p_capacity > 1000 then raise exception 'Capacity cannot be below approved project count or above 1,000.'; end if;
  update public.domains set capacity=p_capacity where id=p_domain;
  insert into public.audit_logs(actor_id, action, entity_id, details) values(p_actor,'domain.capacity_changed',p_domain,jsonb_build_object('capacity',p_capacity));
end;
$$;
create function public.assign_domain_mentor(p_actor uuid, p_user uuid, p_domain text, p_remove boolean default false) returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not exists(select 1 from public.user_roles where user_id=p_actor and role='admin') then raise exception 'Administrator access required.'; end if;
  if p_remove then
    delete from public.domain_mentors where user_id=p_user and domain_id=p_domain;
    if not exists(select 1 from public.domain_mentors where user_id=p_user) then delete from public.user_roles where user_id=p_user and role='mentor'; end if;
  else
    insert into public.domain_mentors(user_id,domain_id) values(p_user,p_domain) on conflict do nothing;
    insert into public.user_roles(user_id,role) values(p_user,'mentor') on conflict do nothing;
  end if;
  insert into public.audit_logs(actor_id,action,entity_id,details) values(p_actor,'mentor.assignment_changed',p_user::text,jsonb_build_object('domain',p_domain,'removed',p_remove));
end;
$$;
create function public.change_camp_settings(p_actor uuid, p_settings jsonb) returns void language plpgsql security invoker set search_path = '' as $$
declare previous public.camp_settings;
begin
  if not exists(select 1 from public.user_roles where user_id=p_actor and role='admin') then raise exception 'Administrator access required.'; end if;
  select * into previous from public.camp_settings where id for update;
  update public.camp_settings set starts_at=(p_settings->>'starts_at')::timestamptz, ends_at=nullif(p_settings->>'ends_at','')::timestamptz,
    registration_open=(p_settings->>'registration_open')::boolean where id;
  if previous.starts_at is distinct from (p_settings->>'starts_at')::timestamptz or previous.ends_at is distinct from nullif(p_settings->>'ends_at','')::timestamptz then
    update public.projects set last_synced_at=null where status='approved';
  end if;
  insert into public.audit_logs(actor_id,action,details) values(p_actor,'camp.settings_changed',p_settings);
end;
$$;

-- Coordinate checkpoint writes with camp-window edits. A sync that began with an
-- older window must not overwrite the backfill reset performed by an administrator.
create function public.complete_repository_sync(p_project uuid, p_started timestamptz, p_starts timestamptz, p_ends timestamptz, p_repository jsonb)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare current_settings public.camp_settings;
begin
  select * into current_settings from public.camp_settings where id for share;
  if current_settings.starts_at is distinct from p_starts or current_settings.ends_at is distinct from p_ends then return false; end if;
  update public.projects set repo_owner=p_repository->'owner'->>'login', repo_name=p_repository->>'name', repo_url=p_repository->>'html_url', last_synced_at=p_started, last_sync_error=null
    where id=p_project and status='approved' and github_repo_id=(p_repository->>'id')::bigint and github_owner_id=(p_repository->'owner'->>'id')::bigint;
  if not found then raise exception 'Project identity changed during synchronization.'; end if;
  return true;
end;
$$;

revoke all on function public.check_api_rate_limit(uuid), public.submit_proposal(uuid,jsonb,jsonb), public.review_proposal(uuid,uuid,public.project_status,text),
  public.edit_approved_project(uuid,uuid,text,text), public.set_domain_capacity(uuid,text,integer), public.assign_domain_mentor(uuid,uuid,text,boolean), public.change_camp_settings(uuid,jsonb), public.complete_repository_sync(uuid,timestamptz,timestamptz,timestamptz,jsonb) from public, anon, authenticated;
grant execute on function public.check_api_rate_limit(uuid), public.submit_proposal(uuid,jsonb,jsonb), public.review_proposal(uuid,uuid,public.project_status,text),
  public.edit_approved_project(uuid,uuid,text,text), public.set_domain_capacity(uuid,text,integer), public.assign_domain_mentor(uuid,uuid,text,boolean), public.change_camp_settings(uuid,jsonb), public.complete_repository_sync(uuid,timestamptz,timestamptz,timestamptz,jsonb) to service_role;
