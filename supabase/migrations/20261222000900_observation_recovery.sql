begin;

create table agent_checkpoint.observation_recoveries (
  thread_id text primary key references agent_checkpoint.threads on delete cascade,
  checkpoint_id text not null,
  legacy_reason text check (legacy_reason = 'provider_reasoning_required'),
  requested_by uuid,
  requested_at timestamptz,
  check ((requested_by is null) = (requested_at is null)),
  check (requested_at is not null or legacy_reason is not null)
);
alter table agent_checkpoint.observation_recoveries enable row level security;
revoke all on agent_checkpoint.observation_recoveries from public, anon, authenticated, service_role, voice_checkpoint_runtime;

-- Only inspect safe state channels from the latest native checkpoint.
create function agent_checkpoint.observation_failed_checkpoint(p_thread text, p_legacy text)
returns jsonb language plpgsql stable set search_path='' as $$
declare checkpoint_id text; saved_at timestamptz; fields jsonb; failure_kind text;
begin
  select c.checkpoint_id, (c.checkpoint->>'ts')::timestamptz,
    (select jsonb_object_agg(b.channel,convert_from(b.blob,'UTF8')::jsonb)
      from agent_checkpoint.checkpoint_blobs b
      where b.thread_id=c.thread_id and b.checkpoint_ns=c.checkpoint_ns and b.type='json' and octet_length(b.blob)<=128
        and b.channel in ('phase','failure','modelId','retryDelaySeconds')
        and b.version=c.checkpoint->'channel_versions'->>b.channel)
  into checkpoint_id,saved_at,fields
  from agent_checkpoint.checkpoints c
  where c.thread_id=p_thread and c.checkpoint_ns=''
  order by c.checkpoint_id desc limit 1;
  if fields->>'phase' is distinct from 'failed' or fields->>'modelId' is distinct from 'z-ai/glm-5.3:free' then return null; end if;
  failure_kind := fields->>'failure';
  if failure_kind in ('provider_timeout','provider_unavailable','provider_rate_limited') then
    return jsonb_build_object('checkpointId',checkpoint_id,'retryAt',
      saved_at+make_interval(secs=>greatest(30,least(86400,coalesce((fields->>'retryDelaySeconds')::integer,30)))));
  end if;
  -- An operator can attest one exact historical checkpoint after confirming its configuration error was fixed.
  if failure_kind='provider_failure' and checkpoint_id=p_legacy then
    return jsonb_build_object('checkpointId',checkpoint_id,'retryAt',saved_at,'legacy',true);
  end if;
  return null;
end $$;

create function public.request_observation_recovery(
  p_worker text, p_interview uuid, p_attempt uuid, p_invitation uuid, p_org uuid, p_assistant uuid, p_begin boolean
) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid := recruiter_private.actor_id(); i public.candidate_invitations; a public.voice_attempts;
  t agent_checkpoint.threads; audit agent_checkpoint.observation_recoveries;
  failed jsonb; snapshot jsonb; lease uuid;
