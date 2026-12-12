-- Phase 1: Org slot repositories, first-merged-PR booking, mentor personal repos,
-- thumbnails, mentor/maintainer attribution, and pre-login GitHub progress linking.

create table public.domain_slots (
  id uuid primary key default gen_random_uuid(),
  domain_id text not null references public.domains(id),
  slot_number integer not null check (slot_number > 0),
  repo_owner text not null,
  repo_name text not null,
  repo_url text not null,
  github_repo_id bigint unique check (github_repo_id is null or github_repo_id > 0),
  status text not null default 'open' check (status in ('open', 'booked')),
  booked_project_id uuid unique,
  booked_by_user_id uuid references public.profiles(id) on delete set null,
  booked_by_github_id bigint check (booked_by_github_id is null or booked_by_github_id > 0),
  booked_by_login text not null default '',
  booked_pr_number integer check (booked_pr_number is null or booked_pr_number > 0),
  booked_at timestamptz,
  maintainer_granted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (domain_id, slot_number),
  unique (repo_owner, repo_name)
);

alter table public.domain_slots enable row level security;
revoke all on public.domain_slots from anon, authenticated;
grant select on public.domain_slots to anon, authenticated;
grant all on public.domain_slots to service_role;
create policy public_domain_slots on public.domain_slots for select to anon, authenticated using (true);

alter table public.projects
  alter column owner_id drop not null,
  add column source_type text not null default 'org_slot' check (source_type in ('org_slot', 'mentor_personal')),
  add column slot_id uuid unique references public.domain_slots(id) on delete set null,
  add column mentor_id uuid references public.profiles(id) on delete set null,
  add column thumbnail_url text not null default '' check (thumbnail_url = '' or thumbnail_url ~ '^https://');

alter table public.domain_slots
  add constraint domain_slots_booked_project_fk
  foreign key (booked_project_id) references public.projects(id) on delete set null;

drop index if exists public.one_active_project_per_owner;
create unique index one_active_project_per_owner
  on public.projects(owner_id)
  where status <> 'rejected' and source_type <> 'mentor_personal' and owner_id is not null;

create unique index one_booked_slot_per_github_user
  on public.projects(github_owner_id)
  where status <> 'rejected' and source_type = 'org_slot' and slot_id is not null;

-- Attach any slot or maintained project won on GitHub before the author signed in.
create or replace function private.sync_github_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.provider = 'github' and new.provider_id ~ '^[0-9]+$' then
    insert into public.profiles(id, github_id, username, display_name, avatar_url, bio)
    values (
      new.user_id,
      new.provider_id::bigint,
      coalesce(new.identity_data->>'user_name', new.identity_data->>'preferred_username'),
      left(coalesce(new.identity_data->>'full_name', new.identity_data->>'name', ''), 200),
      coalesce(new.identity_data->>'avatar_url', ''),
      ''
    )
    on conflict(id) do update set
      github_id = excluded.github_id,
      username = excluded.username,
      display_name = excluded.display_name,
      avatar_url = excluded.avatar_url;

    update public.domain_slots
      set booked_by_user_id = new.user_id
      where booked_by_github_id = new.provider_id::bigint
        and booked_by_user_id is null;

    update public.projects
      set owner_id = new.user_id
      where github_owner_id = new.provider_id::bigint
        and owner_id is null;
  end if;
  return new;
end;
$$;
revoke all on function private.sync_github_profile() from public;

-- Update eligible_contributions first, then recreate project_summaries so newly added
-- projects columns don't shift existing view column positions.
create or replace view public.eligible_contributions with (security_invoker=true) as
select r.id, r.project_id, r.github_repo_id, r.pr_number, r.github_user_id,
  coalesce(u.username, r.author_login) as author_login,
  coalesce(nullif(u.avatar_url, ''), r.author_avatar) as author_avatar,
  r.title, r.html_url, r.merged_at, p.title as project_title, p.domain_id
