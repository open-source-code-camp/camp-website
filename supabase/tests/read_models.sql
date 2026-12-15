-- Isolated fixtures roll back so the existing final-slot concurrency test stays intact.
begin;
set role anon;
select public.test_assert(public.get_project_details((select id from public.projects where github_repo_id=2003))->'project' is not null,'approved project detail is public');
select public.test_assert(public.get_project_details('00000000-0000-0000-0000-999999999999')->'project'='null'::jsonb,'unknown private project is not exposed');
select public.test_expect_error($cmd$select public.get_admin_overview()$cmd$,'permission denied');
select public.test_expect_error($cmd$select public.finish_sync_run(gen_random_uuid(),now(),now(),null,0,0)$cmd$,'permission denied');
select public.test_expect_error($cmd$select public.get_my_dashboard()$cmd$,'permission denied');
reset role;
set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000003';
select public.test_expect_error($cmd$select public.get_admin_overview()$cmd$,'Administrator access');
select public.test_expect_error($cmd$select public.list_review_proposals()$cmd$,'Assigned mentor');
select public.test_assert(jsonb_array_length(public.get_my_dashboard()->'projects')=1,'dashboard scopes projects to caller');
select public.test_expect_error($cmd$update public.projects set stars_count=999$cmd$,'permission denied');
select public.test_expect_error($cmd$select public.save_repository_metadata(gen_random_uuid(),'{}',0,now())$cmd$,'permission denied');
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
select public.test_assert((public.list_review_proposals('ai-ml')->>'total')::integer=0,'review read cannot cross assigned domains');
select public.test_assert((public.list_review_proposals('cp-dsa')->>'total')::integer=2,'assigned mentor can read pending proposals');
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
select public.test_assert(jsonb_array_length(public.get_admin_overview()->'audit_logs')>0,'admin can inspect audit records');
reset role;

set role service_role;
delete from public.domain_mentors where user_id='00000000-0000-0000-0000-000000000004';
select public.review_proposal('00000000-0000-0000-0000-000000000001',(select id from public.projects where github_repo_id=2004),'approved','');
update public.projects set approved_at='2026-02-01' where github_repo_id in (2003,2004);
update public.camp_settings set starts_at='2026-01-02',ends_at='2027-01-01';
delete from public.pull_requests;
insert into public.pull_requests(project_id,github_repo_id,pr_number,github_user_id,author_login,title,html_url,merged_at)
select p.id,p.github_repo_id,v.n,v.author,v.login,'Verified merge','https://github.com/owner/project/pull/'||v.n,v.merged::timestamptz
from (values
 (2003,1,1003,'builder-3','2026-03-01'),(2003,2,1003,'builder-3','2026-03-02'),
 (2003,3,1004,'old-builder-4','2026-03-01'),(2003,4,1004,'old-builder-4','2026-03-02'),
 (2003,5,1005,'builder-5','2026-03-01'),(2004,1,1005,'builder-5','2026-03-01'),
 (2003,6,9999,'not-registered','2026-03-01'),(2003,7,9999,'not-registered','2026-03-02'),(2003,8,9999,'not-registered','2026-03-03'),
 (2003,9,1008,'automation[bot]','2026-03-01'),(2003,10,1006,'builder-6','2026-01-03'),
 (2003,11,1006,'builder-6','2027-02-01'),(2005,1,1007,'builder-7','2026-03-01')) v(repo,n,author,login,merged)
join public.projects p on p.github_repo_id=v.repo;
reset role;
set role anon;
select public.test_assert((public.get_leaderboard('web-dev')->>'total')::integer=3,'only registered people with eligible merges are ranked');
select public.test_assert(public.get_leaderboard('web-dev')->'items'->0->>'rank'='1' and public.get_leaderboard('web-dev')->'items'->1->>'rank'='1' and public.get_leaderboard('web-dev')->'items'->2->>'rank'='3','ties use competition rank');
select public.test_assert(public.get_leaderboard('web-dev','builder-5')->'items'->0->>'rank'='3','search preserves rank calculated before filtering');
select public.test_assert(public.get_leaderboard('web-dev','',2,1)->'items'->0->>'username'='builder-4','ties have stable username ordering across pages');
select public.test_assert(public.get_leaderboard('web-dev','builder-5')->'items'->0->>'global_projects_count'='2','domain view keeps whole-camp badge totals');
select public.test_assert(public.get_contributor('builder-3')->'summary'->>'merged_prs'='2','own-project merges count');
select public.test_assert(public.get_contributor('builder-4')->'summary'->>'merged_prs'='2','numeric identity handles an older author login');
select public.test_assert(public.get_contributor('not-registered')->>'registered'='false','unregistered authors retain public contribution history');
select public.test_assert((public.list_projects()->>'total')::integer=2,'directory returns approved projects only');
select public.test_assert(jsonb_array_length(public.list_projects(null,'',null,1,1)->'items')=1,'directory pagination is server bounded');
select public.test_assert((public.get_home_summary()->'stats'->>'merged_prs')::integer=9,'home aggregates include unregistered human credit, exclude bots and invalid dates');
select public.test_expect_error($cmd$select * from public.sync_runs$cmd$,'permission denied');
reset role;

