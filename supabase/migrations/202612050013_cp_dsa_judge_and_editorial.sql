-- CP & DSA Arena V2: automated test-case judging (Correctness 0-10, 40 marks total),
-- durable judge queue columns, private hidden test cases, topic presets, and end-of-week editorials.

alter table public.cp_problems
  add column if not exists topic_tags text[] not null default '{}'
    check (cardinality(topic_tags) <= 6),
  add column if not exists editorial_published boolean not null default false,
  add column if not exists editorial_unlock_at timestamptz;

create table if not exists public.cp_problem_editorials (
  problem_id uuid primary key references public.cp_problems(id) on delete cascade,
  editorial_md text not null default '' check (char_length(editorial_md) <= 20000),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.cp_problem_test_cases (
  id uuid primary key default gen_random_uuid(),
  problem_id uuid not null references public.cp_problems(id) on delete cascade,
  ordinal integer not null check (ordinal between 1 and 50),
  stdin text not null default '' check (char_length(stdin) <= 50000),
  expected_output text not null default '' check (char_length(expected_output) <= 50000),
  is_hidden boolean not null default true,
  time_limit_ms integer not null default 2000 check (time_limit_ms between 500 and 15000),
  memory_limit_mb integer not null default 256 check (memory_limit_mb between 16 and 512),
  created_at timestamptz not null default now(),
  unique (problem_id, ordinal)
);

create index if not exists cp_problem_test_cases_problem_idx
  on public.cp_problem_test_cases (problem_id, is_hidden, ordinal);

alter table public.cp_submissions
  drop column if exists total_score;

alter table public.cp_submissions
  add column if not exists correctness_score integer check (correctness_score between 0 and 10),
  add column if not exists submission_revision integer not null default 1 check (submission_revision >= 1),
  add column if not exists judge_verdict text not null default 'pending'
    check (
      judge_verdict in (
        'pending',
        'running',
        'accepted',
        'wrong_answer',
        'tle',
        'mle',
        'runtime_error',
        'compile_error',
        'judge_error',
        'no_tests'
      )
    ),
  add column if not exists passed_tests integer not null default 0 check (passed_tests >= 0),
  add column if not exists total_tests integer not null default 0 check (total_tests >= 0),
  add column if not exists runtime_ms integer check (runtime_ms is null or runtime_ms >= 0),
  add column if not exists memory_kb integer check (memory_kb is null or memory_kb >= 0),
  add column if not exists judge_message text not null default '' check (char_length(judge_message) <= 2000),
  add column if not exists judge_queued_at timestamptz default now(),
  add column if not exists judge_locked_at timestamptz,
  add column if not exists judge_completed_at timestamptz,
  add column if not exists judge_attempts integer not null default 0 check (judge_attempts >= 0),
  add column if not exists total_score integer generated always as (
    coalesce(correctness_score, 0) +
    coalesce(time_complexity_score, 0) +
    coalesce(space_complexity_score, 0) +
    coalesce(structure_score, 0)
  ) stored;

create index if not exists cp_submissions_judge_queue_idx
  on public.cp_submissions (judge_verdict, judge_queued_at);

alter table public.cp_problem_editorials enable row level security;
alter table public.cp_problem_test_cases enable row level security;

drop policy if exists cp_problem_editorials_read on public.cp_problem_editorials;
create policy cp_problem_editorials_read on public.cp_problem_editorials
  for select to anon, authenticated
  using (
    private.is_cp_mentor_or_admin((select auth.uid()))
    or exists (
      select 1
      from public.cp_problems p
      where p.id = problem_id
        and p.is_published
        and p.editorial_published
        and (p.editorial_unlock_at is null or now() >= p.editorial_unlock_at)
    )
  );

drop policy if exists cp_test_cases_read on public.cp_problem_test_cases;
create policy cp_test_cases_read on public.cp_problem_test_cases
  for select to anon, authenticated
  using (
    private.is_cp_mentor_or_admin((select auth.uid()))
    or (
      not is_hidden
      and exists (
        select 1 from public.cp_problems p where p.id = problem_id and p.is_published
      )
    )
  );

revoke all on public.cp_problem_editorials, public.cp_problem_test_cases from anon, authenticated;
grant select on public.cp_problem_editorials, public.cp_problem_test_cases to anon, authenticated;
grant all on public.cp_problem_editorials, public.cp_problem_test_cases to service_role;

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
      coalesce(sum(s.correctness_score), 0)::integer as correctness_score,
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
      p.id,
      p.week_number,
      p.problem_code,
      p.title,
      p.difficulty,
      p.topic_tags,
      p.statement,
      p.input_format,
      p.output_format,
      p.constraints_text,
      p.sample_input,
      p.sample_output,
      p.additional_requirements,
      p.deadline_at,
      p.is_published,
      p.editorial_published,
      p.editorial_unlock_at,
      p.created_by,
      p.created_at,
      p.updated_at,
      (
        p.editorial_published
        and (p.editorial_unlock_at is null or now() >= p.editorial_unlock_at)
      ) as editorial_is_unlocked,
      coalesce((
        select e.editorial_md
        from public.cp_problem_editorials e
        where e.problem_id = p.id
          and (
            private.is_cp_mentor_or_admin((select auth.uid()))
            or (p.editorial_published and (p.editorial_unlock_at is null or now() >= p.editorial_unlock_at))
          )
      ), '') as editorial_md,
      coalesce((
        select u.username from public.profiles u where u.id = p.created_by
      ), '') as author_username,
      (select count(*)::integer from public.cp_submissions s where s.problem_id = p.id) as submission_count,
      (select count(*)::integer from public.cp_submissions s where s.problem_id = p.id and s.status = 'evaluated') as evaluated_count,
      (select count(*)::integer from public.cp_problem_test_cases tc where tc.problem_id = p.id and not tc.is_hidden) as sample_test_count,
      (select count(*)::integer from public.cp_problem_test_cases tc where tc.problem_id = p.id and tc.is_hidden) as hidden_test_count,
      coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'id', tc.id,
            'ordinal', tc.ordinal,
            'stdin', tc.stdin,
            'expected_output', tc.expected_output,
            'is_hidden', false,
            'time_limit_ms', tc.time_limit_ms,
            'memory_limit_mb', tc.memory_limit_mb
          )
          order by tc.ordinal asc, tc.id asc
        )
        from public.cp_problem_test_cases tc
        where tc.problem_id = p.id and not tc.is_hidden
      ), '[]'::jsonb) as sample_tests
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
          jsonb_build_object(
            'id', s.id,
            'problem_id', s.problem_id,
            'user_id', s.user_id,
            'language', s.language,
            'source_code', s.source_code,
            'program_output', s.program_output,
            'claimed_time_complexity', s.claimed_time_complexity,
            'claimed_space_complexity', s.claimed_space_complexity,
            'approach_notes', s.approach_notes,
            'screenshot_urls', s.screenshot_urls,
            'correctness_score', s.correctness_score,
            'time_complexity_score', s.time_complexity_score,
            'space_complexity_score', s.space_complexity_score,
            'structure_score', s.structure_score,
            'total_score', s.total_score,
            'judge_verdict', s.judge_verdict,
            'passed_tests', s.passed_tests,
            'total_tests', s.total_tests,
            'runtime_ms', s.runtime_ms,
            'memory_kb', s.memory_kb,
            'judge_message', s.judge_message,
            'judge_queued_at', s.judge_queued_at,
            'judge_completed_at', s.judge_completed_at,
            'mentor_feedback', s.mentor_feedback,
            'status', s.status,
            'evaluated_by', s.evaluated_by,
            'evaluated_at', s.evaluated_at,
            'created_at', s.created_at,
            'updated_at', s.updated_at
          )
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
          'editorial_md', coalesce((select e.editorial_md from public.cp_problem_editorials e where e.problem_id = p.id), ''),
          'editorial_is_unlocked', (
            p.editorial_published
            and (p.editorial_unlock_at is null or now() >= p.editorial_unlock_at)
          ),
          'author_username', coalesce((select u.username from public.profiles u where u.id = p.created_by), ''),
          'submission_count', (select count(*)::integer from public.cp_submissions s where s.problem_id = p.id),
          'evaluated_count', (select count(*)::integer from public.cp_submissions s where s.problem_id = p.id and s.status = 'evaluated'),
          'sample_test_count', (select count(*)::integer from public.cp_problem_test_cases tc where tc.problem_id = p.id and not tc.is_hidden),
          'hidden_test_count', (select count(*)::integer from public.cp_problem_test_cases tc where tc.problem_id = p.id and tc.is_hidden),
          'test_cases', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'id', tc.id,
                'ordinal', tc.ordinal,
                'stdin', tc.stdin,
                'expected_output', tc.expected_output,
                'is_hidden', tc.is_hidden,
                'time_limit_ms', tc.time_limit_ms,
                'memory_limit_mb', tc.memory_limit_mb
              )
              order by tc.ordinal asc, tc.id asc
            )
            from public.cp_problem_test_cases tc
            where tc.problem_id = p.id
          ), '[]'::jsonb)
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
          case s.judge_verdict
            when 'accepted' then 0
            when 'wrong_answer' then 1
            when 'tle' then 2
            when 'mle' then 2
            when 'runtime_error' then 2
            when 'compile_error' then 2
            when 'pending' then 3
            when 'running' then 3
            else 4
          end,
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

