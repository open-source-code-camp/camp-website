-- Isolated org-slot booking, mentor personal repos, thumbnail/mentor attribution,
-- and pre-login slot attachment tests.
begin;
set role service_role;

-- Provision 2 open slots in ai-ml
select public.provision_domain_slot(
  '00000000-0000-0000-0000-000000000001',
  'ai-ml',
  1,
  'open-source-code-camp',
  'ai-ml-slot-1',
  'https://github.com/open-source-code-camp/ai-ml-slot-1',
  7001
);

-- Unregistered GitHub user 8888 books ai-ml-slot-1 via PR #12
select public.book_domain_slot(
  (select id from public.domain_slots where github_repo_id = 7001),
  12,
  8888,
  'gh-only-maintainer',
  'AI Slot Project',
  'An open source AI slot project built and maintained by a GitHub-first contributor.',
  array['Python'],
  'Dataset prep and docs',
  'https://example.com/thumb.png',
  '2026-03-05T00:00:00Z',
  '00000000-0000-0000-0000-000000000004',
  '00000000-0000-0000-0000-000000000001'
);

-- Second booking attempt on the same slot must fail
select public.test_expect_error(
  $cmd$select public.book_domain_slot((select id from public.domain_slots where github_repo_id = 7001), 15, 1006, 'builder-6', 'Late PR', 'Too late to claim this slot after first merge.', array['Python'], 'Docs', '', '2026-03-06T00:00:00Z', null, '00000000-0000-0000-0000-000000000001')$cmd$,
  'already booked'
);

-- Same GitHub user cannot book a second slot in the same domain (ai-ml)
select public.provision_domain_slot(
  '00000000-0000-0000-0000-000000000001',
  'ai-ml',
  2,
  'open-source-code-camp',
  'ai-ml-slot-2',
  'https://github.com/open-source-code-camp/ai-ml-slot-2',
  7002
);
select public.test_expect_error(
  $cmd$select public.book_domain_slot((select id from public.domain_slots where github_repo_id = 7002), 3, 8888, 'gh-only-maintainer', 'Second AI Slot', 'Same contributor trying to book another slot in the same domain.', array['Python'], 'Docs', '', '2026-03-06T00:00:00Z', null, '00000000-0000-0000-0000-000000000001')$cmd$,
  'already booked ai-ml-slot-1'
);

-- Same GitHub user CAN still book 1 slot in a different domain (web-dev)
select public.provision_domain_slot(
  '00000000-0000-0000-0000-000000000001',
  'web-dev',
  1,
  'open-source-code-camp',
  'web-dev-slot-1',
  'https://github.com/open-source-code-camp/web-dev-slot-1',
  7003
);
select public.book_domain_slot(
  (select id from public.domain_slots where github_repo_id = 7003),
  4,
  8888,
  'gh-only-maintainer',
  'Web Slot Project',
  'A web development project maintained separately from the AI domain slot.',
  array['TypeScript'],
  'UI components and tests',
  '',
  '2026-03-06T00:00:00Z',
  null,
  '00000000-0000-0000-0000-000000000001'
);

-- Pre-login user signs in later: slot and project owner_id link automatically
reset role;
insert into auth.users(id) values('00000000-0000-0000-0000-000000000088');
insert into auth.identities(user_id, provider_id, provider, identity_data)
values('00000000-0000-0000-0000-000000000088', '8888', 'github', '{"sub":"8888","user_name":"gh-only-maintainer","name":"GH Maintainer"}');

set role service_role;
select public.test_assert(
  (select owner_id from public.projects where github_repo_id = 7001) = '00000000-0000-0000-0000-000000000088',
  'slot project won on GitHub before login attaches automatically on first sign-in'
);
select public.test_assert(
  (select mentor_username from public.project_summaries where github_repo_id = 7001) = 'builder-4',
  'project summary includes mentor username'
);
select public.test_assert(
  (select thumbnail_url from public.project_summaries where github_repo_id = 7001) = 'https://example.com/thumb.png',
  'project summary includes thumbnail_url'
);

-- Assigned mentor can add multiple personal repos without consuming domain capacity
update public.domains set capacity = 0 where id = 'cp-dsa';
select public.add_mentor_project(
  '00000000-0000-0000-0000-000000000002',
  '{"domain_id":"cp-dsa","title":"Mentor CP Repo 1","description":"A personal open-source CP and DSA workspace maintained by the domain mentor.","tech_stack":["C++"],"help_needed":"Graph tests","thumbnail_url":"https://example.com/cp1.png"}'::jsonb,
  '{"id":7101,"name":"mentor-cp-1","html_url":"https://github.com/builder-2/mentor-cp-1","private":false,"stargazers_count":5,"has_issues":true,"owner":{"id":1002,"login":"builder-2","type":"User"}}'::jsonb
);
select public.add_mentor_project(
  '00000000-0000-0000-0000-000000000002',
  '{"domain_id":"cp-dsa","title":"Mentor CP Repo 2","description":"A second personal open-source DSA visualizer maintained by the same mentor.","tech_stack":["TypeScript"],"help_needed":"Tests","thumbnail_url":""}'::jsonb,
  '{"id":7102,"name":"mentor-cp-2","html_url":"https://github.com/builder-2/mentor-cp-2","private":false,"stargazers_count":2,"has_issues":true,"owner":{"id":1002,"login":"builder-2","type":"User"}}'::jsonb
);
select public.test_assert(
  (select count(*) from public.projects where owner_id = '00000000-0000-0000-0000-000000000002' and source_type = 'mentor_personal') = 2,
  'mentor can attach multiple personal repositories bypassing participant slot limits'
);

-- Dashboard returns mentored projects and 30-day contribution buckets for contributor, mentor, and admin
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select public.test_assert(
  jsonb_typeof(public.get_my_dashboard()->'daily_contributions') = 'array'
  and jsonb_typeof(public.get_my_dashboard()->'mentor_daily_contributions') = 'array'
  and jsonb_array_length(public.get_my_dashboard()->'mentored_projects') >= 2,
  'mentor dashboard returns mentored_projects and daily contribution arrays'
);
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select public.test_assert(
  jsonb_typeof(public.get_my_dashboard()->'camp_daily_contributions') = 'array',
  'admin dashboard returns camp_daily_contributions array'
);
select public.test_expect_error(
  $cmd$select passcode from public.camp_access_settings$cmd$,
  'permission denied'
);
reset role;
set role service_role;
update public.camp_access_settings set passcode = 'test-passcode' where id = true;
select public.test_assert(
  (select passcode from public.camp_access_settings where id = true) = 'test-passcode',
  'service_role can read and update testing access passcode'
);
reset role;

rollback;
select 'Org slot booking, mentor personal repos, and pre-login linking checks passed.' as result;