-- Credit captured before registration attaches automatically to the verified numeric identity.
insert into auth.users(id) values('00000000-0000-0000-0000-000000000010');
insert into auth.identities(user_id,provider_id,provider,identity_data) values('00000000-0000-0000-0000-000000000010','9999','github','{"sub":"9999","user_name":"joined-later"}');
update public.profiles set username='renamed-builder' where github_id=1004;
set role anon;
select public.test_assert(public.get_leaderboard()->'items'->0->>'username'='joined-later','registration immediately attaches earlier verified credit');
select public.test_assert(public.get_contributor('renamed-builder')->'summary'->>'merged_prs'='2','renaming an account keeps numeric identity credit');
reset role;
set role service_role;
select public.save_repository_metadata((select id from public.projects where github_repo_id=2003),'{"id":2003,"private":false,"owner":{"id":1003},"stargazers_count":0,"has_issues":true}',0,'2026-03-01');
select public.test_assert((select stars_count=0 and open_issues_count=0 from public.projects where github_repo_id=2003),'real zero metadata is preserved');
select public.save_repository_metadata((select id from public.projects where github_repo_id=2003),'{"id":2003,"private":false,"owner":{"id":1003},"stargazers_count":2,"has_issues":false}',null,'2026-03-02');
select public.test_assert((select open_issues_count is null and not has_issues from public.projects where github_repo_id=2003),'disabled tracker differs from zero issues');
select public.test_expect_error($cmd$select public.save_repository_metadata((select id from public.projects where github_repo_id=2003),'{"id":2003,"private":false,"owner":{"id":9999},"stargazers_count":50,"has_issues":true}',1,now())$cmd$,'identity or visibility');
update public.projects set metadata_sync_error='Rate limited' where github_repo_id=2003;
select public.test_assert((select stars_count=2 and metadata_synced_at='2026-03-02' from public.projects where github_repo_id=2003),'a failed refresh retains last good snapshot');
update public.camp_sync_status set last_complete_sync_at='2026-03-01',last_run_at='2026-03-02';
update public.projects set last_synced_at='2026-03-03' where github_repo_id=2003;
reset role;
set role anon;
select public.test_assert((public.get_sync_health()->>'last_complete_sync_at')::timestamptz='2026-03-01','public freshness represents a complete run, not newest individual project');
select public.test_assert(public.get_sync_health()->>'metadata_failed_projects'='1','public health summarizes failures without exposing privileged logs');
reset role;
set role service_role;
insert into public.sync_runs(id,started_at) values('00000000-0000-0000-0000-000000000099','2026-03-01');
select public.test_assert(not public.finish_sync_run('00000000-0000-0000-0000-000000000099','2026-03-01','2026-01-02','2027-01-01',2,0),'a missing project snapshot prevents a complete-run claim');
select public.test_assert((select last_complete_sync_at='2026-03-01' from public.camp_sync_status),'partial run retains previous complete-run time');
update public.projects set last_synced_at='2026-03-03',metadata_synced_at='2026-03-03',last_sync_error=null,metadata_sync_error=null where status='approved';
select public.test_assert(public.finish_sync_run('00000000-0000-0000-0000-000000000099','2026-03-01','2026-01-02','2027-01-01',2,0),'all successful project stages finalize a complete run');
select public.test_assert(not public.finish_sync_run('00000000-0000-0000-0000-000000000099','2026-03-01','2026-01-01','2027-01-01',2,0),'an obsolete camp window cannot finalize a complete run');
update public.camp_settings set starts_at='2026-01-03';
select public.test_assert((select last_complete_sync_at is null from public.camp_sync_status),'camp-window changes invalidate public freshness');
select public.test_assert(not exists(select 1 from public.projects where status='approved' and last_synced_at is not null),'direct organizer date edits also reset PR checkpoints');

-- Mentor exclusion (both domain_mentors and user_roles mentor-only) + PR quality scoring verification
insert into public.user_roles(user_id, role) values('00000000-0000-0000-0000-000000000007', 'mentor');
insert into public.pull_requests(project_id,github_repo_id,pr_number,github_user_id,author_login,title,html_url,merged_at)
values
  ((select id from public.projects where github_repo_id=2003),2003,91,1002,'builder-2','Mentor PR','https://github.com/owner/project/pull/91','2026-03-04'),
  ((select id from public.projects where github_repo_id=2003),2003,92,1001,'builder-1','Admin PR','https://github.com/owner/project/pull/92','2026-03-04'),
  ((select id from public.projects where github_repo_id=2003),2003,93,1007,'builder-7','Role-mentor PR','https://github.com/owner/project/pull/93','2026-03-04');
