create function public.test_assert(condition boolean, message text) returns void language plpgsql as $$ begin if condition is distinct from true then raise exception 'Assertion failed: %', message; end if; end $$;
create function public.test_expect_error(command text, fragment text) returns void language plpgsql as $$
begin
  begin execute command;
  exception when others then
    if position(fragment in sqlerrm) > 0 then return; end if;
    raise exception 'Wrong error. Expected %, got %', fragment, sqlerrm;
  end;
  raise exception 'Expected command to fail: %', fragment;
end $$;
grant execute on function public.test_assert(boolean,text), public.test_expect_error(text,text) to anon, authenticated, service_role;

do $$ begin
  for n in 1..8 loop
    insert into auth.users(id) values (('00000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid);
    insert into auth.identities(user_id,provider_id,provider,identity_data)
      values(('00000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid, (1000+n)::text, 'github', jsonb_build_object('sub',(1000+n)::text,'user_name','builder-'||n,'name','Builder '||n));
  end loop;
end $$;
select public.test_assert((select count(*) from public.profiles)=8, 'verified GitHub identities create profiles');
update auth.users set raw_user_meta_data='{"provider_id":"1001","role":"admin"}' where id='00000000-0000-0000-0000-000000000003';
select public.test_assert((select github_id from public.profiles where id='00000000-0000-0000-0000-000000000003')=1003, 'editable auth metadata cannot replace a provider identity');
insert into public.user_roles values ('00000000-0000-0000-0000-000000000001','admin'), ('00000000-0000-0000-0000-000000000002','mentor');
insert into public.domain_mentors values ('00000000-0000-0000-0000-000000000002','web-dev'),('00000000-0000-0000-0000-000000000002','game-dev');
update public.camp_settings set starts_at='2026-01-01',ends_at=null,registration_open=true;
update public.domains set capacity=1 where id in ('web-dev','game-dev');

set role service_role;
do $$ declare owner uuid; domain text; begin
  for n in 3..8 loop
    owner := ('00000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid;
    domain := case when n in (5,6) then 'game-dev' when n=4 then 'ai-ml' else 'web-dev' end;
    perform public.submit_proposal(owner,
      jsonb_build_object('title','Project '||n,'description','A useful open source project with a detailed description and a welcoming contribution guide.','domain_id',domain,'tech_stack',jsonb_build_array('TypeScript'),'help_needed','Testing and documentation','deployment_url',''),
      jsonb_build_object('id',2000+n,'private',false,'name','project-'||n,'html_url','https://github.com/builder-'||n||'/project-'||n,'owner',jsonb_build_object('id',1000+n,'login','builder-'||n,'type','User')));
  end loop;
end $$;
select public.test_assert((select count(*) from public.projects where status='approved')=0, 'pending proposals do not occupy slots');
select public.test_expect_error($cmd$select public.review_proposal('00000000-0000-0000-0000-000000000003',(select id from public.projects where github_repo_id=2003),'approved','')$cmd$, 'not assigned');
select public.test_expect_error($cmd$select public.review_proposal('00000000-0000-0000-0000-000000000002',(select id from public.projects where github_repo_id=2004),'approved','')$cmd$, 'not assigned');
select public.test_expect_error($cmd$select public.review_proposal('00000000-0000-0000-0000-000000000002',(select id from public.projects where github_repo_id=2003),'changes_requested','')$cmd$, 'Add feedback');
select public.review_proposal('00000000-0000-0000-0000-000000000002',(select id from public.projects where github_repo_id=2003),'approved','A clear and useful project.');
select public.test_expect_error($cmd$select public.review_proposal('00000000-0000-0000-0000-000000000002',(select id from public.projects where github_repo_id=2007),'approved','')$cmd$, 'domain is full');
select public.test_expect_error($cmd$select public.set_domain_capacity('00000000-0000-0000-0000-000000000001','web-dev',0)$cmd$, 'below approved');
select public.review_proposal('00000000-0000-0000-0000-000000000001',(select id from public.projects where github_repo_id=2004),'changes_requested','Add clearer beginner tasks.');
reset role;

set role anon;
select public.test_assert((select count(*) from public.projects)=1, 'visitors see only approved projects');
select public.test_assert((select count(*) from public.project_reviews)=0, 'visitors cannot read proposal feedback');
select public.test_assert((select count(*) from public.user_roles)=0, 'visitors cannot read private roles');
reset role;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000004';
select public.test_assert((select count(*) from public.projects)=2, 'owner sees own unapproved proposal and public projects');
select public.test_assert((select count(*) from public.project_reviews)=1, 'owner sees feedback on own proposal');
select public.test_expect_error($cmd$update public.user_roles set role='admin'$cmd$, 'permission denied');
select public.test_expect_error($cmd$update public.profiles set github_id=1001 where id='00000000-0000-0000-0000-000000000004'$cmd$, 'permission denied');
select public.test_expect_error($cmd$update public.projects set status='approved'$cmd$, 'permission denied');
select public.test_expect_error($cmd$insert into public.pull_requests(project_id,github_repo_id,pr_number,github_user_id,author_login,title,html_url,merged_at) select id,github_repo_id,10,1004,'builder-4','Forged PR','https://github.com/test/test/pull/10',now() from public.projects limit 1$cmd$, 'permission denied');
select public.test_expect_error($cmd$select public.review_proposal('00000000-0000-0000-0000-000000000001',(select id from public.projects where github_repo_id=2004),'approved','')$cmd$, 'permission denied');
select public.test_expect_error($cmd$select public.set_domain_capacity('00000000-0000-0000-0000-000000000001','web-dev',100)$cmd$, 'permission denied');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select public.test_assert(not exists(select 1 from public.projects where github_repo_id=2004), 'mentor cannot see unapproved proposals outside assigned domains');
reset role;

set role service_role;
select public.test_expect_error($cmd$select public.submit_proposal('00000000-0000-0000-0000-000000000003','{"title":"A second project","description":"A useful open source project with a detailed description and a welcoming contribution guide.","domain_id":"web-dev","tech_stack":[],"help_needed":"Testing"}','{"id":9999,"private":false,"name":"another","html_url":"https://github.com/builder-3/another","owner":{"id":1003,"login":"builder-3","type":"User"}}')$cmd$, 'one_active_project_per_owner');
select public.test_expect_error($cmd$select public.submit_proposal('00000000-0000-0000-0000-000000000004','{}','{"private":false,"owner":{"id":1001,"type":"User"}}')$cmd$, 'owned by your personal');
select public.submit_proposal('00000000-0000-0000-0000-000000000004',
  jsonb_build_object('id',(select id from public.projects where github_repo_id=2004),'title','Updated AI project','description','A useful open source project with a detailed description and a welcoming contribution guide.','domain_id','ai-ml','tech_stack',jsonb_build_array('Python'),'help_needed','Clear beginner documentation'),
  '{"id":2004,"private":false,"name":"project-4","html_url":"https://github.com/builder-4/project-4","owner":{"id":1004,"login":"builder-4","type":"User"}}');
select public.test_assert((select status from public.projects where github_repo_id=2004)='pending', 'changes can be resubmitted');
insert into public.pull_requests(project_id,github_repo_id,pr_number,github_user_id,author_login,title,html_url,merged_at)
  select id,github_repo_id,1,1004,'builder-4','A real merge','https://github.com/builder-3/project-3/pull/1',now()+interval '1 second' from public.projects where github_repo_id=2003;
insert into public.pull_requests(project_id,github_repo_id,pr_number,github_user_id,author_login,title,html_url,merged_at)
  select id,github_repo_id,1,1004,'builder-4','A real merge','https://github.com/builder-3/project-3/pull/1',now()+interval '1 second' from public.projects where github_repo_id=2003
  on conflict(github_repo_id,pr_number) do update set title=excluded.title;
insert into public.pull_requests(project_id,github_repo_id,pr_number,github_user_id,author_login,title,html_url,merged_at)
  select id,github_repo_id,2,1004,'builder-4','Before approval','https://github.com/builder-3/project-3/pull/2','2025-01-01' from public.projects where github_repo_id=2003;
select public.test_assert((select count(*) from public.pull_requests where pr_number=1)=1, 'replayed sync records do not duplicate a contribution');
reset role;
set role anon;
select public.test_assert((select count(*) from public.pull_requests)=1, 'merges outside the camp period or before approval are not public contribution credit');
reset role;
select public.test_assert((select count(*) from public.audit_logs)>5, 'important operations create audit records');
set role service_role;
select public.test_assert(public.complete_repository_sync((select id from public.projects where github_repo_id=2003),now(),'2026-01-01',null,
  '{"id":2003,"name":"project-3","html_url":"https://github.com/builder-3/project-3","owner":{"id":1003,"login":"builder-3"}}'), 'a complete sync commits its checkpoint');
select public.change_camp_settings('00000000-0000-0000-0000-000000000001','{"starts_at":"2026-01-02T00:00:00Z","ends_at":null,"registration_open":true}');
select public.test_assert((select last_synced_at is null from public.projects where github_repo_id=2003), 'camp-window edits reset checkpoints for backfill');
select public.test_assert(not public.complete_repository_sync((select id from public.projects where github_repo_id=2003),now(),'2026-01-01',null,
  '{"id":2003,"name":"project-3","html_url":"https://github.com/builder-3/project-3","owner":{"id":1003,"login":"builder-3"}}'), 'an older in-flight sync cannot overwrite the backfill reset');
insert into public.domain_mentors values('00000000-0000-0000-0000-000000000004','ai-ml');
select public.test_expect_error($cmd$select public.review_proposal('00000000-0000-0000-0000-000000000004',(select id from public.projects where github_repo_id=2004),'approved','')$cmd$, 'review your own');
do $$ begin for n in 1..30 loop perform public.check_api_rate_limit('00000000-0000-0000-0000-000000000008'); end loop; end $$;
select public.test_expect_error($cmd$select public.check_api_rate_limit('00000000-0000-0000-0000-000000000008')$cmd$, 'Too many requests');
reset role;
select 'Permission, workflow, identity, capacity, and contribution assertions passed.' as result;