drop function if exists public.upsert_cp_problem(
  uuid, uuid, integer, text, text, text, text, text, text, text, text, text, text, timestamptz, boolean
);

create or replace function public.upsert_cp_problem(
  p_actor uuid,
  p_id uuid default null,
  p_week_number integer default 1,
  p_problem_code text default '',
  p_title text default '',
  p_difficulty text default 'easy',
  p_statement text default '',
  p_input_format text default '',
  p_output_format text default '',
  p_constraints_text text default '',
  p_sample_input text default '',
  p_sample_output text default '',
  p_additional_requirements text default '',
  p_deadline_at timestamptz default null,
  p_is_published boolean default true,
  p_topic_tags text[] default '{}',
  p_editorial_md text default '',
  p_editorial_published boolean default false,
  p_editorial_unlock_at timestamptz default null,
  p_test_cases jsonb default null
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_id uuid := coalesce(p_id, gen_random_uuid());
  clean_code text := upper(btrim(coalesce(p_problem_code, '')));
  clean_title text := btrim(coalesce(p_title, ''));
  clean_diff text := lower(btrim(coalesce(nullif(p_difficulty, ''), 'easy')));
  clean_stmt text := btrim(coalesce(p_statement, ''));
  clean_topics text[] := '{}';
  raw_topic text;
  tc_item jsonb;
  tc_ord integer := 0;
  first_sample_in text := left(coalesce(p_sample_input, ''), 4000);
  first_sample_out text := left(coalesce(p_sample_output, ''), 4000);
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

  if p_topic_tags is not null then
    foreach raw_topic in array p_topic_tags loop
      raw_topic := left(btrim(coalesce(raw_topic, '')), 36);
      if raw_topic <> '' and not (raw_topic = any(clean_topics)) then
        clean_topics := array_append(clean_topics, raw_topic);
      end if;
      exit when coalesce(cardinality(clean_topics), 0) >= 6;
    end loop;
  end if;

  if p_test_cases is not null then
    if jsonb_typeof(p_test_cases) <> 'array' then
      raise exception 'Test cases must be provided as an array.';
    end if;
    if jsonb_array_length(p_test_cases) > 50 then
      raise exception 'Attach at most 50 test cases per problem.';
    end if;
    if first_sample_in = '' and first_sample_out = '' then
      for tc_item in select value from jsonb_array_elements(p_test_cases) loop
        if coalesce((tc_item->>'is_hidden')::boolean, true) = false then
          first_sample_in := left(coalesce(tc_item->>'stdin', ''), 4000);
          first_sample_out := left(coalesce(tc_item->>'expected_output', ''), 4000);
          exit;
        end if;
      end loop;
    end if;
  end if;

  if p_id is not null then
    select exists(select 1 from public.cp_problems where id = p_id) into was_existing;
    if not was_existing then
      raise exception 'Problem not found.';
    end if;
  end if;

  insert into public.cp_problems (
    id, week_number, problem_code, title, difficulty, topic_tags, statement,
    input_format, output_format, constraints_text, sample_input, sample_output,
    additional_requirements, deadline_at, is_published,
    editorial_published, editorial_unlock_at, created_by
  )
  values (
    target_id, p_week_number, clean_code, clean_title, clean_diff, clean_topics, clean_stmt,
    left(coalesce(p_input_format, ''), 3000),
    left(coalesce(p_output_format, ''), 3000),
    left(coalesce(p_constraints_text, ''), 2000),
    first_sample_in,
    first_sample_out,
    left(btrim(coalesce(p_additional_requirements, '')), 3000),
    p_deadline_at,
    coalesce(p_is_published, true),
    coalesce(p_editorial_published, false),
    p_editorial_unlock_at,
    p_actor
  )
  on conflict (id) do update set
    week_number = excluded.week_number,
    problem_code = excluded.problem_code,
    title = excluded.title,
    difficulty = excluded.difficulty,
    topic_tags = excluded.topic_tags,
    statement = excluded.statement,
    input_format = excluded.input_format,
    output_format = excluded.output_format,
    constraints_text = excluded.constraints_text,
    sample_input = excluded.sample_input,
    sample_output = excluded.sample_output,
    additional_requirements = excluded.additional_requirements,
    deadline_at = excluded.deadline_at,
    is_published = excluded.is_published,
    editorial_published = excluded.editorial_published,
    editorial_unlock_at = excluded.editorial_unlock_at,
    updated_at = now()
  returning * into saved;

  insert into public.cp_problem_editorials (problem_id, editorial_md, updated_by, updated_at)
  values (
    saved.id,
    left(btrim(coalesce(p_editorial_md, '')), 20000),
    p_actor,
    now()
  )
  on conflict (problem_id) do update set
    editorial_md = excluded.editorial_md,
    updated_by = excluded.updated_by,
    updated_at = now();

  if p_test_cases is not null then
    delete from public.cp_problem_test_cases where problem_id = saved.id;
    for tc_item in select value from jsonb_array_elements(p_test_cases) loop
      tc_ord := tc_ord + 1;
      insert into public.cp_problem_test_cases (
        problem_id, ordinal, stdin, expected_output, is_hidden, time_limit_ms, memory_limit_mb
      )
      values (
        saved.id,
        tc_ord,
        left(coalesce(tc_item->>'stdin', ''), 50000),
        left(coalesce(tc_item->>'expected_output', ''), 50000),
        coalesce((tc_item->>'is_hidden')::boolean, true),
        least(15000, greatest(500, coalesce((tc_item->>'time_limit_ms')::integer, 2000))),
        least(512, greatest(16, coalesce((tc_item->>'memory_limit_mb')::integer, 256)))
      );
    end loop;
  end if;

  insert into public.audit_logs (actor_id, action, entity_id, details)
  values (
    p_actor,
    case when was_existing then 'cp_problem.updated' else 'cp_problem.created' end,
    saved.id::text,
    jsonb_build_object(
      'week_number', saved.week_number,
      'problem_code', saved.problem_code,
      'title', saved.title,
      'test_case_count', coalesce((select count(*) from public.cp_problem_test_cases where problem_id = saved.id), 0)
    )
  );

  return to_jsonb(saved);
end;
$$;

drop function if exists public.submit_cp_solution(
  uuid, uuid, text, text, text, text, text, text, text[]
);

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
  test_count integer := 0;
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

  select count(*)::integer into test_count
  from public.cp_problem_test_cases
  where problem_id = p_problem_id;

  insert into public.cp_submissions (
    problem_id, user_id, language, source_code, program_output,
    claimed_time_complexity, claimed_space_complexity, approach_notes,
    screenshot_urls, status, submission_revision,
    judge_verdict, passed_tests, total_tests, runtime_ms, memory_kb, judge_message,
    judge_queued_at, judge_locked_at, judge_completed_at, judge_attempts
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
    'submitted',
    1,
    case when test_count > 0 then 'pending' else 'no_tests' end,
    0,
    test_count,
    null,
    null,
    case when test_count > 0 then '' else 'No automated test cases attached yet.' end,
    case when test_count > 0 then now() else null end,
    null,
    null,
    0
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
    submission_revision = public.cp_submissions.submission_revision + 1,
    correctness_score = null,
    judge_verdict = excluded.judge_verdict,
    passed_tests = 0,
    total_tests = excluded.total_tests,
    runtime_ms = null,
    memory_kb = null,
    judge_message = excluded.judge_message,
    judge_queued_at = excluded.judge_queued_at,
    judge_locked_at = null,
    judge_completed_at = null,
    judge_attempts = 0,
    updated_at = now()
  returning * into saved;

  insert into public.audit_logs (actor_id, action, entity_id, details)
  values (
    p_actor,
    'cp_submission.saved',
    saved.id::text,
    jsonb_build_object(
      'problem_id', p_problem_id,
      'language', clean_lang,
      'test_count', test_count
    )
  );

  return to_jsonb(saved);
end;
$$;

drop function if exists public.grade_cp_submission(
  uuid, uuid, integer, integer, integer, text, text
);

create or replace function public.grade_cp_submission(
  p_actor uuid,
  p_submission_id uuid,
  p_time_score integer,
  p_space_score integer,
  p_structure_score integer,
  p_feedback text default '',
  p_status text default 'evaluated',
  p_correctness_score integer default null
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  clean_status text := coalesce(nullif(btrim(p_status), ''), 'evaluated');
  sub public.cp_submissions;
  next_correctness integer;
  saved public.cp_submissions;
begin
  if not private.is_cp_mentor_or_admin(p_actor) then
    raise exception 'CP & DSA mentor or administrator access required.' using errcode = '42501';
  end if;
  if p_correctness_score is not null and (p_correctness_score < 0 or p_correctness_score > 10) then
    raise exception 'Correctness marks must be an integer between 0 and 10.';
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

  next_correctness := coalesce(p_correctness_score, sub.correctness_score, 0);

  update public.cp_submissions set
    correctness_score = next_correctness,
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
      'correctness_score', saved.correctness_score,
      'total_score', saved.total_score,
      'status', saved.status
    )
  );

  return to_jsonb(saved);
end;
$$;

create or replace function public.claim_pending_cp_judge_jobs(
  p_limit integer default 4,
  p_stale_seconds integer default 120
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  capped_limit integer := least(20, greatest(1, coalesce(p_limit, 4)));
  stale_secs integer := least(1800, greatest(30, coalesce(p_stale_seconds, 120)));
  claimed jsonb;
begin
  with targets as (
    select s.id
    from public.cp_submissions s
    join public.cp_problems p on p.id = s.problem_id
    where s.status <> 'evaluated'
      and s.judge_attempts < 5
      and (
        s.judge_verdict = 'pending'
        or (
          s.judge_verdict = 'running'
          and s.judge_locked_at < now() - make_interval(secs => stale_secs)
        )
      )
      and exists (
        select 1 from public.cp_problem_test_cases tc where tc.problem_id = s.problem_id
      )
    order by s.judge_queued_at asc nulls first, s.updated_at asc, s.id
    limit capped_limit
    for update of s skip locked
  ),
  updated as (
    update public.cp_submissions s set
      judge_verdict = 'running',
      judge_locked_at = now(),
      judge_attempts = s.judge_attempts + 1
    from targets t
    where s.id = t.id
    returning
      s.id as submission_id,
      s.problem_id,
      s.user_id,
      s.language,
      s.source_code,
      s.submission_revision
  )
  select coalesce(jsonb_agg(to_jsonb(u)), '[]'::jsonb) into claimed from updated u;

  return claimed;
end;
$$;

create or replace function public.save_cp_judge_result(
  p_submission_id uuid,
  p_expected_revision integer,
  p_verdict text,
  p_passed_tests integer default 0,
  p_total_tests integer default 0,
  p_correctness_score integer default 0,
  p_runtime_ms integer default null,
  p_memory_kb integer default null,
  p_message text default ''
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  clean_verdict text := lower(btrim(coalesce(p_verdict, '')));
  clean_score integer := least(10, greatest(0, coalesce(p_correctness_score, 0)));
  saved public.cp_submissions;
begin
  if clean_verdict not in (
    'pending', 'accepted', 'wrong_answer', 'tle', 'mle',
    'runtime_error', 'compile_error', 'judge_error', 'no_tests'
  ) then
    raise exception 'Unsupported judge verdict.';
  end if;

  update public.cp_submissions set
    judge_verdict = clean_verdict,
    passed_tests = greatest(0, coalesce(p_passed_tests, 0)),
    total_tests = greatest(0, coalesce(p_total_tests, 0)),
    correctness_score = case
      when status = 'evaluated' then correctness_score
      when clean_verdict in ('pending', 'judge_error', 'no_tests') then correctness_score
      else clean_score
    end,
    runtime_ms = case when p_runtime_ms is not null and p_runtime_ms >= 0 then p_runtime_ms else null end,
    memory_kb = case when p_memory_kb is not null and p_memory_kb >= 0 then p_memory_kb else null end,
    judge_message = left(coalesce(p_message, ''), 2000),
    judge_locked_at = null,
    judge_completed_at = case
      when clean_verdict = 'pending' then null
      else now()
    end
  where id = p_submission_id
    and submission_revision = p_expected_revision
  returning * into saved;

  if not found then
    return jsonb_build_object('stale', true, 'id', p_submission_id);
  end if;

  return to_jsonb(saved);
end;
$$;

create or replace function public.requeue_cp_judge_submission(
  p_actor uuid,
  p_submission_id uuid
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  sub public.cp_submissions;
  test_count integer := 0;
  saved public.cp_submissions;
begin
  if not private.is_cp_mentor_or_admin(p_actor) then
    raise exception 'CP & DSA mentor or administrator access required.' using errcode = '42501';
  end if;

  select * into sub from public.cp_submissions where id = p_submission_id for update;
  if not found then
    raise exception 'Submission not found.';
  end if;

  select count(*)::integer into test_count
  from public.cp_problem_test_cases
  where problem_id = sub.problem_id;

  if test_count = 0 then
    raise exception 'Add at least one test case to this problem before running the auto-judge.';
  end if;

  update public.cp_submissions set
    judge_verdict = 'pending',
    judge_queued_at = now(),
    judge_locked_at = null,
    judge_completed_at = null,
    judge_attempts = 0,
    judge_message = '',
    passed_tests = 0,
    total_tests = test_count
  where id = p_submission_id
  returning * into saved;

  return to_jsonb(saved);
end;
$$;

create or replace function public.bulk_finalize_failed_cp_submissions(
  p_actor uuid,
  p_problem_id uuid default null,
  p_week integer default null
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  updated_count integer := 0;
begin
  if not private.is_cp_mentor_or_admin(p_actor) then
    raise exception 'CP & DSA mentor or administrator access required.' using errcode = '42501';
  end if;

  with finalised as (
    update public.cp_submissions s set
      correctness_score = coalesce(s.correctness_score, 0),
      time_complexity_score = 0,
      space_complexity_score = 0,
      structure_score = 0,
      mentor_feedback = case
        when btrim(coalesce(s.mentor_feedback, '')) = ''
          then 'Auto-finalized: submission did not pass all automated test cases.'
        else s.mentor_feedback
      end,
      status = 'evaluated',
      evaluated_by = p_actor,
      evaluated_at = now(),
      updated_at = now()
    from public.cp_problems p
    where p.id = s.problem_id
      and s.status <> 'evaluated'
      and s.user_id <> p_actor
      and s.judge_verdict in ('wrong_answer', 'tle', 'mle', 'runtime_error', 'compile_error')
      and (p_problem_id is null or s.problem_id = p_problem_id)
      and (p_week is null or p.week_number = p_week)
    returning s.id
  )
  select count(*)::integer into updated_count from finalised;

  insert into public.audit_logs (actor_id, action, entity_id, details)
  values (
    p_actor,
    'cp_submission.bulk_finalized_failed',
    coalesce(p_problem_id::text, 'week:' || coalesce(p_week::text, 'all')),
    jsonb_build_object('count', updated_count)
  );

  return jsonb_build_object('finalized_count', updated_count);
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
      null::integer as correctness_score,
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
      coalesce(sum(s.correctness_score), 0)::integer as correctness_score,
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

revoke all on function
  public.upsert_cp_problem(
    uuid, uuid, integer, text, text, text, text, text, text, text, text, text, text,
    timestamptz, boolean, text[], text, boolean, timestamptz, jsonb
  ),
  public.submit_cp_solution(
    uuid, uuid, text, text, text, text, text, text, text[]
  ),
  public.grade_cp_submission(
    uuid, uuid, integer, integer, integer, text, text, integer
  ),
  public.claim_pending_cp_judge_jobs(integer, integer),
  public.save_cp_judge_result(uuid, integer, text, integer, integer, integer, integer, integer, text),
  public.requeue_cp_judge_submission(uuid, uuid),
  public.bulk_finalize_failed_cp_submissions(uuid, uuid, integer)
from public, anon, authenticated;

grant execute on function
  public.upsert_cp_problem(
    uuid, uuid, integer, text, text, text, text, text, text, text, text, text, text,
    timestamptz, boolean, text[], text, boolean, timestamptz, jsonb
  ),
  public.submit_cp_solution(
    uuid, uuid, text, text, text, text, text, text, text[]
  ),
  public.grade_cp_submission(
    uuid, uuid, integer, integer, integer, text, text, integer
  ),
  public.claim_pending_cp_judge_jobs(integer, integer),
  public.save_cp_judge_result(uuid, integer, text, integer, integer, integer, integer, integer, text),
  public.requeue_cp_judge_submission(uuid, uuid),
  public.bulk_finalize_failed_cp_submissions(uuid, uuid, integer)
to service_role;

grant execute on function public.get_cp_arena(integer), public.get_leaderboard(text, text, integer, integer) to anon, authenticated, service_role;
grant execute on function public.get_cp_mentor_queue() to authenticated, service_role;
