-- Combine Web & Game Development into 'web-dev' and replace 'game-dev' with 'cp-dsa' (CP & DSA).

do $$
declare
  c record;
  next_slot integer;
  s record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.domains'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%game-dev%'
  loop
    execute format('alter table public.domains drop constraint %I', c.conname);
  end loop;

  update public.domains
  set
    name = 'Web & Game Development',
    description = 'Craft the web and interactive worlds—from components and full-stack apps to browser and indie games.'
  where id = 'web-dev';

  insert into public.domains (id, name, biome, description)
  values (
    'cp-dsa',
    'CP & DSA',
    'Algorithm Bastion',
    'Sharpen problem-solving with clean data structures, algorithm visualizers, benchmarks, and competitive programming tools.'
  )
  on conflict (id) do update set
    name = excluded.name,
    biome = excluded.biome,
    description = excluded.description;

  insert into public.domain_mentors (
    user_id,
    domain_id,
    github_team_slug,
    github_access_state,
    github_access_repos,
    github_access_error,
    github_synced_at
  )
  select
    user_id,
    'web-dev',
    case
      when github_team_slug in ('', 'web-dev-mentors', 'game-dev-mentors') then 'web-game-dev-mentors'
      else github_team_slug
    end,
    github_access_state,
    github_access_repos,
    github_access_error,
    github_synced_at
  from public.domain_mentors
  where domain_id = 'game-dev'
  on conflict (user_id, domain_id) do nothing;

  delete from public.domain_mentors where domain_id = 'game-dev';

  update public.domain_mentors
  set github_team_slug = 'web-game-dev-mentors'
  where domain_id = 'web-dev'
    and github_team_slug in ('', 'web-dev-mentors', 'game-dev-mentors');

  update public.projects
  set domain_id = 'web-dev'
  where domain_id = 'game-dev';

  delete from public.domain_slots
  where domain_id = 'game-dev' and status = 'open';

  select coalesce(max(slot_number), 0) into next_slot
  from public.domain_slots
  where domain_id = 'web-dev';

  for s in
    select id from public.domain_slots
    where domain_id = 'game-dev'
    order by slot_number
  loop
    next_slot := next_slot + 1;
    update public.domain_slots
    set domain_id = 'web-dev', slot_number = next_slot
    where id = s.id;
  end loop;

  delete from public.domains where id = 'game-dev';

  alter table public.domains
    add constraint domains_id_check check (id in ('web-dev', 'cp-dsa', 'ai-ml'));
end $$;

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
        order by case d.id when 'web-dev' then 1 when 'cp-dsa' then 2 else 3 end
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
