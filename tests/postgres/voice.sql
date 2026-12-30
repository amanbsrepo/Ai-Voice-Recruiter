begin;

create temp table voice_fixture (key text primary key, data jsonb);
grant select, insert on voice_fixture to authenticated, anon;

insert into recruiter_private.voice_worker(token_hash) values (sha256(convert_to(repeat('a',64), 'UTF8')));
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true) as voice_owner \gset
insert into public.interviews(interview_id, "jobPosition", "jobDescription", duration, type, "questionList")
values ('20000000-0000-4000-8000-000000000095','Synthetic Voice Test','Test interview conservation.','5 Min',
  '["Technical"]','[{"question":"How did you test your change?"},{"question":"How did you test your change!"},{"question":"What would you clarify?"}]');
insert into voice_fixture values ('invite', public.issue_interview_invitation('20000000-0000-4000-8000-000000000095'));
insert into voice_fixture values ('invite2', public.issue_interview_invitation('20000000-0000-4000-8000-000000000095'));
reset role;
set local role anon;
insert into voice_fixture select 'session', public.redeem_interview_invitation('20000000-0000-4000-8000-000000000095',data->>'token')
  from voice_fixture where key='invite';
insert into voice_fixture select 'session2', public.redeem_interview_invitation('20000000-0000-4000-8000-000000000095',data->>'token')
  from voice_fixture where key='invite2';
select pg_temp.check_it(public.voice_candidate('20000000-0000-4000-8000-000000000095',repeat('0',64))->>'status'='denied','voice requires a session');
select pg_temp.check_it(public.voice_candidate('20000000-0000-4000-8000-000000000095',(select data->>'session' from voice_fixture where key='session'))->>'status'
  ='none','candidate consent required');
insert into voice_fixture select 'attempt', public.voice_candidate('20000000-0000-4000-8000-000000000095',data->>'session',true)
  from voice_fixture where key='session';
