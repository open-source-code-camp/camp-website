-- Enforce at most one booked slot and one active org-slot project per GitHub user per domain.

drop index if exists public.one_active_project_per_owner;
create unique index one_active_project_per_owner
  on public.projects(domain_id, owner_id)
  where status <> 'rejected' and source_type <> 'mentor_personal' and owner_id is not null;

create unique index if not exists one_booked_slot_per_github_user_per_domain
  on public.domain_slots(domain_id, booked_by_github_id)
  where status = 'booked' and booked_by_github_id is not null;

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
  existing_domain_slot public.domain_slots;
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

  -- Serialize concurrent bookings by the same contributor inside the same domain.
  perform pg_advisory_xact_lock(
    hashtext('domain_slot_author:' || slot_row.domain_id || ':' || p_author_github_id::text)
  );
  select * into existing_domain_slot
  from public.domain_slots
  where domain_id = slot_row.domain_id
    and status = 'booked'
    and (
      booked_by_github_id = p_author_github_id
      or (booked_by_github_id is null and lower(booked_by_login) = lower(p_author_login))
    )
  limit 1;
  if found then
    raise exception '@% has already booked % (PR #%) in the % domain. One slot per contributor per domain.',
      p_author_login, existing_domain_slot.repo_name, existing_domain_slot.booked_pr_number, slot_row.domain_id;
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
