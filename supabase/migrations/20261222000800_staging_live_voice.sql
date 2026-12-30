begin;

alter table public.voice_attempts
  alter column provider_call_id drop not null,
  drop constraint voice_attempts_duration_seconds_check,
  drop constraint voice_attempts_consent_version_check,
  add column provider_org_id uuid,
  add column provider_assistant_id uuid,
  add column start_reservation uuid,
  add column recovery_reads smallint not null default 0 check (recovery_reads between 0 and 3),
  add column last_recovery_at timestamptz,
  add constraint voice_attempt_mode check (
    (consent_version='synthetic-voice-v1' and provider_call_id is not null and
      provider_org_id is null and provider_assistant_id is null and start_reservation is null and
      duration_seconds between 300 and 3600)
    or
    (consent_version='staging-live-voice-v1' and provider_org_id is not null and provider_assistant_id is not null and
      review_required and duration_seconds=120 and (provider_call_id is null or start_reservation is not null))
  );

create function recruiter_private.staging_voice_worker(p_worker text) returns boolean
language sql stable set search_path='' as $$
  select p_worker ~ '^[a-f0-9]{64}$' and exists (
    select 1 from recruiter_private.voice_worker where token_hash=sha256(convert_to(p_worker,'UTF8'))
  )
$$;