from public.pull_requests r
join public.projects p on p.id = r.project_id
cross join public.camp_settings s
left join public.profiles u on u.github_id = r.github_user_id
left join public.domain_slots sl on sl.id = p.slot_id
where p.status = 'approved'
  and r.merged_at >= greatest(p.approved_at, s.starts_at)
  and (s.ends_at is null or r.merged_at <= s.ends_at)
  and (sl.booked_pr_number is null or r.pr_number <> sl.booked_pr_number)
  and right(lower(r.author_login), 5) <> '[bot]';

drop view if exists public.project_summaries;
create view public.project_summaries with (security_invoker=true) as
select
  p.*,
  coalesce(u.avatar_url, '') as owner_avatar_url,
  coalesce(u.username, nullif(sl.booked_by_login, ''), p.repo_owner) as owner_username,
  c.merged_prs,
  c.contributors_count,
  coalesce(nullif(u.display_name, ''), u.username, nullif(sl.booked_by_login, ''), p.repo_owner) as owner_display_name,
  coalesce(m.username, '') as mentor_username,
  coalesce(nullif(m.display_name, ''), m.username, '') as mentor_display_name,
  coalesce(m.avatar_url, '') as mentor_avatar_url,
  sl.slot_number
from public.projects p
left join public.profiles u on u.id = p.owner_id
left join public.profiles m on m.id = p.mentor_id
left join public.domain_slots sl on sl.id = p.slot_id
cross join lateral (
  select count(*) as merged_prs, count(distinct r.github_user_id) as contributors_count
  from public.eligible_contributions r
  where r.project_id = p.id
) c
where p.status = 'approved';

grant select on public.project_summaries to anon, authenticated, service_role;

create or replace function public.list_projects(
  p_domain text default null,
  p_search text default '',
  p_technology text default null,
  p_page integer default 1,
  p_page_size integer default 25
) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with filtered as (
    select * from public.project_summaries p
    where (p_domain is null or p.domain_id = p_domain)
      and (p_technology is null or p_technology = any(p.tech_stack))
      and concat_ws(' ', p.title, p.description, array_to_string(p.tech_stack, ' '), p.help_needed)
        ilike '%' || left(coalesce(p_search, ''), 200) || '%'
  ),
  page_rows as (
    select * from filtered
    order by created_at desc, id
    limit least(50, greatest(1, p_page_size))
    offset ((greatest(1, p_page)::bigint - 1) * least(50, greatest(1, p_page_size)))
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc, p.id) from page_rows p), '[]'::jsonb),
    'total', (select count(*) from filtered),
    'page', greatest(1, p_page),
    'page_size', least(50, greatest(1, p_page_size)),
    'all_projects', (select count(*) from public.project_summaries),
    'technologies', to_jsonb(array(select distinct unnest(tech_stack) from public.project_summaries order by 1))
  );
$$;

-- Update read models to expose slots, domain mentors, mentor names, maintainer names, and thumbnails.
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
          'avatar_url', u.avatar_url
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