select pg_temp.check_it((select data#>>'{attempt,totalQuestions}' from voice_fixture where key='attempt')='2','duplicate questions are removed');
select pg_temp.check_it(public.voice_candidate('20000000-0000-4000-8000-000000000095',
  (select data->>'session' from voice_fixture where key='session2'))->>'status'='none','another invitation cannot read the attempt');
select pg_temp.denied('select id from public.voice_attempts');
select pg_temp.denied('select body from recruiter_private.voice_turns');
reset role;

do $$
declare a public.voice_attempts; b public.voice_attempts; ms bigint; v jsonb; t uuid; s text;
begin
  select * into a from public.voice_attempts where interview_id='20000000-0000-4000-8000-000000000095';
  s := (select data->>'session' from voice_fixture where key='session2');
  perform public.voice_candidate(a.interview_id,s,true);
  select * into b from public.voice_attempts where interview_id=a.interview_id and id<>a.id;
  ms := floor(extract(epoch from clock_timestamp())*1000)::bigint;
  perform pg_temp.check_it(public.voice_event(repeat('0',64),a.provider_call_id,'start',ms)->>'status'='denied','worker authentication');
  perform pg_temp.check_it(public.voice_event(repeat('a',64),a.provider_call_id,'start',ms)->>'status'='accepted','attempt activated');
  perform pg_temp.check_it(public.voice_event(repeat('a',64),a.provider_call_id,'start',ms)->>'status'='ignored','start replay');
  perform public.voice_event(repeat('a',64),a.provider_call_id,'partial',ms,'{"role":"user","text":"incomplete"}');
  perform public.voice_event(repeat('a',64),a.provider_call_id,'turn',ms,'{"role":"user","text":"I tested a synthetic project."}');
  perform public.voice_event(repeat('a',64),a.provider_call_id,'turn',ms,'{"role":"user","text":"I tested a synthetic project."}');
  perform pg_temp.check_it((select count(*)=1 from recruiter_private.voice_turns where attempt_id=a.id),'partial and duplicate excluded');
  select id into t from recruiter_private.voice_turns where attempt_id=a.id;
  v := public.voice_context(repeat('a',64),a.provider_call_id);
  perform pg_temp.check_it(public.voice_progress(repeat('a',64),a.provider_call_id,'same-question','follow_up',1,
    (v->>'revision')::integer,t,'How did you test your change!')->>'status'='repeated_question',
    'follow-up cannot reissue an approved question');
  update public.voice_attempts set started_at=clock_timestamp()-interval '301 seconds' where id=a.id;
  perform pg_temp.check_it(public.voice_progress(repeat('a',64),a.provider_call_id,'tool','advance',1,2,t)->>'status'='inactive','time budget');
  update public.voice_attempts set started_at=clock_timestamp() where id=a.id;
  perform public.voice_event(repeat('a',64),a.provider_call_id,'end',ms);
  perform public.voice_event(repeat('a',64),a.provider_call_id,'report',ms,
    jsonb_build_array(jsonb_build_object('role','user','text','I tested a synthetic project.','ms',ms)));
  perform pg_temp.check_it((select id=t and report_position=1 from recruiter_private.voice_turns where attempt_id=a.id),'report preserves matching turn identifier');
  v := public.voice_finish(repeat('a',64),a.provider_call_id,'claim');
  perform pg_temp.check_it(v->>'status'='ok','first finalization lease granted');
  perform pg_temp.check_it(public.voice_finish(repeat('a',64),a.provider_call_id,'claim')->>'status'='busy','concurrent finalization lease denied');
  perform pg_temp.check_it(public.voice_finish(repeat('a',64),a.provider_call_id,'publish',(v->>'claim')::uuid,
    jsonb_build_object('observations',jsonb_build_array(jsonb_build_object('turn',1,'turnId',t,'quote','Fake citation.'))))->>'status'='invalid_report',
    'fabricated quote denied in database');
  perform pg_temp.check_it(public.voice_finish(repeat('a',64),a.provider_call_id,'publish',(v->>'claim')::uuid,
    jsonb_build_object('observations',jsonb_build_array(jsonb_build_object('turn',1,'turnId',t,'quote','a synthetic project'))))->>'status'='completed',
    'verified observation published');
  perform pg_temp.check_it(public.voice_finish(repeat('a',64),a.provider_call_id,'claim')->>'status'='completed','completed replay');
  perform pg_temp.check_it((select count(*)=1 from public.interview_results where voice_attempt_id=a.id),'unique published report');
  perform public.voice_event(repeat('a',64),b.provider_call_id,'end',ms);
  update public.voice_attempts set ended_at=clock_timestamp()-interval '31 seconds' where id=b.id;
  perform pg_temp.check_it(public.voice_candidate(b.interview_id,s)#>>'{attempt,status}'='incomplete','missing report expires incomplete');
  update public.candidate_invitations set redeemed_at=clock_timestamp()-interval '1 hour',
    session_expires_at=clock_timestamp()-interval '59 minutes'
    where id=b.invitation_id;
  perform pg_temp.check_it(public.voice_candidate(b.interview_id,s)->>'status'='denied','expired sessions cannot reenter');
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true) as foreign_recruiter \gset
select pg_temp.check_it((select count(id)=0 from public.voice_attempts where interview_id='20000000-0000-4000-8000-000000000095'),'other recruiter attempts hidden');
select pg_temp.check_it((select count(id)=0 from public.interview_results where interview_id='20000000-0000-4000-8000-000000000095'),'other recruiter observations hidden');
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true) as owner_recruiter \gset
select pg_temp.check_it((select count(id)=2 from public.voice_attempts where interview_id='20000000-0000-4000-8000-000000000095'),'owner attempt access');
select pg_temp.denied('select provider_call_id from public.voice_attempts');
select pg_temp.denied('select body from recruiter_private.voice_turns');
reset role;
update public.voice_attempts set created_at=clock_timestamp()-interval '8 days' where status='completed'
  and interview_id='20000000-0000-4000-8000-000000000095';
set local role authenticated;
select pg_temp.check_it((select count(id)=0 from public.interview_results where interview_id='20000000-0000-4000-8000-000000000095'),
  'retention hides expired recruiter reports');
reset role;
select recruiter_private.purge_voice_data();
select pg_temp.check_it((select count(*)=0 from recruiter_private.voice_turns
  where attempt_id in (select id from public.voice_attempts where interview_id='20000000-0000-4000-8000-000000000095')),
  'retention purge removes raw source text');
rollback;