reset role;
set role anon;
select public.test_assert(
  not exists(select 1 from jsonb_array_elements(public.get_leaderboard('web-dev')->'items') el where el->>'username' in ('builder-2','builder-7')),
  'mentors (both domain_mentors and user_roles) are excluded from public leaderboard even for anon'
);
select public.test_assert(
  exists(select 1 from jsonb_array_elements(public.get_leaderboard('web-dev')->'items') el where el->>'username'='builder-1'),
  'non-mentor admins are not excluded when only mentors are filtered'
);
select public.test_assert((public.get_contributor('builder-2')->'summary'->>'merged_prs')::integer=1,'mentor activity still tracks on personal contributor profile');
reset role;
set role service_role;
select public.test_expect_error(
  $cmd$select public.score_pull_request('00000000-0000-0000-0000-000000000003',(select id from public.pull_requests where github_repo_id=2003 and pr_number=5),8,'Nice')$cmd$,
  'mentor or administrator'
);
select public.test_expect_error(
  $cmd$select public.score_pull_request('00000000-0000-0000-0000-000000000002',(select id from public.pull_requests where github_repo_id=2004 and pr_number=1),8,'Nice')$cmd$,
  'mentor or administrator'
);
select public.test_expect_error(
  $cmd$select public.score_pull_request('00000000-0000-0000-0000-000000000002',(select id from public.pull_requests where github_repo_id=2003 and pr_number=91),8,'Self')$cmd$,
  'own pull requests'
);
select public.test_expect_error(
  $cmd$select public.score_pull_request('00000000-0000-0000-0000-000000000002',(select id from public.pull_requests where github_repo_id=2003 and pr_number=5),11,'Too high')$cmd$,
  'between 0 and 10'
);
select public.score_pull_request(
  '00000000-0000-0000-0000-000000000002',
  (select id from public.pull_requests where github_repo_id=2003 and pr_number=5),
  10,
  'Clean modular architecture and tests.'
);
reset role;
set role anon;
select public.test_assert(
  public.get_leaderboard('web-dev')->'items'->0->>'username'='builder-5'
  and (public.get_leaderboard('web-dev')->'items'->0->>'quality_score')::integer=10,
  'scored high-quality PR ranks ahead of unscored higher-volume PRs'
);
reset role;
set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
select public.test_assert(
  jsonb_array_length(public.get_my_dashboard()->'mentor_merged_prs')>=1,
  'mentor dashboard exposes merged PRs to score'
);
reset role;

-- Microsoft Learn & Google Drive screenshot resource progress + certificate verification
set role service_role;
select public.test_expect_error(
  $cmd$select public.upsert_resource_progress('00000000-0000-0000-0000-000000000003','basic','completed','https://evil.example.com/transcript')$cmd$,
  'Google Drive file URL'
);
select public.test_expect_error(
  $cmd$select public.upsert_resource_progress('00000000-0000-0000-0000-000000000003','basic','completed','')$cmd$,
  'before marking completed'
);
select public.upsert_resource_progress(
  '00000000-0000-0000-0000-000000000003',
  'basic',
  'completed',
  'https://learn.microsoft.com/en-us/users/builder-3/transcript/7ozqeb6q9l9965x'
);
select public.upsert_resource_progress(
  '00000000-0000-0000-0000-000000000003',
  'ai-ml',
  'completed',
  'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view?usp=sharing'
);
select public.test_expect_error(
  $cmd$select public.verify_resource_progress('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000003','basic',true)$cmd$,
  'Mentor or administrator'
);
select public.test_expect_error(
  $cmd$select public.verify_resource_progress('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002','basic',true)$cmd$,
  'own resource completion'
);
select public.verify_resource_progress(
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000003',
  'basic',
  true,
  ''
);
select public.verify_resource_progress(
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000003',
  'ai-ml',
  false,
  'Please include your profile email popup in the screenshot.'
);
reset role;
set role anon;
select public.test_expect_error(
  $cmd$select count(*) from public.resource_progress$cmd$,
  'permission denied'
);
select public.test_assert(
  (public.get_contributor('builder-3')->'resource_progress'->0->>'verified')::boolean=true
  and (public.get_contributor('builder-3')->'resource_progress'->0->>'transcript_url') like 'https://learn.microsoft.com/%',
  'public contributor profile exposes verified Microsoft Learn transcript URL for sharing'
);
select public.test_assert(
  (public.get_contributor('builder-3')->'resource_progress'->1->>'transcript_url')=''
  and (public.get_contributor('builder-3')->'resource_progress'->1->>'has_proof')::boolean=true,
  'public contributor profile keeps Google Drive screenshot URL private while indicating proof was submitted'
);
reset role;
set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000003';
select public.test_assert(
  (public.get_my_dashboard()->'resource_progress'->1->>'transcript_url') like 'https://drive.google.com/%'
  and (public.get_my_dashboard()->'resource_progress'->1->>'status')='in_progress'
  and (public.get_my_dashboard()->'resource_progress'->1->>'review_note') like '%profile email popup%',
  'contributor sees their own private Drive screenshot URL and organizer review note in dashboard'
);
reset role;
set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
select public.test_assert(
  jsonb_array_length(public.get_admin_overview()->'resource_submissions')=2,
  'admin overview exposes submitted Microsoft Learn & Drive screenshot progress for verification'
);
reset role;

rollback;
select 'Read model rankings, scopes, snapshots, pagination, and privacy passed.';
