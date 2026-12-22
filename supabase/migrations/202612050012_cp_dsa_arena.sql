-- Codeforces-style CP & DSA problem arena with screenshot proofs and 3-criteria mentor scoring
-- (Time Complexity 0-10, Space Complexity 0-10, Overall Structure 0-10 = 30 pts/problem).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'cp-dsa-screenshots',
  'cp-dsa-screenshots',
  true,
  3145728,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create table public.cp_problems (
  id uuid primary key default gen_random_uuid(),
  week_number integer not null check (week_number between 1 and 10),
  problem_code text not null check (char_length(btrim(problem_code)) between 1 and 24),
  title text not null check (char_length(btrim(title)) between 3 and 140),
  difficulty text not null default 'medium' check (difficulty in ('easy', 'medium', 'hard')),
  statement text not null check (char_length(btrim(statement)) between 10 and 12000),
  input_format text not null default '' check (char_length(input_format) <= 3000),
  output_format text not null default '' check (char_length(output_format) <= 3000),
  constraints_text text not null default '' check (char_length(constraints_text) <= 2000),
  sample_input text not null default '' check (char_length(sample_input) <= 4000),
  sample_output text not null default '' check (char_length(sample_output) <= 4000),
  additional_requirements text not null default '' check (char_length(additional_requirements) <= 3000),
  deadline_at timestamptz,
  is_published boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (week_number, problem_code)
);

create index cp_problems_week_pub_idx
  on public.cp_problems (is_published, week_number, problem_code);