begin
  if actor is null or not coalesce(recruiter_private.staging_voice_worker(p_worker),false) then return '{"status":"denied"}'; end if;
  perform 1 from public.interviews where interview_id=p_interview and owner_id=actor for share;
  if not found then return '{"status":"denied"}'; end if;
  select * into i from public.candidate_invitations where id=p_invitation and interview_id=p_interview for update;
  if not found then return '{"status":"denied"}'; end if;
  select * into a from public.voice_attempts where id=p_attempt and invitation_id=i.id and interview_id=p_interview
    and provider_org_id=p_org and provider_assistant_id=p_assistant and consent_version='staging-live-voice-v1'
    and review_required and report_received and provider_call_id is not null for update;
  if not found then return '{"status":"denied"}'; end if;
  if i.revoked_at is not null or i.session_expires_at is null or least(i.expires_at,i.session_expires_at)<=clock_timestamp()
    then return '{"status":"expired"}'; end if;
  if exists (select 1 from agent_checkpoint.observation_reviews where attempt_id=a.id and status<>'preparing')
    then return '{"status":"review_exists"}'; end if;
  select * into t from agent_checkpoint.threads where attempt_id=a.id and version=1 for update;
  if not found then return '{"status":"unavailable"}'; end if;
  if t.expires_at<=clock_timestamp() then return '{"status":"expired"}'; end if;
  select * into audit from agent_checkpoint.observation_recoveries where thread_id=t.thread_id;

  if audit.requested_at is null then
    if a.status<>'failed' or t.status<>'failed' or t.dispatches<>1 then return '{"status":"unavailable"}'; end if;
    failed := agent_checkpoint.observation_failed_checkpoint(t.thread_id,
      case when audit.legacy_reason is not null then audit.checkpoint_id end);
    if failed is null then return '{"status":"unavailable"}'; end if;
    if (failed->>'retryAt')::timestamptz>clock_timestamp() then
      return jsonb_build_object('status','cooldown','retryAt',failed->'retryAt');
    end if;
  elsif audit.requested_by<>actor or a.status<>'awaiting_finalization' or t.status not in ('active','completed') then
    return '{"status":"unavailable"}';
  end if;
  if a.claim_until>clock_timestamp() then return '{"status":"busy"}'; end if;
  if exists (select 1 from public.interview_results where voice_attempt_id=a.id) then return '{"status":"review_exists"}'; end if;
  snapshot:=agent_checkpoint.source_snapshot(a.id);
  if t.source_digest is distinct from encode(sha256(convert_to(snapshot::text,'UTF8')),'hex')
    or not exists (select 1 from jsonb_array_elements(snapshot) s where s->>'role'='user')
    then return '{"status":"stale_source"}'; end if;
  -- An already reserved recovery can resume verification without spending another dispatch.
  if not coalesce(p_begin,false) then return jsonb_build_object('status','ready','needsModel',t.status='failed' or
    (t.status='active' and t.dispatches<2)); end if;

  if audit.requested_at is null then
    insert into agent_checkpoint.observation_recoveries (thread_id,checkpoint_id,requested_by,requested_at)
      values(t.thread_id,failed->>'checkpointId',actor,clock_timestamp())
      on conflict(thread_id) do update set requested_by=excluded.requested_by,requested_at=excluded.requested_at
      returning * into audit;
    update agent_checkpoint.threads set status='active' where thread_id=t.thread_id;
  end if;
  lease:=gen_random_uuid();
  update public.voice_attempts set status='awaiting_finalization',claim_token=lease,
    claim_until=clock_timestamp()+interval '60 seconds',revision=revision+1 where id=a.id;
  return jsonb_build_object('status','reserved','claim',lease,'call',a.provider_call_id,'turns',snapshot,
    'checkpointId',audit.checkpoint_id,'legacy',audit.legacy_reason is not null);
end $$;

-- The candidate and normal webhook paths may finalize fresh calls, but cannot claim a recruiter recovery.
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
    if exists (select 1 from agent_checkpoint.observation_recoveries r join agent_checkpoint.threads t
      on t.thread_id=r.thread_id where t.attempt_id=a.id and r.requested_at is not null)
      then return '{"status":"waiting"}'; end if;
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

create or replace function public.list_observation_reviews(p_interview uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor uuid := recruiter_private.actor_id(); rows jsonb;
begin
  if actor is null or not exists(select 1 from public.interviews where interview_id=p_interview and owner_id=actor) then return null; end if;
  select coalesce(jsonb_agg(to_jsonb(entries) order by entries."createdAt" desc),'[]') into rows from (
    select r.id, a.id as "attemptId", a.created_at as "createdAt", r.version,
      case when i.revoked_at is not null or a.created_at+interval '7 days'<=now() then 'expired'
        when r.status is not null then r.status when a.status='incomplete' then 'insufficient_evidence'
        when a.consent_version='staging-live-voice-v1' and a.report_received and t.expires_at>now()
          and i.session_expires_at>now() and i.expires_at>now() and
          ((a.status='failed' and t.status='failed' and t.dispatches=1 and recovery.requested_at is null
            and agent_checkpoint.observation_failed_checkpoint(t.thread_id,
              case when recovery.legacy_reason is not null then recovery.checkpoint_id end) is not null)
          or (a.status='awaiting_finalization' and t.status in ('active','completed') and recovery.requested_by=actor))
          then 'retry_available'
        when a.status='failed' then 'failed' else 'preparing' end as status
    from public.voice_attempts a join public.candidate_invitations i on i.id=a.invitation_id
    left join agent_checkpoint.observation_reviews r on r.attempt_id=a.id
    left join agent_checkpoint.threads t on t.attempt_id=a.id and t.version=1
    left join agent_checkpoint.observation_recoveries recovery on recovery.thread_id=t.thread_id
    where a.interview_id=p_interview and (a.review_required or a.status='incomplete') order by a.created_at desc limit 25
  ) entries;
  return rows;
end $$;

revoke all on function agent_checkpoint.observation_failed_checkpoint(text,text),
  public.request_observation_recovery(text,uuid,uuid,uuid,uuid,uuid,boolean)
  from public,anon,authenticated,service_role,voice_checkpoint_runtime;
grant execute on function public.request_observation_recovery(text,uuid,uuid,uuid,uuid,uuid,boolean) to authenticated;

notify pgrst,'reload schema';
commit;
