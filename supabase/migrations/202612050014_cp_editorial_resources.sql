-- CP & DSA Weekly Editorial & Resources (PDF / Google Docs shared by mentors).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'cp-editorial-docs',
  'cp-editorial-docs',
  true,
  15728640,
  array['application/pdf']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.cp_editorial_resources (
  id uuid primary key default gen_random_uuid(),
  week_number integer not null check (week_number between 1 and 10),
  title text not null check (char_length(btrim(title)) between 3 and 140),
  description text not null default '' check (char_length(description) <= 2000),
  resource_kind text not null default 'pdf' check (resource_kind in ('pdf', 'doc', 'link')),
  resource_url text not null check (resource_url ~ '^https://'),
  file_name text not null default '' check (char_length(file_name) <= 180),
  is_published boolean not null default true,
  unlock_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists cp_editorial_resources_week_idx
  on public.cp_editorial_resources (is_published, week_number, created_at desc);

alter table public.cp_editorial_resources enable row level security;

drop policy if exists cp_editorial_resources_read on public.cp_editorial_resources;
create policy cp_editorial_resources_read on public.cp_editorial_resources
  for select to anon, authenticated
  using (
    private.is_cp_mentor_or_admin((select auth.uid()))
    or is_published
  );

revoke all on public.cp_editorial_resources from anon, authenticated;
grant select on public.cp_editorial_resources to anon, authenticated;
grant all on public.cp_editorial_resources to service_role;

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
  ),
  visible_editorials as (
    select
      er.id,
      er.week_number,
      er.title,
      er.description,
      er.resource_kind,
      case
        when private.is_cp_mentor_or_admin((select auth.uid()))
          or (er.is_published and (er.unlock_at is null or now() >= er.unlock_at))
        then er.resource_url
        else ''
      end as resource_url,
      er.file_name,
      er.is_published,
      er.unlock_at,
      (
        er.is_published
        and (er.unlock_at is null or now() >= er.unlock_at)
      ) as is_unlocked,
      er.created_by,
      coalesce((select u.username from public.profiles u where u.id = er.created_by), '') as author_username,
      er.created_at,
      er.updated_at
    from public.cp_editorial_resources er
    where (er.is_published or private.is_cp_mentor_or_admin((select auth.uid())))
      and (p_week is null or er.week_number = p_week)
  )
  select jsonb_build_object(
    'problems', coalesce((
      select jsonb_agg(
        to_jsonb(vp)
        order by vp.week_number asc, vp.problem_code asc, vp.created_at asc
      )
      from visible_problems vp
    ), '[]'::jsonb),
    'editorial_resources', coalesce((
      select jsonb_agg(
        to_jsonb(ve)
        order by ve.week_number asc, ve.created_at desc, ve.id
      )
      from visible_editorials ve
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
    'editorial_resources', coalesce((
      select jsonb_agg(
        to_jsonb(er) || jsonb_build_object(
          'is_unlocked', (
            er.is_published
            and (er.unlock_at is null or now() >= er.unlock_at)
          ),
          'author_username', coalesce((select u.username from public.profiles u where u.id = er.created_by), '')
        )
        order by er.week_number asc, er.created_at desc, er.id
      )
      from public.cp_editorial_resources er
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

create or replace function public.upsert_cp_editorial_resource(
  p_actor uuid,
  p_id uuid default null,
  p_week_number integer default 1,
  p_title text default '',
  p_description text default '',
  p_resource_kind text default 'pdf',
  p_resource_url text default '',
  p_file_name text default '',
  p_is_published boolean default true,
  p_unlock_at timestamptz default null
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_id uuid := coalesce(p_id, gen_random_uuid());
  clean_title text := btrim(coalesce(p_title, ''));
  clean_desc text := btrim(coalesce(p_description, ''));
  clean_kind text := lower(btrim(coalesce(p_resource_kind, 'pdf')));
  clean_url text := btrim(coalesce(p_resource_url, ''));
  clean_file text := left(btrim(coalesce(p_file_name, '')), 180);
  saved public.cp_editorial_resources;
begin
  if not private.is_cp_mentor_or_admin(p_actor) then
    raise exception 'CP & DSA mentor or administrator access required.' using errcode = '42501';
  end if;

  if p_week_number is null or p_week_number < 1 or p_week_number > 10 then
    raise exception 'Week number must be between 1 and 10.';
  end if;
  if char_length(clean_title) < 3 or char_length(clean_title) > 140 then
    raise exception 'Editorial title must contain 3–140 characters.';
  end if;
  if char_length(clean_desc) > 2000 then
    raise exception 'Description must be 2,000 characters or fewer.';
  end if;
  if clean_kind not in ('pdf', 'doc', 'link') then
    raise exception 'Choose pdf, doc, or link as the resource type.';
  end if;
  if clean_url !~ '^https://' or char_length(clean_url) > 800 then
    raise exception 'Resource URL must be a valid https:// link.';
  end if;

  if p_id is not null and not exists (select 1 from public.cp_editorial_resources where id = p_id) then
    raise exception 'Editorial resource not found.';
  end if;

  insert into public.cp_editorial_resources (
    id,
    week_number,
    title,
    description,
    resource_kind,
    resource_url,
    file_name,
    is_published,
    unlock_at,
    created_by
  )
  values (
    target_id,
    p_week_number,
    clean_title,
    clean_desc,
    clean_kind,
    clean_url,
    clean_file,
    coalesce(p_is_published, true),
    p_unlock_at,
    p_actor
  )
  on conflict (id) do update set
    week_number = excluded.week_number,
    title = excluded.title,
    description = excluded.description,
    resource_kind = excluded.resource_kind,
    resource_url = excluded.resource_url,
    file_name = excluded.file_name,
    is_published = excluded.is_published,
    unlock_at = excluded.unlock_at,
    updated_at = now()
  returning * into saved;

  return to_jsonb(saved);
end;
$$;

create or replace function public.delete_cp_editorial_resource(p_actor uuid, p_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  removed_count integer;
begin
  if not private.is_cp_mentor_or_admin(p_actor) then
    raise exception 'CP & DSA mentor or administrator access required.' using errcode = '42501';
  end if;

  delete from public.cp_editorial_resources where id = p_id;
  get diagnostics removed_count = row_count;
  if removed_count = 0 then
    raise exception 'Editorial resource not found.';
  end if;

  return jsonb_build_object('deleted', true, 'id', p_id);
end;
$$;

revoke all on function
  public.upsert_cp_editorial_resource(uuid, uuid, integer, text, text, text, text, text, boolean, timestamptz),
  public.delete_cp_editorial_resource(uuid, uuid)
from public, anon, authenticated;

grant execute on function
  public.upsert_cp_editorial_resource(uuid, uuid, integer, text, text, text, text, text, boolean, timestamptz),
  public.delete_cp_editorial_resource(uuid, uuid)
to service_role;

grant execute on function public.get_cp_arena(integer) to anon, authenticated, service_role;
grant execute on function public.get_cp_mentor_queue() to authenticated, service_role;