create table public.cp_submissions (
  id uuid primary key default gen_random_uuid(),
  problem_id uuid not null references public.cp_problems(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  language text not null check (
    language in ('cpp', 'c', 'python', 'java', 'javascript', 'typescript', 'go', 'rust')
  ),
  source_code text not null check (char_length(btrim(source_code)) between 5 and 30000),
  program_output text not null default '' check (char_length(program_output) <= 10000),
  claimed_time_complexity text not null default '' check (char_length(claimed_time_complexity) <= 120),
  claimed_space_complexity text not null default '' check (char_length(claimed_space_complexity) <= 120),
  approach_notes text not null default '' check (char_length(approach_notes) <= 4000),
  screenshot_urls text[] not null default '{}' check (cardinality(screenshot_urls) <= 5),
  time_complexity_score integer check (time_complexity_score between 0 and 10),
  space_complexity_score integer check (space_complexity_score between 0 and 10),
  structure_score integer check (structure_score between 0 and 10),
  total_score integer generated always as (
    coalesce(time_complexity_score, 0) +
    coalesce(space_complexity_score, 0) +
    coalesce(structure_score, 0)
  ) stored,
  mentor_feedback text not null default '' check (char_length(mentor_feedback) <= 2000),
  status text not null default 'submitted' check (status in ('submitted', 'evaluated', 'needs_revision')),
  evaluated_by uuid references public.profiles(id) on delete set null,
  evaluated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (problem_id, user_id)
);

create index cp_submissions_problem_status_idx
  on public.cp_submissions (problem_id, status, updated_at desc);

create index cp_submissions_user_idx
  on public.cp_submissions (user_id, updated_at desc);

create or replace function private.is_cp_mentor_or_admin(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user is not null and (
    exists (select 1 from public.user_roles where user_id = p_user and role = 'admin')
    or exists (select 1 from public.domain_mentors where user_id = p_user and domain_id = 'cp-dsa')
  );
$$;

revoke all on function private.is_cp_mentor_or_admin(uuid) from public;
grant execute on function private.is_cp_mentor_or_admin(uuid) to anon, authenticated, service_role;

alter table public.cp_problems enable row level security;
alter table public.cp_submissions enable row level security;

create policy cp_problems_read on public.cp_problems
  for select to anon, authenticated
  using (is_published or private.is_cp_mentor_or_admin((select auth.uid())));

create policy cp_submissions_read on public.cp_submissions
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or private.is_cp_mentor_or_admin((select auth.uid()))
  );

revoke all on public.cp_problems, public.cp_submissions from anon, authenticated;
grant select on public.cp_problems to anon, authenticated;
grant select on public.cp_submissions to authenticated;
grant all on public.cp_problems, public.cp_submissions to service_role;

create or replace function private.cp_standings(p_week integer default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with totals as (
    select
      u.id as profile_id,
      u.github_id,
      u.username,
      coalesce(nullif(u.display_name, ''), u.username) as display_name,
      u.avatar_url,
      count(s.id)::integer as solved_count,
      coalesce(sum(s.time_complexity_score), 0)::integer as time_score,
      coalesce(sum(s.space_complexity_score), 0)::integer as space_score,
      coalesce(sum(s.structure_score), 0)::integer as structure_score,
      coalesce(sum(s.total_score), 0)::integer as total_score,
      round(avg(s.total_score), 1) as avg_score,
      jsonb_object_agg(s.problem_id::text, s.total_score) as problem_scores
    from public.cp_submissions s
    join public.cp_problems p on p.id = s.problem_id
    join public.profiles u on u.id = s.user_id
    where s.status = 'evaluated'
      and p.is_published
      and (p_week is null or p.week_number = p_week)
      and not private.is_mentor_user(u.id)
    group by u.id
  ),
  ranked as (
    select
      t.*,
      rank() over (
        order by t.total_score desc, coalesce(t.avg_score, 0) desc, t.solved_count desc
      )::integer as rank
    from totals t
  )
  select coalesce(
    jsonb_agg(
      to_jsonb(r)
      order by r.rank, lower(r.username), r.github_id
    ),
    '[]'::jsonb
  )
  from ranked r;
$$;

revoke all on function private.cp_standings(integer) from public;
grant execute on function private.cp_standings(integer) to anon, authenticated, service_role;

create or replace function public.get_cp_arena(p_week integer default null)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with visible_problems as (
    select
      p.*,
      coalesce((
        select u.username from public.profiles u where u.id = p.created_by
      ), '') as author_username,
      (select count(*)::integer from public.cp_submissions s where s.problem_id = p.id) as submission_count,
      (select count(*)::integer from public.cp_submissions s where s.problem_id = p.id and s.status = 'evaluated') as evaluated_count
    from public.cp_problems p
    where (p.is_published or private.is_cp_mentor_or_admin((select auth.uid())))
      and (p_week is null or p.week_number = p_week)
  )
  select jsonb_build_object(
    'problems', coalesce((
      select jsonb_agg(
        to_jsonb(vp)
        order by vp.week_number asc, vp.problem_code asc, vp.created_at asc
      )
      from visible_problems vp
    ), '[]'::jsonb),
    'my_submissions', case
      when (select auth.uid()) is null then '[]'::jsonb
      else coalesce((
        select jsonb_agg(
          to_jsonb(s)
          order by s.updated_at desc, s.id
        )
        from public.cp_submissions s
        where s.user_id = (select auth.uid())
      ), '[]'::jsonb)
    end,
    'standings', private.cp_standings(p_week),
    'is_cp_mentor', private.is_cp_mentor_or_admin((select auth.uid()))
  );
$$;

create or replace function public.get_cp_mentor_queue()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
begin
  if not private.is_cp_mentor_or_admin(actor) then
    raise exception 'CP & DSA mentor or administrator access required.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'problems', coalesce((
      select jsonb_agg(
        to_jsonb(p) || jsonb_build_object(
          'author_username', coalesce((select u.username from public.profiles u where u.id = p.created_by), ''),
          'submission_count', (select count(*)::integer from public.cp_submissions s where s.problem_id = p.id),
          'evaluated_count', (select count(*)::integer from public.cp_submissions s where s.problem_id = p.id and s.status = 'evaluated')
        )
        order by p.week_number asc, p.problem_code asc, p.created_at asc
      )
      from public.cp_problems p
    ), '[]'::jsonb),
    'submissions', coalesce((
      select jsonb_agg(
        to_jsonb(s) || jsonb_build_object(
          'username', u.username,
          'display_name', coalesce(nullif(u.display_name, ''), u.username),
          'avatar_url', u.avatar_url,
          'week_number', p.week_number,
          'problem_code', p.problem_code,
          'problem_title', p.title,
          'evaluated_by_username', coalesce((select eu.username from public.profiles eu where eu.id = s.evaluated_by), '')
        )
        order by
          case s.status when 'submitted' then 0 when 'needs_revision' then 1 else 2 end,
          s.updated_at desc,
          s.id
      )
      from public.cp_submissions s
      join public.cp_problems p on p.id = s.problem_id
      join public.profiles u on u.id = s.user_id
    ), '[]'::jsonb),
    'standings', private.cp_standings(null)
  );
