-- Program announcements shared by administrators and displayed on the Spawn Point (Home).

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 3 and 140),
  body text not null check (char_length(btrim(body)) between 10 and 2000),
  category text not null default 'update' check (category in ('update', 'important', 'round', 'deadline')),
  link_url text not null default '' check (link_url = '' or link_url ~ '^https://'),
  link_label text not null default '' check (char_length(link_label) <= 60),
  pinned boolean not null default false,
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index announcements_active_order
  on public.announcements(is_active, pinned desc, created_at desc);

alter table public.announcements enable row level security;

create policy public_active_announcements on public.announcements
  for select to anon, authenticated
  using (is_active or (select private.is_admin()));

revoke all on public.announcements from anon, authenticated;
grant select on public.announcements to anon, authenticated;
grant all on public.announcements to service_role;

create or replace function public.upsert_announcement(
  p_actor uuid,
  p_id uuid default null,
  p_title text default '',
  p_body text default '',
  p_category text default 'update',
  p_link_url text default '',
  p_link_label text default '',
  p_pinned boolean default false,
  p_is_active boolean default true
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  target_id uuid := coalesce(p_id, gen_random_uuid());
  clean_title text := btrim(coalesce(p_title, ''));
  clean_body text := btrim(coalesce(p_body, ''));
  clean_category text := coalesce(nullif(btrim(p_category), ''), 'update');
  clean_link_url text := btrim(coalesce(p_link_url, ''));
  clean_link_label text := btrim(coalesce(p_link_label, ''));
  was_existing boolean := false;
  saved public.announcements;
  author_handle text;
begin
  if not exists (
    select 1 from public.user_roles where user_id = p_actor and role = 'admin'
  ) then
    raise exception 'Administrator access required.' using errcode = '42501';
  end if;

  if char_length(clean_title) < 3 or char_length(clean_title) > 140 then
    raise exception 'Announcement title must contain 3–140 characters.';
  end if;
  if char_length(clean_body) < 10 or char_length(clean_body) > 2000 then
    raise exception 'Announcement message must contain 10–2000 characters.';
  end if;
  if clean_category not in ('update', 'important', 'round', 'deadline') then
    raise exception 'Choose a valid announcement category.';
  end if;
  if clean_link_url <> '' and clean_link_url !~ '^https://' then
    raise exception 'Announcement URL must use HTTPS.';
  end if;
  if char_length(clean_link_label) > 60 then
    raise exception 'Link label must be 60 characters or less.';
  end if;

  if p_id is not null then
    select exists(select 1 from public.announcements where id = p_id) into was_existing;
    if not was_existing then
      raise exception 'Announcement not found.';
    end if;
  end if;

  insert into public.announcements (
    id, title, body, category, link_url, link_label, pinned, is_active, created_by
  )
  values (
    target_id,
    clean_title,
    clean_body,
    clean_category,
    clean_link_url,
    clean_link_label,
    coalesce(p_pinned, false),
    coalesce(p_is_active, true),
    p_actor
  )
  on conflict (id) do update set
    title = excluded.title,
    body = excluded.body,
    category = excluded.category,
    link_url = excluded.link_url,
    link_label = excluded.link_label,
    pinned = excluded.pinned,
    is_active = excluded.is_active,
    updated_at = now()
  returning * into saved;

  insert into public.audit_logs (actor_id, action, entity_id, details)
  values (
    p_actor,
    case when was_existing then 'announcement.updated' else 'announcement.created' end,
    saved.id::text,
    jsonb_build_object(
      'title', saved.title,
      'category', saved.category,
      'pinned', saved.pinned,
      'is_active', saved.is_active
    )
  );

  select username into author_handle from public.profiles where id = saved.created_by;
  return to_jsonb(saved) || jsonb_build_object('author_username', coalesce(author_handle, ''));
end;
$$;

create or replace function public.delete_announcement(
  p_actor uuid,
  p_id uuid
) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare
  removed public.announcements;
begin
  if not exists (
    select 1 from public.user_roles where user_id = p_actor and role = 'admin'
  ) then
    raise exception 'Administrator access required.' using errcode = '42501';
  end if;

  delete from public.announcements where id = p_id returning * into removed;
  if not found then
    raise exception 'Announcement not found.';
  end if;

  insert into public.audit_logs (actor_id, action, entity_id, details)
  values (
    p_actor,
    'announcement.deleted',
    p_id::text,
    jsonb_build_object('title', removed.title)
  );

  return true;
end;
$$;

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
    'announcements', coalesce((
      select jsonb_agg(
        to_jsonb(a) || jsonb_build_object(
          'author_username', coalesce((select u.username from public.profiles u where u.id = a.created_by), '')
        )
        order by a.pinned desc, a.created_at desc, a.id
      )
      from public.announcements a
      where a.is_active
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
    'announcements', coalesce((
      select jsonb_agg(
        to_jsonb(a) || jsonb_build_object(
          'author_username', coalesce((select u.username from public.profiles u where u.id = a.created_by), '')
        )
        order by a.pinned desc, a.created_at desc, a.id
      )
      from public.announcements a
    ), '[]'::jsonb),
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

revoke all on function public.upsert_announcement(uuid, uuid, text, text, text, text, text, boolean, boolean), public.delete_announcement(uuid, uuid) from public, anon, authenticated;
grant execute on function public.upsert_announcement(uuid, uuid, text, text, text, text, text, boolean, boolean), public.delete_announcement(uuid, uuid) to service_role;
grant execute on function public.get_home_summary() to anon, authenticated, service_role;
grant execute on function public.get_admin_overview(text, integer, integer) to authenticated, service_role;