create or replace function public.get_project_details(
  p_project uuid,
  p_page integer default 1,
  p_page_size integer default 25
) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with visible as (
    select
      p.*,
      coalesce(u.avatar_url, '') as owner_avatar_url,
      coalesce(u.username, nullif(sl.booked_by_login, ''), p.repo_owner) as owner_username,
      coalesce(nullif(u.display_name, ''), u.username, nullif(sl.booked_by_login, ''), p.repo_owner) as owner_display_name,
      coalesce(m.username, '') as mentor_username,
      coalesce(nullif(m.display_name, ''), m.username, '') as mentor_display_name,
      coalesce(m.avatar_url, '') as mentor_avatar_url,
      sl.slot_number
    from public.projects p
    left join public.profiles u on u.id = p.owner_id
    left join public.profiles m on m.id = p.mentor_id
    left join public.domain_slots sl on sl.id = p.slot_id
    where p.id = p_project
  ),
  activity as (
    select r.* from public.eligible_contributions r
    where r.project_id = p_project and exists (select 1 from visible)
  ),
  page_rows as (
    select * from activity
    order by merged_at desc, id
    limit least(50, greatest(1, p_page_size))
    offset ((greatest(1, p_page)::bigint - 1) * least(50, greatest(1, p_page_size)))
  )
  select jsonb_build_object(
    'project', (
      select to_jsonb(p) || jsonb_build_object(
        'merged_prs', (select count(*) from activity),
        'contributors_count', (select count(distinct github_user_id) from activity)
      )
      from visible p
    ),
    'contributions', coalesce((select jsonb_agg(to_jsonb(r) order by r.merged_at desc, r.id) from page_rows r), '[]'::jsonb),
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
    'reviews', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.created_at desc)
      from public.project_reviews r
      join public.projects p on p.id = r.project_id
      where p.owner_id = actor
    ), '[]'::jsonb),
    'contributions', activity->'contributions',
    'summary', activity->'summary',
    'total', activity->'total',
    'page', activity->'page',
    'page_size', activity->'page_size'
  );
end;
$$;

create or replace function public.list_review_proposals(
  p_domain text default null,
  p_page integer default 1,
  p_page_size integer default 25
) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare result jsonb;
begin
  if auth.uid() is null or (not private.is_admin() and not exists (select 1 from public.domain_mentors where user_id = auth.uid())) then
    raise exception 'Assigned mentor access required.' using errcode = '42501';
  end if;
  with filtered as (
    select p.* from public.projects p
    where status = 'pending'
      and (p_domain is null or p.domain_id = p_domain)
      and (private.is_admin() or private.is_domain_mentor(p.domain_id))
  ),
  page_rows as (
    select * from filtered
    order by created_at, id
    limit least(50, greatest(1, p_page_size))
    offset ((greatest(1, p_page)::bigint - 1) * least(50, greatest(1, p_page_size)))
  )
  select jsonb_build_object(
    'projects', coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at, p.id) from page_rows p), '[]'::jsonb),
    'domains', coalesce((
      select jsonb_agg(
        to_jsonb(d) || jsonb_build_object(
          'approved_projects', (
            select count(*) from public.projects p
            where p.domain_id = d.id and p.status = 'approved' and p.source_type <> 'mentor_personal'
          )
        )
        order by d.id
      )
      from public.domains d
      where private.is_admin() or private.is_domain_mentor(d.id)
    ), '[]'::jsonb),
    'slots', coalesce((
      select jsonb_agg(to_jsonb(s) order by s.domain_id, s.slot_number)
      from public.domain_slots s
      where (p_domain is null or s.domain_id = p_domain)
        and (private.is_admin() or private.is_domain_mentor(s.domain_id))
    ), '[]'::jsonb),
    'total', (select count(*) from filtered),
    'page', greatest(1, p_page),
    'page_size', least(50, greatest(1, p_page_size))
  ) into result;
  return result;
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