end;
$$;

create or replace function public.upsert_cp_problem(
  p_actor uuid,
  p_id uuid default null,
  p_week_number integer default 1,
  p_problem_code text default '',
  p_title text default '',
  p_difficulty text default 'medium',
  p_statement text default '',
  p_input_format text default '',
  p_output_format text default '',
  p_constraints_text text default '',
  p_sample_input text default '',
  p_sample_output text default '',
  p_additional_requirements text default '',
  p_deadline_at timestamptz default null,
  p_is_published boolean default true
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_id uuid := coalesce(p_id, gen_random_uuid());
  clean_code text := upper(btrim(coalesce(p_problem_code, '')));
  clean_title text := btrim(coalesce(p_title, ''));
  clean_diff text := lower(btrim(coalesce(nullif(p_difficulty, ''), 'medium')));
  clean_stmt text := btrim(coalesce(p_statement, ''));
  was_existing boolean := false;
  saved public.cp_problems;
begin
  if not private.is_cp_mentor_or_admin(p_actor) then
    raise exception 'CP & DSA mentor or administrator access required.' using errcode = '42501';
  end if;
  if p_week_number is null or p_week_number < 1 or p_week_number > 10 then
    raise exception 'Week number must be between 1 and 10.';
  end if;
  if char_length(clean_code) < 1 or char_length(clean_code) > 24 then
    raise exception 'Problem code must contain 1–24 characters.';
  end if;
  if char_length(clean_title) < 3 or char_length(clean_title) > 140 then
    raise exception 'Problem title must contain 3–140 characters.';
  end if;
  if clean_diff not in ('easy', 'medium', 'hard') then
    raise exception 'Choose difficulty easy, medium, or hard.';
  end if;
  if char_length(clean_stmt) < 10 or char_length(clean_stmt) > 12000 then
    raise exception 'Problem statement must contain 10–12000 characters.';
  end if;

  if p_id is not null then
    select exists(select 1 from public.cp_problems where id = p_id) into was_existing;
    if not was_existing then
      raise exception 'Problem not found.';
    end if;
  end if;

  insert into public.cp_problems (
    id, week_number, problem_code, title, difficulty, statement,
    input_format, output_format, constraints_text, sample_input, sample_output,
    additional_requirements, deadline_at, is_published, created_by
  )
  values (
    target_id, p_week_number, clean_code, clean_title, clean_diff, clean_stmt,
    left(coalesce(p_input_format, ''), 3000),
    left(coalesce(p_output_format, ''), 3000),
    left(coalesce(p_constraints_text, ''), 2000),
    left(coalesce(p_sample_input, ''), 4000),
    left(coalesce(p_sample_output, ''), 4000),
    left(btrim(coalesce(p_additional_requirements, '')), 3000),
    p_deadline_at,
    coalesce(p_is_published, true),
    p_actor
  )
  on conflict (id) do update set
    week_number = excluded.week_number,
    problem_code = excluded.problem_code,
    title = excluded.title,
    difficulty = excluded.difficulty,
    statement = excluded.statement,
    input_format = excluded.input_format,
    output_format = excluded.output_format,
    constraints_text = excluded.constraints_text,
    sample_input = excluded.sample_input,
    sample_output = excluded.sample_output,
    additional_requirements = excluded.additional_requirements,
    deadline_at = excluded.deadline_at,
    is_published = excluded.is_published,
    updated_at = now()
  returning * into saved;

  insert into public.audit_logs (actor_id, action, entity_id, details)
  values (
    p_actor,
    case when was_existing then 'cp_problem.updated' else 'cp_problem.created' end,
    saved.id::text,
    jsonb_build_object(
      'week_number', saved.week_number,
      'problem_code', saved.problem_code,
      'title', saved.title
    )
  );

  return to_jsonb(saved);
end;
$$;

create or replace function public.delete_cp_problem(
  p_actor uuid,
  p_id uuid
) returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  removed public.cp_problems;
begin
  if not private.is_cp_mentor_or_admin(p_actor) then
    raise exception 'CP & DSA mentor or administrator access required.' using errcode = '42501';
  end if;

  delete from public.cp_problems where id = p_id returning * into removed;
  if not found then
    raise exception 'Problem not found.';
  end if;

  insert into public.audit_logs (actor_id, action, entity_id, details)
  values (
    p_actor,
    'cp_problem.deleted',
    p_id::text,
    jsonb_build_object('problem_code', removed.problem_code, 'title', removed.title)
  );

  return true;
end;
$$;

create or replace function public.submit_cp_solution(
  p_actor uuid,
  p_problem_id uuid,
  p_language text,
  p_source_code text,
  p_program_output text default '',
  p_claimed_time_complexity text default '',
  p_claimed_space_complexity text default '',
  p_approach_notes text default '',
  p_screenshot_urls text[] default '{}'
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  prob public.cp_problems;
  existing public.cp_submissions;
  clean_lang text := lower(btrim(coalesce(p_language, '')));
  clean_code text := coalesce(p_source_code, '');
  clean_shots text[] := coalesce(p_screenshot_urls, '{}');
  saved public.cp_submissions;
begin
  if p_actor is null then
    raise exception 'Sign in to submit your solution.' using errcode = '42501';
  end if;

  select * into prob from public.cp_problems where id = p_problem_id and is_published;
  if not found then
    raise exception 'This coding problem is not available for submission.';
  end if;

  if clean_lang not in ('cpp', 'c', 'python', 'java', 'javascript', 'typescript', 'go', 'rust') then
    raise exception 'Choose a supported programming language.';
  end if;
  if char_length(btrim(clean_code)) < 5 or char_length(clean_code) > 30000 then
    raise exception 'Source code must contain 5–30000 characters.';
  end if;
  if cardinality(clean_shots) > 5 then
    raise exception 'Attach at most 5 screenshots per submission.';
  end if;

  select * into existing from public.cp_submissions
  where problem_id = p_problem_id and user_id = p_actor
  for update;
  if found and existing.status = 'evaluated' then
    raise exception 'This submission has already been evaluated by a mentor.';
  end if;

  insert into public.cp_submissions (
    problem_id, user_id, language, source_code, program_output,
    claimed_time_complexity, claimed_space_complexity, approach_notes,
    screenshot_urls, status
  )
  values (
    p_problem_id,
    p_actor,
    clean_lang,
    clean_code,
    left(coalesce(p_program_output, ''), 10000),
    left(btrim(coalesce(p_claimed_time_complexity, '')), 120),
    left(btrim(coalesce(p_claimed_space_complexity, '')), 120),
    left(btrim(coalesce(p_approach_notes, '')), 4000),
    clean_shots,
    'submitted'
  )
  on conflict (problem_id, user_id) do update set
    language = excluded.language,
    source_code = excluded.source_code,
    program_output = excluded.program_output,
    claimed_time_complexity = excluded.claimed_time_complexity,
    claimed_space_complexity = excluded.claimed_space_complexity,
    approach_notes = excluded.approach_notes,
    screenshot_urls = excluded.screenshot_urls,
    status = 'submitted',
    updated_at = now()
  returning * into saved;

  insert into public.audit_logs (actor_id, action, entity_id, details)
  values (
    p_actor,
    'cp_submission.saved',
    saved.id::text,
    jsonb_build_object('problem_id', p_problem_id, 'language', clean_lang)
  );

  return to_jsonb(saved);
end;
$$;

create or replace function public.grade_cp_submission(
  p_actor uuid,
  p_submission_id uuid,
  p_time_score integer,
  p_space_score integer,
  p_structure_score integer,
  p_feedback text default '',
  p_status text default 'evaluated'
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  clean_status text := coalesce(nullif(btrim(p_status), ''), 'evaluated');
  sub public.cp_submissions;
  saved public.cp_submissions;
begin
  if not private.is_cp_mentor_or_admin(p_actor) then
    raise exception 'CP & DSA mentor or administrator access required.' using errcode = '42501';
  end if;
  if p_time_score is null or p_time_score < 0 or p_time_score > 10 then
    raise exception 'Time complexity marks must be an integer between 0 and 10.';
  end if;
  if p_space_score is null or p_space_score < 0 or p_space_score > 10 then
    raise exception 'Space complexity marks must be an integer between 0 and 10.';
  end if;
  if p_structure_score is null or p_structure_score < 0 or p_structure_score > 10 then
    raise exception 'Overall structure marks must be an integer between 0 and 10.';
  end if;
  if clean_status not in ('evaluated', 'needs_revision') then
    raise exception 'Choose evaluated or needs_revision.';
  end if;

  select * into sub from public.cp_submissions where id = p_submission_id for update;
  if not found then
    raise exception 'Submission not found.';
  end if;
  if sub.user_id = p_actor then
    raise exception 'Mentors cannot grade their own submission.' using errcode = '42501';
  end if;

  update public.cp_submissions set
    time_complexity_score = p_time_score,
    space_complexity_score = p_space_score,
    structure_score = p_structure_score,
    mentor_feedback = left(btrim(coalesce(p_feedback, '')), 2000),
    status = clean_status,
    evaluated_by = p_actor,
    evaluated_at = now(),
    updated_at = now()
  where id = p_submission_id
  returning * into saved;

  insert into public.audit_logs (actor_id, action, entity_id, details)
  values (
    p_actor,
    'cp_submission.graded',
    saved.id::text,
    jsonb_build_object(
      'problem_id', saved.problem_id,
      'total_score', saved.total_score,
      'status', saved.status
    )
  );

  return to_jsonb(saved);
end;
$$;

create or replace function public.get_leaderboard(
  p_domain text default null,
  p_search text default '',
  p_page integer default 1,
  p_page_size integer default 25
) returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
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
      round(avg(r.quality_score), 1) as avg_quality,
      null::integer as time_score,
      null::integer as space_score,
      null::integer as structure_score
    from public.eligible_contributions r
    join public.profiles u on u.github_id = r.github_user_id
    where (p_domain is null or (p_domain <> 'cp-dsa' and r.domain_id = p_domain))
      and not private.is_mentor_user(u.id)
    group by u.id

    union all

    select
      u.id as profile_id,
      u.github_id,
      u.username,
      u.display_name,
      u.avatar_url,
      count(s.id) as merged_prs,
      count(distinct s.problem_id) as projects_count,
      coalesce(sum(s.total_score), 0)::integer as quality_score,
      count(s.id)::integer as scored_prs,
      round(avg(s.total_score), 1) as avg_quality,
      coalesce(sum(s.time_complexity_score), 0)::integer as time_score,
      coalesce(sum(s.space_complexity_score), 0)::integer as space_score,
      coalesce(sum(s.structure_score), 0)::integer as structure_score
    from public.cp_submissions s
    join public.cp_problems cp on cp.id = s.problem_id
    join public.profiles u on u.id = s.user_id
    where p_domain = 'cp-dsa'
      and s.status = 'evaluated'
      and cp.is_published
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
      'projects', case
        when p_domain = 'cp-dsa' then (select count(*) from public.cp_problems where is_published)
        else (select count(*) from public.projects where status = 'approved' and (p_domain is null or domain_id = p_domain))
      end
    ),
    'sync', public.get_sync_health()
  );
$$;

revoke all on function public.upsert_cp_problem(uuid, uuid, integer, text, text, text, text, text, text, text, text, text, text, timestamptz, boolean),
  public.delete_cp_problem(uuid, uuid),
  public.submit_cp_solution(uuid, uuid, text, text, text, text, text, text, text[]),
  public.grade_cp_submission(uuid, uuid, integer, integer, integer, text, text) from public, anon, authenticated;
grant execute on function public.upsert_cp_problem(uuid, uuid, integer, text, text, text, text, text, text, text, text, text, text, timestamptz, boolean),
  public.delete_cp_problem(uuid, uuid),
  public.submit_cp_solution(uuid, uuid, text, text, text, text, text, text, text[]),
  public.grade_cp_submission(uuid, uuid, integer, integer, integer, text, text) to service_role;

grant execute on function public.get_cp_arena(integer), public.get_leaderboard(text, text, integer, integer) to anon, authenticated, service_role;
grant execute on function public.get_cp_mentor_queue() to authenticated, service_role;
