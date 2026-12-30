begin;

do $$
begin
  if not exists (select 1 from pg_roles where rolname='voice_checkpoint_runtime') then
    create role voice_checkpoint_runtime nologin noinherit;
  end if;
end $$;

create schema agent_checkpoint;
revoke all on schema agent_checkpoint from public, anon, authenticated, service_role;
grant usage on schema agent_checkpoint to voice_checkpoint_runtime;

create table agent_checkpoint.threads (
  thread_id text primary key default ('observation:v1:' || pg_catalog.gen_random_uuid()),
  attempt_id uuid not null references public.voice_attempts(id) on delete cascade,
  workflow text not null check (workflow='observation'),
  version integer not null check (version=1),
  source_digest text not null check (source_digest ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  status text not null default 'active' check (status in ('active','completed','insufficient_evidence','failed')),
  dispatches integer not null default 0 check (dispatches between 0 and 2),
  unique (attempt_id,workflow,version)
);
alter table agent_checkpoint.threads enable row level security;
revoke all on agent_checkpoint.threads from public, anon, authenticated, service_role, voice_checkpoint_runtime;

create function agent_checkpoint.source_snapshot(p_attempt uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'role',t.role,'text',t.body)
     order by t.report_position),'[]'::jsonb)
  from recruiter_private.voice_turns t where t.attempt_id=p_attempt and t.report_position is not null
$$;

create function agent_checkpoint.valid_claim(a public.voice_attempts, i public.candidate_invitations, p_claim text)
returns boolean language sql set search_path = '' as $$
  select coalesce(a.status='awaiting_finalization' and a.report_received and a.claim_token::text=p_claim
    and a.claim_until>clock_timestamp() and i.revoked_at is null
    and least(i.expires_at,i.session_expires_at)>clock_timestamp(),false)
$$;

-- The lease was minted by the Phase 5 worker only after verifying the attempt and invitation.
create function agent_checkpoint.open_thread(p_call text, p_claim uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.voice_attempts; i public.candidate_invitations; t agent_checkpoint.threads; digest text;
begin
  select * into a from public.voice_attempts where provider_call_id=p_call;
  select * into i from public.candidate_invitations where id=a.invitation_id;
  if not agent_checkpoint.valid_claim(a,i,p_claim::text) then return '{"status":"denied"}'; end if;
  digest := encode(sha256(convert_to(agent_checkpoint.source_snapshot(a.id)::text,'UTF8')),'hex');
  insert into agent_checkpoint.threads (attempt_id,workflow,version,source_digest,expires_at)
    values (a.id,'observation',1,digest,least(i.expires_at,i.session_expires_at,a.created_at+interval '7 days'))
    on conflict (attempt_id,workflow,version) do nothing;
  select * into t from agent_checkpoint.threads where attempt_id=a.id and workflow='observation' and version=1;
  if t.expires_at<=clock_timestamp() then return '{"status":"denied"}'; end if;
  if t.source_digest<>digest then return '{"status":"stale_source"}'; end if;
  return jsonb_build_object('status','ok','threadId',t.thread_id,'attemptId',a.id,'digest',digest);
end $$;

-- The native saver uses a dedicated, pooled DB session with this claim set privately.
create function agent_checkpoint.can_access(p_thread text) returns boolean
language sql volatile security definer set search_path = '' as $$
  select p_thread=current_setting('voice_agent.thread',true) and exists (
    select 1 from agent_checkpoint.threads t
    join public.voice_attempts a on a.id=t.attempt_id
    join public.candidate_invitations i on i.id=a.invitation_id
    where t.thread_id=p_thread and t.expires_at>clock_timestamp()
      and agent_checkpoint.valid_claim(a,i,current_setting('voice_agent.claim',true))
  )
$$;

create function agent_checkpoint.read_source(p_thread text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t agent_checkpoint.threads; snapshot jsonb;
begin
  if not coalesce(agent_checkpoint.can_access(p_thread),false) then return '{"status":"denied"}'; end if;
  select * into t from agent_checkpoint.threads where thread_id=p_thread;
  snapshot := agent_checkpoint.source_snapshot(t.attempt_id);
  if jsonb_array_length(snapshot)=0 or t.source_digest<>encode(sha256(convert_to(snapshot::text,'UTF8')),'hex') then
    return '{"status":"stale_source"}';
  end if;
  return jsonb_build_object('status','ok','threadId',p_thread,'attemptId',t.attempt_id,'digest',t.source_digest,
    'dispatches',t.dispatches,'turns',snapshot,'execution',t.status);
end $$;

create function agent_checkpoint.reserve_dispatch(p_thread text) returns integer
language plpgsql security definer set search_path = '' as $$
declare count_used integer;
begin
  update agent_checkpoint.threads
    set dispatches=dispatches+1
    where thread_id=p_thread and status='active' and dispatches<2 and agent_checkpoint.can_access(p_thread)
    returning dispatches into count_used;
  return count_used;
end $$;

create function agent_checkpoint.record_terminal(p_thread text,p_status text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('completed','failed','insufficient_evidence') then return false; end if;
  update agent_checkpoint.threads set status=p_status
    where thread_id=p_thread and status in ('active',p_status) and agent_checkpoint.can_access(p_thread);
  return found;
end $$;

create function agent_checkpoint.purge_expired() returns bigint
language plpgsql set search_path = '' as $$
declare removed bigint;
begin
  delete from agent_checkpoint.threads t using public.voice_attempts a, public.candidate_invitations i
    where t.attempt_id=a.id and i.id=a.invitation_id and
      (t.expires_at<=clock_timestamp() or i.revoked_at is not null or i.session_expires_at<=clock_timestamp());
  get diagnostics removed = row_count;
  return removed;
end $$;

revoke all on all functions in schema agent_checkpoint from public, anon, authenticated, service_role, voice_checkpoint_runtime;
grant execute on function agent_checkpoint.open_thread(text,uuid), agent_checkpoint.can_access(text),
  agent_checkpoint.read_source(text), agent_checkpoint.reserve_dispatch(text), agent_checkpoint.record_terminal(text,text)
  to voice_checkpoint_runtime;

commit;