-- Update existing submit_proposal / review_proposal / set_domain_capacity to respect mentor_personal exemption & mentor attribution.
create or replace function public.submit_proposal(
  p_actor uuid,
  p_input jsonb,
  p_repository jsonb
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  project_id uuid := coalesce(nullif(p_input->>'id', '')::uuid, gen_random_uuid());
  actor_github bigint;
  old_project public.projects;
begin
  if not (select registration_open from public.camp_settings where id) then
    raise exception 'Project registration is currently closed.';
  end if;
  select github_id into actor_github from public.profiles where id = p_actor;
  if actor_github is null or actor_github <> (p_repository->'owner'->>'id')::bigint
    or p_repository->'owner'->>'type' <> 'User' or (p_repository->>'private')::boolean then
    raise exception 'Register a public repository owned by your personal GitHub account.';
  end if;
  select * into old_project from public.projects where id = project_id for update;
  if found and (old_project.owner_id <> p_actor or old_project.status not in ('changes_requested', 'rejected')) then
    raise exception 'This proposal cannot be resubmitted.';
  end if;
  if not found and nullif(p_input->>'id', '') is not null then
    raise exception 'Proposal not found.';
  end if;
  insert into public.projects(
    id, owner_id, github_repo_id, github_owner_id, repo_owner, repo_name, repo_url,
    title, description, domain_id, tech_stack, help_needed, deployment_url, thumbnail_url,
    stars_count, has_issues, source_type
  )
  values(
    project_id, p_actor, (p_repository->>'id')::bigint, actor_github,
    p_repository->'owner'->>'login', p_repository->>'name', p_repository->>'html_url',
    btrim(p_input->>'title'), btrim(p_input->>'description'), p_input->>'domain_id',
    array(select jsonb_array_elements_text(p_input->'tech_stack')),
    btrim(p_input->>'help_needed'), coalesce(p_input->>'deployment_url', ''),
    coalesce(p_input->>'thumbnail_url', ''),
    (p_repository->>'stargazers_count')::integer, (p_repository->>'has_issues')::boolean,
    'org_slot'
  )
  on conflict(id) do update set
    github_repo_id = excluded.github_repo_id,
    github_owner_id = excluded.github_owner_id,
    repo_owner = excluded.repo_owner,
    repo_name = excluded.repo_name,
    repo_url = excluded.repo_url,
    title = excluded.title,
    description = excluded.description,
    domain_id = excluded.domain_id,
    tech_stack = excluded.tech_stack,
    help_needed = excluded.help_needed,
    deployment_url = excluded.deployment_url,
    thumbnail_url = excluded.thumbnail_url,
    stars_count = excluded.stars_count,
    has_issues = excluded.has_issues,
    open_issues_count = null,
    metadata_synced_at = null,
    metadata_sync_error = null,
    status = 'pending',
    updated_at = now();
  insert into public.audit_logs(actor_id, action, entity_id) values(p_actor, 'project.submitted', project_id::text);
  return project_id;
end;
$$;

create or replace function public.review_proposal(
  p_actor uuid,
  p_project uuid,
  p_decision public.project_status,
  p_feedback text
) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  proposal public.projects;
  capacity_limit integer;
  occupied integer;
begin
  select * into proposal from public.projects where id = p_project for update;
  if not found then raise exception 'Proposal not found.'; end if;
  if not exists(select 1 from public.user_roles where user_id = p_actor and role = 'admin')
    and not exists(select 1 from public.domain_mentors where user_id = p_actor and domain_id = proposal.domain_id) then
    raise exception 'You are not assigned to review this domain.';
  end if;
  if proposal.owner_id = p_actor then raise exception 'Another mentor or administrator must review your own proposal.'; end if;
  if proposal.status <> 'pending' then raise exception 'This proposal is no longer awaiting review.'; end if;
  if p_decision not in ('approved', 'rejected', 'changes_requested') then raise exception 'Choose a valid review decision.'; end if;
  if p_decision <> 'approved' and char_length(btrim(coalesce(p_feedback, ''))) = 0 then
    raise exception 'Add feedback so the owner knows what to do next.';
  end if;
  if p_decision = 'approved' and proposal.source_type <> 'mentor_personal' then
    select capacity into capacity_limit from public.domains where id = proposal.domain_id for update;
    select count(*) into occupied from public.projects
    where domain_id = proposal.domain_id and status = 'approved' and source_type <> 'mentor_personal';
    if occupied >= capacity_limit then raise exception 'This domain is full. No slot was reserved.'; end if;
  end if;
  update public.projects set
    status = p_decision,
    approved_at = case when p_decision = 'approved' then now() else null end,
    mentor_id = case when p_decision = 'approved' then coalesce(mentor_id, p_actor) else mentor_id end,
    updated_at = now()
  where id = p_project;
  insert into public.project_reviews(project_id, reviewer_id, decision, feedback)
  values(p_project, p_actor, p_decision, btrim(coalesce(p_feedback, '')));
  insert into public.audit_logs(actor_id, action, entity_id, details)
  values(p_actor, 'project.reviewed', p_project::text, jsonb_build_object('decision', p_decision));
end;
$$;

create or replace function public.set_domain_capacity(
  p_actor uuid,
  p_domain text,
  p_capacity integer
) returns void
language plpgsql security invoker set search_path = '' as $$
declare occupied integer;
begin
  if not exists(select 1 from public.user_roles where user_id = p_actor and role = 'admin') then
    raise exception 'Administrator access required.';
  end if;
  perform 1 from public.domains where id = p_domain for update;
  if not found then raise exception 'Domain not found.'; end if;
  select count(*) into occupied from public.projects
  where domain_id = p_domain and status = 'approved' and source_type <> 'mentor_personal';
  if p_capacity < occupied or p_capacity < 0 or p_capacity > 1000 then
    raise exception 'Capacity cannot be below approved project count or above 1,000.';
  end if;
  update public.domains set capacity = p_capacity where id = p_domain;
  insert into public.audit_logs(actor_id, action, entity_id, details)
  values(p_actor, 'domain.capacity_changed', p_domain, jsonb_build_object('capacity', p_capacity));
end;
$$;

-- New service-role RPCs for slot provisioning, atomic first-PR slot booking, and mentor personal repos.
create or replace function public.provision_domain_slot(
  p_actor uuid,
  p_domain text,
  p_slot_number integer,
  p_repo_owner text,
  p_repo_name text,
  p_repo_url text,
  p_github_repo_id bigint
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  slot_uuid uuid;
begin
  if not exists(select 1 from public.user_roles where user_id = p_actor and role = 'admin') then
    raise exception 'Administrator access required.';
  end if;
  if not exists(select 1 from public.domains where id = p_domain) then
    raise exception 'Domain not found.';
  end if;
  insert into public.domain_slots(domain_id, slot_number, repo_owner, repo_name, repo_url, github_repo_id)
  values(p_domain, p_slot_number, p_repo_owner, p_repo_name, p_repo_url, p_github_repo_id)
  on conflict(domain_id, slot_number) do update set
    repo_owner = excluded.repo_owner,
    repo_name = excluded.repo_name,
    repo_url = excluded.repo_url,
    github_repo_id = coalesce(excluded.github_repo_id, public.domain_slots.github_repo_id)
  returning id into slot_uuid;
  insert into public.audit_logs(actor_id, action, entity_id, details)
  values(p_actor, 'slot.provisioned', slot_uuid::text, jsonb_build_object('domain', p_domain, 'slot_number', p_slot_number, 'repo', p_repo_name));
  return slot_uuid;
end;
$$;

create or replace function public.book_domain_slot(
  p_slot_id uuid,
  p_pr_number integer,
  p_author_github_id bigint,
  p_author_login text,
  p_title text,
  p_description text,
  p_tech_stack text[],
  p_help_needed text,
  p_thumbnail_url text,
  p_merged_at timestamptz,
  p_mentor_id uuid default null,
  p_actor uuid default null
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  slot_row public.domain_slots;
  winner_user uuid;
  chosen_mentor uuid := p_mentor_id;
  new_project_id uuid;
  capacity_limit integer;
  occupied integer;
begin
  select * into slot_row from public.domain_slots where id = p_slot_id for update;
  if not found then raise exception 'Slot not found.'; end if;
  if slot_row.status = 'booked' then
    raise exception 'This slot is already booked.';
  end if;
  if slot_row.github_repo_id is null then
    raise exception 'Slot repository is missing a GitHub repository ID.';
  end if;
  if p_actor is not null then
    if not exists(select 1 from public.user_roles where user_id = p_actor and role = 'admin')
      and not exists(select 1 from public.domain_mentors where user_id = p_actor and domain_id = slot_row.domain_id) then
      raise exception 'You are not assigned to review this domain.';
    end if;
    chosen_mentor := coalesce(chosen_mentor, p_actor);
  end if;
  if chosen_mentor is null then
    select m.user_id into chosen_mentor
    from public.domain_mentors m
    where m.domain_id = slot_row.domain_id
    order by m.user_id
    limit 1;
  end if;

  select capacity into capacity_limit from public.domains where id = slot_row.domain_id for update;
  select count(*) into occupied from public.projects
  where domain_id = slot_row.domain_id and status = 'approved' and source_type <> 'mentor_personal';
  if occupied >= capacity_limit then
    raise exception 'This domain is full. No slot was reserved.';
  end if;

  select id into winner_user from public.profiles where github_id = p_author_github_id;

  insert into public.projects(
    owner_id, github_repo_id, github_owner_id, repo_owner, repo_name, repo_url,
    title, description, domain_id, tech_stack, help_needed, deployment_url, thumbnail_url,
    status, approved_at, source_type, slot_id, mentor_id
  )
  values(
    winner_user,
    slot_row.github_repo_id,
    p_author_github_id,
    slot_row.repo_owner,
    slot_row.repo_name,
    slot_row.repo_url,
    left(btrim(coalesce(nullif(p_title, ''), slot_row.repo_name)), 100),
    case
      when char_length(btrim(coalesce(p_description, ''))) >= 40 then left(btrim(p_description), 3000)
      else 'Maintained open-source camp project booked via slot allocation PR #' || p_pr_number || '.'
    end,
    slot_row.domain_id,
    coalesce(p_tech_stack, '{}'),
    coalesce(nullif(btrim(p_help_needed), ''), 'Explore open issues and open a pull request on GitHub.'),
    '',
    coalesce(p_thumbnail_url, ''),
    'approved',
    coalesce(p_merged_at, now()),
    'org_slot',
    slot_row.id,
    chosen_mentor
  )
  returning id into new_project_id;

  update public.domain_slots set
    status = 'booked',
    booked_project_id = new_project_id,
    booked_by_user_id = winner_user,
    booked_by_github_id = p_author_github_id,
    booked_by_login = p_author_login,
    booked_pr_number = p_pr_number,
    booked_at = coalesce(p_merged_at, now())
  where id = slot_row.id;

  insert into public.audit_logs(actor_id, action, entity_id, details)
  values(
    coalesce(p_actor, chosen_mentor),
    'slot.booked',
    slot_row.id::text,
    jsonb_build_object(
      'project_id', new_project_id,
      'pr_number', p_pr_number,
      'author_login', p_author_login,
      'author_github_id', p_author_github_id
    )
  );
  return new_project_id;
end;
$$;

create or replace function public.mark_slot_maintainer_granted(
  p_slot_id uuid,
  p_granted_at timestamptz default now()
) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  update public.domain_slots
  set maintainer_granted_at = p_granted_at
  where id = p_slot_id and status = 'booked';
end;
$$;

create or replace function public.add_mentor_project(
  p_actor uuid,
  p_input jsonb,
  p_repository jsonb
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  actor_github bigint;
  target_domain text := p_input->>'domain_id';
  new_project_id uuid;
begin
  if not exists(select 1 from public.user_roles where user_id = p_actor and role = 'admin')
    and not exists(select 1 from public.domain_mentors where user_id = p_actor and domain_id = target_domain) then
    raise exception 'Only assigned mentors for this domain or administrators can add mentor repositories.';
  end if;
  select github_id into actor_github from public.profiles where id = p_actor;
  if actor_github is null or actor_github <> (p_repository->'owner'->>'id')::bigint
    or p_repository->'owner'->>'type' <> 'User' or (p_repository->>'private')::boolean then
    raise exception 'Use an active public repository owned by your personal GitHub account.';
  end if;

  insert into public.projects(
    owner_id, github_repo_id, github_owner_id, repo_owner, repo_name, repo_url,
    title, description, domain_id, tech_stack, help_needed, deployment_url, thumbnail_url,
    stars_count, has_issues, status, approved_at, source_type, mentor_id
  )
  values(
    p_actor,
    (p_repository->>'id')::bigint,
    actor_github,
    p_repository->'owner'->>'login',
    p_repository->>'name',
    p_repository->>'html_url',
    btrim(p_input->>'title'),
    btrim(p_input->>'description'),
    target_domain,
    array(select jsonb_array_elements_text(p_input->'tech_stack')),
    btrim(p_input->>'help_needed'),
    coalesce(p_input->>'deployment_url', ''),
    coalesce(p_input->>'thumbnail_url', ''),
    (p_repository->>'stargazers_count')::integer,
    (p_repository->>'has_issues')::boolean,
    'approved',
    now(),
    'mentor_personal',
    p_actor
  )
  returning id into new_project_id;

  insert into public.audit_logs(actor_id, action, entity_id, details)
  values(p_actor, 'mentor_project.added', new_project_id::text, jsonb_build_object('domain', target_domain));
  return new_project_id;
end;
$$;

-- Restrict direct execution of new service-only RPCs.
revoke all on function
  public.provision_domain_slot(uuid, text, integer, text, text, text, bigint),
  public.book_domain_slot(uuid, integer, bigint, text, text, text, text[], text, text, timestamptz, uuid, uuid),
  public.mark_slot_maintainer_granted(uuid, timestamptz),
  public.add_mentor_project(uuid, jsonb, jsonb)
from public, anon, authenticated;

grant execute on function
  public.provision_domain_slot(uuid, text, integer, text, text, text, bigint),
  public.book_domain_slot(uuid, integer, bigint, text, text, text, text[], text, text, timestamptz, uuid, uuid),
  public.mark_slot_maintainer_granted(uuid, timestamptz),
  public.add_mentor_project(uuid, jsonb, jsonb)
to service_role;

-- Allow service_role to look up / maintain slots and projects cleanly; keep browser reads intact.
create or replace function public.complete_repository_sync(
  p_project uuid,
  p_started timestamptz,
  p_starts timestamptz,
  p_ends timestamptz,
  p_repository jsonb
) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare current_settings public.camp_settings;
begin
  select * into current_settings from public.camp_settings where id for share;
  if current_settings.starts_at is distinct from p_starts or current_settings.ends_at is distinct from p_ends then
    return false;
  end if;
  update public.projects set
    repo_owner = p_repository->'owner'->>'login',
    repo_name = p_repository->>'name',
    repo_url = p_repository->>'html_url',
    last_synced_at = p_started,
    last_sync_error = null
  where id = p_project
    and status = 'approved'
    and github_repo_id = (p_repository->>'id')::bigint
    and (
      slot_id is not null
      or github_owner_id = (p_repository->'owner'->>'id')::bigint
    );
  if not found then raise exception 'Project identity changed during synchronization.'; end if;
  return true;
end;
$$;

create or replace function public.save_repository_metadata(
  p_project uuid,
  p_repository jsonb,
  p_open_issues integer,
  p_synced timestamptz
) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if p_synced is null or (p_repository->>'stargazers_count') is null
    or ((p_repository->>'has_issues')::boolean and p_open_issues is null) then
    raise exception 'Repository metadata snapshot is incomplete.';
  end if;
  update public.projects set
    stars_count = (p_repository->>'stargazers_count')::integer,
    has_issues = (p_repository->>'has_issues')::boolean,
    open_issues_count = case when (p_repository->>'has_issues')::boolean then p_open_issues else null end,
    metadata_synced_at = p_synced,
    metadata_sync_error = null
  where id = p_project
    and status = 'approved'
    and github_repo_id = (p_repository->>'id')::bigint
    and not (p_repository->>'private')::boolean
    and (
      slot_id is not null
      or github_owner_id = (p_repository->'owner'->>'id')::bigint
    );
  if not found then raise exception 'Repository identity or visibility changed.'; end if;
end;
$$;