-- Only the invitation deliberately armed for this run can reserve one call.
create function public.voice_live_attempt(
  p_worker text, p_interview uuid, p_session text, p_invitation uuid, p_action text,
  p_org uuid, p_assistant uuid, p_reservation uuid default null, p_call uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare i public.candidate_invitations; a public.voice_attempts; creation jsonb;
begin
  if not coalesce(recruiter_private.staging_voice_worker(p_worker),false) or p_session is null
    or p_session !~ '^[a-f0-9]{64}$' or p_org is null or p_assistant is null then return '{"status":"denied"}'; end if;
  select * into i from public.candidate_invitations
    where id=p_invitation and interview_id=p_interview and session_hash=sha256(convert_to(p_session,'UTF8')) for update;
  if not found or i.revoked_at is not null or least(i.expires_at,i.session_expires_at)<=clock_timestamp()
    then return '{"status":"denied"}'; end if;
  select * into a from public.voice_attempts where invitation_id=i.id for update;
  if a.id is null then
    if p_action<>'create' then return '{"status":"none"}'; end if;
    -- Reuse the existing consent-bound approved-plan snapshot inside this transaction.
    creation:=public.voice_candidate(p_interview,p_session,true);
    if creation->>'status'<>'ok' then return creation; end if;
    update public.voice_attempts set consent_version='staging-live-voice-v1', provider_call_id=null,
      provider_org_id=p_org, provider_assistant_id=p_assistant, duration_seconds=120, review_required=true
      where invitation_id=i.id returning * into a;
  end if;
  if a.consent_version<>'staging-live-voice-v1' or a.provider_org_id is distinct from p_org
    or a.provider_assistant_id is distinct from p_assistant then return '{"status":"conflict"}'; end if;
  if p_action='reserve' then
    if a.status<>'created' or a.start_reservation is not null then return '{"status":"conflict"}'; end if;
    update public.voice_attempts set start_reservation=gen_random_uuid() where id=a.id returning * into a;
    return jsonb_build_object('status','reserved','reservation',a.start_reservation,'durationSeconds',a.duration_seconds);
  elsif p_action='bind' then
    if a.status<>'created' or p_reservation is null or a.start_reservation is distinct from p_reservation or
      a.provider_call_id is not null or p_call is null then return '{"status":"conflict"}'; end if;
    update public.voice_attempts set provider_call_id=p_call::text where id=a.id;
    return '{"status":"bound"}';
  elsif p_action in ('create','read') then
    a:=recruiter_private.voice_expire(a);
    return jsonb_build_object('status','ok','attempt',recruiter_private.voice_candidate_view(a),
      'call',a.provider_call_id,'startReserved',a.start_reservation is not null);
  end if;
  return '{"status":"conflict"}';
end $$;

create function public.voice_live_bound(p_worker text,p_call uuid,p_org uuid,p_assistant uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce(recruiter_private.staging_voice_worker(p_worker),false) and exists (
    select 1 from public.voice_attempts a join public.candidate_invitations i on i.id=a.invitation_id
    where a.consent_version='staging-live-voice-v1' and a.provider_call_id=p_call::text and a.provider_org_id=p_org
      and a.provider_assistant_id=p_assistant and i.revoked_at is null
      and least(i.expires_at,i.session_expires_at)>clock_timestamp()
  )
$$;

-- The accepted report and existing claim are the work queue. Reserve provider reads before dispatch.
create function public.voice_live_jobs(p_worker text,p_invitation uuid,p_call uuid default null,p_recover boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.voice_attempts; i public.candidate_invitations;
begin
  if not coalesce(recruiter_private.staging_voice_worker(p_worker),false) then return '{"status":"denied"}'; end if;
  select * into i from public.candidate_invitations where id=p_invitation for update;
  if not found or i.revoked_at is not null or least(i.expires_at,i.session_expires_at)<=clock_timestamp()
    then return '{"status":"denied"}'; end if;
  select * into a from public.voice_attempts where invitation_id=i.id and consent_version='staging-live-voice-v1'
    and provider_call_id is not null and (p_call is null or provider_call_id=p_call::text) for update;
  if not found then return '{"status":"none"}'; end if;
  a:=recruiter_private.voice_expire(a);
  if a.status not in ('created','active','awaiting_finalization') then return jsonb_build_object('status',a.status); end if;
  if a.report_received then return jsonb_build_object('status','ready','call',a.provider_call_id); end if;
  if not p_recover or a.recovery_reads>=3 or
    coalesce(a.last_recovery_at > clock_timestamp()-interval '5 seconds', false) then return '{"status":"waiting"}'; end if;
  update public.voice_attempts set recovery_reads=recovery_reads+1,last_recovery_at=clock_timestamp() where id=a.id;
  return jsonb_build_object('status','recover','call',a.provider_call_id);
end $$;

revoke all on function recruiter_private.staging_voice_worker(text),
  public.voice_live_attempt(text,uuid,text,uuid,text,uuid,uuid,uuid,uuid),
  public.voice_live_bound(text,uuid,uuid,uuid),public.voice_live_jobs(text,uuid,uuid,boolean)
  from public,anon,authenticated,service_role;
grant execute on function public.voice_live_attempt(text,uuid,text,uuid,text,uuid,uuid,uuid,uuid),
  public.voice_live_bound(text,uuid,uuid,uuid),public.voice_live_jobs(text,uuid,uuid,boolean) to anon;


create or replace function recruiter_private.voice_expire(a public.voice_attempts) returns public.voice_attempts
language plpgsql set search_path = '' as $$
begin
  if a.consent_version='staging-live-voice-v1' then
    if a.status='active' and clock_timestamp() >= a.started_at+make_interval(secs=>a.duration_seconds+30) then
      update public.voice_attempts set status='awaiting_finalization',
        ended_at=a.started_at+make_interval(secs=>a.duration_seconds),revision=revision+1 where id=a.id returning * into a;
    end if;
    if a.status='awaiting_finalization' and not a.report_received and
      clock_timestamp() >= a.ended_at+interval '5 minutes' then
      update public.voice_attempts set status='incomplete',revision=revision+1 where id=a.id returning * into a;
    end if;
    return a;
  end if;
  if (a.status = 'active' and clock_timestamp() >= a.started_at + make_interval(secs => a.duration_seconds + 30))
    or (a.status = 'awaiting_finalization' and not a.report_received and clock_timestamp() >= a.ended_at + interval '30 seconds') then
    update public.voice_attempts set status = case when a.status = 'active' then 'interrupted' else 'incomplete' end,
      ended_at = coalesce(a.ended_at, clock_timestamp()), revision = revision + 1 where id = a.id returning * into a;
  end if;
  return a;
end $$;

create or replace function public.voice_event(p_worker text, p_call text, p_kind text, p_ms bigint, p_payload jsonb default '{}',
  p_revision integer default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.voice_attempts; v_turn record; v_position integer := 0; v_snapshot boolean;
begin
  a := recruiter_private.voice_locked(p_worker,p_call,null,null);
  if a.id is null then return '{"status":"denied"}'; end if;
  if p_ms is null or p_ms < extract(epoch from a.created_at - interval '2 seconds') * 1000
    or p_ms > extract(epoch from clock_timestamp() + interval '5 seconds') * 1000 then return '{"status":"invalid_event"}'; end if;
  if a.status in ('completed','interrupted','incomplete','failed') then return '{"status":"ignored"}'; end if;
  case p_kind
    when 'start' then
      if a.status <> 'created' then return '{"status":"ignored"}'; end if;
      update public.voice_attempts set status='active', started_at=case when a.consent_version='staging-live-voice-v1' then to_timestamp(p_ms/1000.0) else clock_timestamp() end, question_at_ms=p_ms, revision=revision+1 where id=a.id;
    when 'end' then
      if a.status = 'awaiting_finalization' then return '{"status":"ignored"}'; end if;
      update public.voice_attempts set status='awaiting_finalization', ended_at=clock_timestamp(), revision=revision+1 where id=a.id;
    when 'interrupt', 'fail' then
      if a.status not in ('created','active') then return '{"status":"ignored"}'; end if;
      update public.voice_attempts set status=case when p_kind='interrupt' then 'interrupted' else 'failed' end,
        ended_at=clock_timestamp(), revision=revision+1 where id=a.id;
    when 'partial' then return '{"status":"ignored"}';
    when 'turn' then
      if a.status not in ('active','awaiting_finalization') or a.report_received or a.started_at is null
        or p_ms < extract(epoch from a.started_at - interval '2 seconds') * 1000
        or p_ms > extract(epoch from a.started_at + make_interval(secs => a.duration_seconds)) * 1000 then return '{"status":"ignored"}'; end if;
      if (select count(*) >= 120 or coalesce(sum(octet_length(body)),0) + octet_length(p_payload ->> 'text') > 16000
          from recruiter_private.voice_turns where attempt_id=a.id) then return '{"status":"ignored"}'; end if;
      if not recruiter_private.put_voice_turn(a.id,p_ms,p_payload->>'role',p_payload->>'text',null) then return '{"status":"ignored"}'; end if;
      update public.voice_attempts set revision=revision+1 where id=a.id;
    when 'report' then
      if a.report_received then return '{"status":"ignored"}'; end if;
      if p_revision is not null and a.revision<>p_revision then return '{"status":"conflict"}'; end if;
      if jsonb_typeof(p_payload) is distinct from 'array' or jsonb_array_length(p_payload) > 120 then return '{"status":"invalid_event"}'; end if;
      v_snapshot := exists (select 1 from jsonb_array_elements(p_payload) t where t->>'role'='user')
        and (select coalesce(sum(octet_length(t->>'text')),0) <= 16000 from jsonb_array_elements(p_payload) t);
      if v_snapshot then
        for v_turn in select value from jsonb_array_elements(p_payload) loop
          if (v_turn.value->>'ms')::bigint < extract(epoch from a.created_at - interval '2 seconds') * 1000
            or (v_turn.value->>'ms')::bigint > p_ms then return '{"status":"invalid_event"}'; end if;
        end loop;
        for v_turn in select value from jsonb_array_elements(p_payload) loop
          if recruiter_private.put_voice_turn(a.id,(v_turn.value->>'ms')::bigint,v_turn.value->>'role',v_turn.value->>'text',v_position+1) then
            v_position := v_position + 1;
          end if;
        end loop;
        delete from recruiter_private.voice_turns where attempt_id=a.id and report_position is null;
      end if;
      update public.voice_attempts set status=case when v_snapshot then 'awaiting_finalization' else 'incomplete' end,
        report_received=true, ended_at=coalesce(a.ended_at,clock_timestamp()), revision=revision+1 where id=a.id;
    else return '{"status":"invalid_event"}';
  end case;
  return '{"status":"accepted"}';
end $$;

create or replace function public.voice_finish(p_worker text, p_call text, p_action text, p_claim uuid default null, p_report jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.voice_attempts; v_turns jsonb; v_token uuid; v_observation jsonb; v_turn integer;
begin
  a := recruiter_private.voice_locked(p_worker,p_call,null,null);
  if a.id is null then return '{"status":"denied"}'; end if;
  if a.status = 'completed' then return '{"status":"completed"}'; end if;
  if p_action = 'snapshot' and a.status in ('active','awaiting_finalization') and not a.report_received then
    select coalesce(jsonb_agg(jsonb_build_object('role',role,'text',body,'ms',source_ms)
      order by source_ms,received_at,id),'[]') into v_turns from recruiter_private.voice_turns where attempt_id=a.id;
    return jsonb_build_object('status','ok','turns',v_turns,'revision',a.revision);
  end if;
  if a.status<>'awaiting_finalization' or not a.report_received then return jsonb_build_object('status',a.status); end if;
  if p_action='claim' then
    if a.claim_until>clock_timestamp() then return '{"status":"busy"}'; end if;
    v_token := gen_random_uuid();
    update public.voice_attempts set claim_token=v_token, claim_until=clock_timestamp()+interval '60 seconds' where id=a.id;
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'role',role,'text',body) order by report_position),'[]')
      into v_turns from recruiter_private.voice_turns where attempt_id=a.id and report_position is not null;
    return jsonb_build_object('status','ok','claim',v_token,'turns',v_turns);
  end if;
  if p_claim is null or a.claim_token is distinct from p_claim or a.claim_until<=clock_timestamp() then return '{"status":"conflict"}'; end if;
  if p_action='release' then
    update public.voice_attempts set claim_token=null, claim_until=null where id=a.id;
    return '{"status":"retry"}';
  elsif p_action='incomplete' then
    update public.voice_attempts set status='incomplete', claim_token=null, claim_until=null, revision=revision+1 where id=a.id;
    return '{"status":"incomplete"}';
  elsif p_action='fail_draft' and a.consent_version='staging-live-voice-v1' then
    update public.voice_attempts set status='failed',claim_token=null,claim_until=null,revision=revision+1 where id=a.id;
    return '{"status":"failed"}';
  elsif p_action='publish' then
    if jsonb_typeof(p_report->'observations') is distinct from 'array' or jsonb_array_length(p_report->'observations') not between 1 and 12
      or octet_length(p_report::text)>18000 then return '{"status":"invalid_report"}'; end if;
    for v_observation in select value from jsonb_array_elements(p_report->'observations') loop
      v_turn := (v_observation->>'turn')::integer;
      if not exists (select 1 from recruiter_private.voice_turns where attempt_id=a.id and role='user' and report_position=v_turn
        and id::text=v_observation->>'turnId' and length(v_observation->>'quote')>=8 and strpos(body,v_observation->>'quote')>0)
        then return '{"status":"invalid_report"}'; end if;
    end loop;
    insert into public.interview_results (interview_id, voice_attempt_id, fullname, conversation_transcript)
      values (a.interview_id,a.id,'Candidate',p_report) on conflict (voice_attempt_id) do nothing;
    update public.voice_attempts set status='completed', completed_at=clock_timestamp(), claim_token=null, claim_until=null, revision=revision+1 where id=a.id;
    return '{"status":"completed"}';
  end if;
  return '{"status":"invalid_event"}';
end $$;

create or replace function agent_checkpoint.review_report(p_attempt uuid,p_evidence jsonb) returns jsonb
language plpgsql stable set search_path='' as $$
declare e jsonb; t recruiter_private.voice_turns; q text; n integer; s integer; observations jsonb := '[]';
begin
  if jsonb_typeof(p_evidence) is distinct from 'array' or jsonb_array_length(p_evidence) not between 1 and 12 then return null; end if;
  for e in select value from jsonb_array_elements(p_evidence) loop
    if jsonb_typeof(e) is distinct from 'object'
      or not (e ?& array['id','turn','start','length']) or e - array['id','turn','start','length'] <> '{}'::jsonb
      or coalesce(e->>'id','') !~ '^[a-f0-9-]{36}$'
      or coalesce(e->>'turn','') !~ '^[1-9][0-9]{0,2}$'
      or coalesce(e->>'start','') !~ '^[1-9][0-9]{0,3}$'
      or coalesce(e->>'length','') !~ '^[1-9][0-9]{0,2}$' then return null; end if;
    n := (e->>'length')::integer;
    s := (e->>'start')::integer;
    select * into t from recruiter_private.voice_turns where attempt_id=p_attempt and role='user'
      and report_position=(e->>'turn')::integer and id::text=e->>'id';
    if not found or n not between 8 and 350 or s+n-1>char_length(t.body) then return null; end if;
    -- The review UI's alternate excerpt starts at 1 and is capped at 175 characters.
    -- A live replacement must be a whole turn, so truncation cannot remove a qualifier.
    if s=1 and n=175 and char_length(t.body)>175 and exists (
      select 1 from public.voice_attempts where id=p_attempt and consent_version='staging-live-voice-v1'
    ) then return null; end if;
    q := substring(t.body from s for n);
    if q ~* '[[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}|https?://|www\.|█|[0-9][0-9 .()/-]{7,}[0-9]' then return null; end if;
    observations := observations || jsonb_build_array(jsonb_build_object('observation','Candidate response captured.',
      'turn',t.report_position,'turnId',t.id,'quote',q));
  end loop;
  return jsonb_build_object('schemaVersion',1,'summary','Recruiter reviewed the transcript-backed observations.',
    'observations',observations,'followUps','[]'::jsonb);
end $$;

create or replace function public.list_observation_reviews(p_interview uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor uuid := recruiter_private.actor_id(); rows jsonb;
begin
  if actor is null or not exists(select 1 from public.interviews where interview_id=p_interview and owner_id=actor) then return null; end if;
  select coalesce(jsonb_agg(to_jsonb(entries) order by entries."createdAt" desc),'[]') into rows from (
    select r.id, a.id as "attemptId", a.created_at as "createdAt", r.version,
      case when i.revoked_at is not null or a.created_at+interval '7 days'<=now() then 'expired'
        when r.status is not null then r.status when a.status='failed' then 'failed' when a.status='incomplete' then 'insufficient_evidence' else 'preparing' end as status
    from public.voice_attempts a join public.candidate_invitations i on i.id=a.invitation_id
    left join agent_checkpoint.observation_reviews r on r.attempt_id=a.id
    where a.interview_id=p_interview and (a.review_required or a.status='incomplete') order by a.created_at desc limit 25
  ) entries;
  return rows;
end $$;

notify pgrst, 'reload schema';
commit;
