begin;
insert into recruiter_private.voice_worker(token_hash) values (sha256(convert_to(repeat('a',64), 'UTF8')));
create temp table live_stage_fixture (name text primary key, data jsonb);
grant select, insert on live_stage_fixture to authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true) as live_owner \gset
insert into public.interviews(interview_id, "jobPosition", "jobDescription", duration,type,"questionList")
 values ('22000000-0000-4000-8000-000000000095','Synthetic Stage 5','Verify queue monitoring.',
  '15 Min','["Technical"]','[{"question":"How did you verify alert delivery?"}]');
insert into live_stage_fixture values ('invite',public.issue_interview_invitation('22000000-0000-4000-8000-000000000095'));
insert into live_stage_fixture values ('other',public.issue_interview_invitation('22000000-0000-4000-8000-000000000095'));
reset role;

do $$
declare
  interview constant uuid := '22000000-0000-4000-8000-000000000095';
  org constant uuid := '33000000-0000-4000-8000-000000000001';
  assistant constant uuid := '33000000-0000-4000-8000-000000000002';
  call_id constant uuid := '33000000-0000-4000-8000-000000000003';
  invitation uuid; session_key text; other_session text; reserved uuid; a public.voice_attempts;
  turn_id uuid; claim uuid; ms bigint; draft jsonb; answer constant text := 'I compared alert timestamps for the test.';
  worker constant text := repeat('a',64);
begin
  select (data->>'id')::uuid into invitation from live_stage_fixture where name='invite';
  session_key := public.redeem_interview_invitation(interview,(select data->>'token' from live_stage_fixture where name='invite'))->>'session';
  other_session := public.redeem_interview_invitation(interview,(select data->>'token' from live_stage_fixture where name='other'))->>'session';
  perform pg_temp.check_it(public.voice_live_attempt(worker,interview,session_key,invitation,'reserve',org,assistant)->>'status'='none',
    'cannot reserve without recorded live consent');
  perform pg_temp.check_it(public.voice_live_attempt(worker,interview,other_session,invitation,'create',org,assistant)->>'status'='denied',
    'a different candidate session cannot enroll the armed invitation');
  perform pg_temp.check_it(public.voice_live_attempt(repeat('0',64),interview,session_key,invitation,'create',org,assistant)->>'status'='denied',
    'the candidate cannot use the live worker functions without the worker secret');
  perform pg_temp.check_it(public.voice_live_attempt(worker,interview,session_key,invitation,'create',org,assistant)->>'status'='ok',
    'live attempt created using the approved snapshot');
  select * into a from public.voice_attempts where invitation_id=invitation;
  perform pg_temp.check_it(a.review_required and a.duration_seconds=120 and a.provider_call_id is null
    and a.approved_questions->0->>'question'='How did you verify alert delivery?', '120 second live attempt requires recruiter review');
  reserved := (public.voice_live_attempt(worker,interview,session_key,invitation,'reserve',org,assistant)->>'reservation')::uuid;
  perform pg_temp.check_it(reserved is not null and public.voice_live_attempt(worker,interview,session_key,invitation,'reserve',org,assistant)->>'status'='conflict',
    'only one reservation can dispatch a paid call');
  perform pg_temp.check_it(public.voice_live_attempt(worker,interview,session_key,invitation,'bind',org,assistant,org,call_id)->>'status'='conflict',
    'an invalid reservation cannot bind a call');
  perform pg_temp.check_it(public.voice_live_attempt(worker,interview,session_key,invitation,'bind',org,assistant,reserved,call_id)->>'status'='bound',
    'the provider call ID is bound through its server reservation');
  perform pg_temp.check_it(public.voice_live_bound(worker,call_id,org,assistant)
    and not public.voice_live_bound(worker,call_id,org,org), 'callback identity includes assistant and organization');

  ms := floor(extract(epoch from clock_timestamp())*1000)::bigint;
  perform public.voice_event(worker,call_id::text,'start',ms);
  perform public.voice_event(worker,call_id::text,'turn',ms,jsonb_build_object('role','user','text',answer));
  select id into turn_id from recruiter_private.voice_turns where attempt_id=a.id;
  perform public.voice_event(worker,call_id::text,'end',ms);
  perform pg_temp.check_it(public.voice_live_jobs(worker,invitation,call_id,true)->>'status'='recover'
    and public.voice_live_jobs(worker,invitation,call_id,true)->>'status'='waiting', 'provider report recovery is rate bounded');
  perform public.voice_event(worker,call_id::text,'report',ms,jsonb_build_array(jsonb_build_object('role','user','text',answer,'ms',ms)));
  perform pg_temp.check_it(public.voice_event(worker,call_id::text,'turn',ms,jsonb_build_object('role','user','text','Late replacement'))->>'status'='ignored'
    and (select id=turn_id and report_position=1 from recruiter_private.voice_turns where attempt_id=a.id),
    'late packets cannot replace stable canonical evidence');
  claim := (public.voice_finish(worker,call_id::text,'claim')->>'claim')::uuid;
  draft := jsonb_build_object('observations', jsonb_build_array(jsonb_build_object('turn',1,'turnId',turn_id,'quote',answer)));
  begin
    perform public.voice_finish(worker,call_id::text,'publish',claim,draft);
    raise exception 'Live report published before recruiter approval';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.check_it((select count(*)=0 from public.interview_results where voice_attempt_id=a.id),
    'database prevents live publication without a recruiter decision');
  update public.candidate_invitations set revoked_at=clock_timestamp() where id=invitation;
  perform pg_temp.check_it(not public.voice_live_bound(worker,call_id,org,assistant), 'revocation closes callback access');
end $$;
rollback;
