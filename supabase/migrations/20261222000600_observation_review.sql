begin;

alter table public.voice_attempts add column review_required boolean not null default false;
alter table agent_checkpoint.threads drop constraint threads_version_check;
alter table agent_checkpoint.threads add constraint threads_version_check check (version in (1,2));

create table agent_checkpoint.observation_reviews (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null unique references public.voice_attempts(id) on delete cascade,
  thread_id text not null unique references agent_checkpoint.threads(thread_id) on delete cascade,
  version integer not null default 1 check (version between 1 and 3),
  fingerprint text not null check (fingerprint ~ '^[a-f0-9]{64}$'),
  evidence jsonb not null check (jsonb_typeof(evidence)='array' and jsonb_array_length(evidence) between 1 and 12),
  status text not null default 'preparing' check (status in ('preparing','pending','approved','discarded')),
  created_at timestamptz not null default clock_timestamp()
);
create table agent_checkpoint.observation_decisions (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references agent_checkpoint.observation_reviews(id) on delete cascade,
  version integer not null check (version between 1 and 3),
  fingerprint text not null check (fingerprint ~ '^[a-f0-9]{64}$'),
  actor uuid not null,
  action text not null check (action in ('approve','revise','discard')),
  note text check (char_length(note) between 1 and 400),
  replacement uuid,
  revised_evidence jsonb,
  next_fingerprint text,
  resume_key uuid not null default gen_random_uuid(),
  resume_until timestamptz not null default clock_timestamp()+interval '2 minutes',
  decided_at timestamptz not null default clock_timestamp(),
  applied_at timestamptz,
  unique (review_id,version),
  check ((action='revise') = (replacement is not null)),
  check ((action='revise') = (revised_evidence is not null and next_fingerprint is not null))
);
alter table agent_checkpoint.observation_reviews enable row level security;
alter table agent_checkpoint.observation_decisions enable row level security;
revoke all on agent_checkpoint.observation_reviews,agent_checkpoint.observation_decisions
  from public,anon,authenticated,service_role,voice_checkpoint_runtime;

create function agent_checkpoint.review_digest(p_attempt uuid) returns text
language sql stable set search_path='' as $$
  select encode(sha256(convert_to(agent_checkpoint.source_snapshot(p_attempt)::text,'UTF8')),'hex')
$$;

create function agent_checkpoint.review_fingerprint(p_digest text,p_version integer,p_evidence jsonb) returns text
language sql immutable set search_path='' as $$
  select encode(sha256(convert_to(jsonb_build_array(p_digest,p_version,p_evidence)::text,'UTF8')),'hex')
$$;

-- References are Unicode character offsets into canonical candidate turns.
create function agent_checkpoint.review_report(p_attempt uuid,p_evidence jsonb) returns jsonb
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
    q := substring(t.body from s for n);
    if q ~* '[[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}|https?://|www\.|█|[0-9][0-9 .()/-]{7,}[0-9]' then return null; end if;
    observations := observations || jsonb_build_array(jsonb_build_object('observation','Candidate response captured.',
      'turn',t.report_position,'turnId',t.id,'quote',q));
  end loop;
  return jsonb_build_object('schemaVersion',1,'summary','Recruiter reviewed the transcript-backed observations.',
    'observations',observations,'followUps','[]'::jsonb);
end $$;

create function agent_checkpoint.review_current(r agent_checkpoint.observation_reviews) returns boolean
language sql volatile set search_path='' as $$
  select exists (select 1 from agent_checkpoint.threads t join public.voice_attempts a on a.id=t.attempt_id
    join public.candidate_invitations i on i.id=a.invitation_id
    where t.thread_id=r.thread_id and t.version=2 and a.review_required and a.report_received
      and i.revoked_at is null and t.expires_at>clock_timestamp())
$$;

create function agent_checkpoint.prepare_review(p_call text,p_claim uuid,p_evidence jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a public.voice_attempts; i public.candidate_invitations; r agent_checkpoint.observation_reviews;
  prior agent_checkpoint.threads; v_thread text; digest text;
begin
  select * into a from public.voice_attempts where provider_call_id=p_call for update;
  select * into i from public.candidate_invitations where id=a.invitation_id;
  if not agent_checkpoint.valid_claim(a,i,p_claim::text) then return '{"status":"denied"}'; end if;
  update public.voice_attempts set review_required=true where id=a.id and not review_required;
  select * into r from agent_checkpoint.observation_reviews where attempt_id=a.id;
  if found then
    if not agent_checkpoint.review_current(r) then return '{"status":"stale_source"}'; end if;
    return jsonb_build_object('status',r.status,'reviewId',r.id,'threadId',r.thread_id,
      'version',r.version,'fingerprint',r.fingerprint);
  end if;
  if p_evidence is null then return '{"status":"enrolled"}'; end if;
  select * into prior from agent_checkpoint.threads where attempt_id=a.id and version=1;
  digest := agent_checkpoint.review_digest(a.id);
  if prior.status is distinct from 'completed' or prior.source_digest is distinct from digest
    or agent_checkpoint.review_report(a.id,p_evidence) is null then return '{"status":"stale_source"}'; end if;
  insert into agent_checkpoint.threads (thread_id,attempt_id,workflow,version,source_digest,expires_at,dispatches)
    values ('observation:v2:'||gen_random_uuid(),a.id,'observation',2,digest,a.created_at+interval '7 days',prior.dispatches)
    returning thread_id into v_thread;
  insert into agent_checkpoint.observation_reviews (attempt_id,thread_id,fingerprint,evidence)
    values (a.id,v_thread,agent_checkpoint.review_fingerprint(digest,1,p_evidence),p_evidence) returning * into r;
  return jsonb_build_object('status','preparing','reviewId',r.id,'threadId',r.thread_id,
    'version',r.version,'fingerprint',r.fingerprint);
end $$;

-- Separate authorization lane for v2. Recruiter leases never satisfy the v1 claim predicate.
create function agent_checkpoint.review_can_access(p_thread text) returns boolean
language sql volatile security definer set search_path='' as $$
  select p_thread=current_setting('voice_review.thread',true) and exists (
    select 1 from agent_checkpoint.observation_reviews r
    join public.voice_attempts a on a.id=r.attempt_id
    join public.candidate_invitations i on i.id=a.invitation_id
    join public.interviews v on v.interview_id=a.interview_id
    where r.thread_id=p_thread and agent_checkpoint.review_current(r)
      and ((r.status='preparing' and agent_checkpoint.valid_claim(a,i,current_setting('voice_review.claim',true)))
        or (r.status='pending' and a.status='awaiting_finalization' and exists (
          select 1 from agent_checkpoint.observation_decisions d where d.review_id=r.id and d.version=r.version
            and d.applied_at is null and d.resume_key::text=current_setting('voice_review.resume',true)
            and d.resume_until>clock_timestamp() and d.actor=v.owner_id
            and exists(select 1 from auth.users u where u.id=d.actor and not u.is_anonymous and u.email_confirmed_at is not null)
        )))
  )
$$;

create or replace function agent_checkpoint.can_access(p_thread text) returns boolean
language sql volatile security definer set search_path='' as $$
  select case when p_thread like 'observation:v2:%' then agent_checkpoint.review_can_access(p_thread)
    else p_thread=current_setting('voice_agent.thread',true) and exists (
      select 1 from agent_checkpoint.threads t join public.voice_attempts a on a.id=t.attempt_id
      join public.candidate_invitations i on i.id=a.invitation_id
      where t.thread_id=p_thread and t.version=1 and t.expires_at>clock_timestamp()
        and agent_checkpoint.valid_claim(a,i,current_setting('voice_agent.claim',true))
    ) end
$$;

create or replace function agent_checkpoint.read_source(p_thread text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare t agent_checkpoint.threads; snapshot jsonb;
begin
  select * into t from agent_checkpoint.threads where thread_id=p_thread and version=1;
  if t.attempt_id is null or not coalesce(agent_checkpoint.can_access(p_thread),false) then return '{"status":"denied"}'; end if;
  snapshot := agent_checkpoint.source_snapshot(t.attempt_id);
  if jsonb_array_length(snapshot)=0 or t.source_digest is distinct from
    encode(sha256(convert_to(snapshot::text,'UTF8')),'hex') then return '{"status":"stale_source"}'; end if;
  return jsonb_build_object('status','ok','threadId',p_thread,'attemptId',t.attempt_id,'digest',t.source_digest,
    'dispatches',t.dispatches,'turns',snapshot,'execution',t.status);
end $$;

create or replace function agent_checkpoint.reserve_dispatch(p_thread text) returns integer
language plpgsql security definer set search_path='' as $$
declare count_used integer;
begin
  update agent_checkpoint.threads set dispatches=dispatches+1
    where thread_id=p_thread and version=1 and status='active' and dispatches<2 and agent_checkpoint.can_access(p_thread)
    returning dispatches into count_used;
  return count_used;
end $$;

create or replace function agent_checkpoint.record_terminal(p_thread text,p_status text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if p_status is null or p_status not in ('completed','failed','insufficient_evidence') then return false; end if;
  update agent_checkpoint.threads set status=p_status where thread_id=p_thread and version=1
    and status in ('active',p_status) and agent_checkpoint.can_access(p_thread);
  return found;
end $$;

create function agent_checkpoint.open_review(p_review uuid,p_resume uuid default null,p_claim uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r agent_checkpoint.observation_reviews; t agent_checkpoint.threads; d agent_checkpoint.observation_decisions;
begin
  select * into r from agent_checkpoint.observation_reviews where id=p_review;
  if r.id is null or (p_resume is null)=(p_claim is null) then return '{"status":"denied"}'; end if;
  perform set_config('voice_review.thread',r.thread_id,false);
  perform set_config('voice_review.resume',coalesce(p_resume::text,''),false);
  perform set_config('voice_review.claim',coalesce(p_claim::text,''),false);
  if not coalesce(agent_checkpoint.review_can_access(r.thread_id),false) then return '{"status":"denied"}'; end if;
  select * into t from agent_checkpoint.threads where thread_id=r.thread_id;
  if t.source_digest is distinct from agent_checkpoint.review_digest(r.attempt_id)
    or agent_checkpoint.review_report(r.attempt_id,r.evidence) is null then return '{"status":"stale_source"}'; end if;
  select * into d from agent_checkpoint.observation_decisions where review_id=r.id and version=r.version and p_resume is not null;
  return jsonb_build_object('status',r.status,'threadId',r.thread_id,'reviewId',r.id,'version',r.version,
    'fingerprint',r.fingerprint,'dispatches',t.dispatches,'decision',
    case when d.id is not null then jsonb_build_object('id',d.id,'action',d.action,'version',d.version,
      'fingerprint',d.fingerprint,'nextFingerprint',d.next_fingerprint) end);
end $$;

create function public.list_observation_reviews(p_interview uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor uuid := recruiter_private.actor_id(); rows jsonb;
begin
  if actor is null or not exists(select 1 from public.interviews where interview_id=p_interview and owner_id=actor) then return null; end if;
  select coalesce(jsonb_agg(to_jsonb(entries) order by entries."createdAt" desc),'[]') into rows from (
    select r.id, a.id as "attemptId", a.created_at as "createdAt", r.version,
      case when i.revoked_at is not null or a.created_at+interval '7 days'<=now() then 'expired'
        when r.status is not null then r.status when a.status='incomplete' then 'insufficient_evidence' else 'preparing' end as status
    from public.voice_attempts a join public.candidate_invitations i on i.id=a.invitation_id
    left join agent_checkpoint.observation_reviews r on r.attempt_id=a.id
    where a.interview_id=p_interview and (a.review_required or a.status='incomplete') order by a.created_at desc limit 25
  ) entries;
  return rows;
end $$;

create function public.read_observation_review(p_interview uuid,p_review uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r agent_checkpoint.observation_reviews; t agent_checkpoint.threads; d agent_checkpoint.observation_decisions;
  draft jsonb; options jsonb;
begin
  select x.* into r from agent_checkpoint.observation_reviews x join public.voice_attempts a on a.id=x.attempt_id
    join public.interviews i on i.interview_id=a.interview_id
    where x.id=p_review and i.interview_id=p_interview and i.owner_id=recruiter_private.actor_id();
  if r.id is null then return null; end if;
  if not agent_checkpoint.review_current(r) then return '{"status":"expired"}'; end if;
  select * into t from agent_checkpoint.threads where thread_id=r.thread_id;
  if r.status='preparing' then return '{"status":"preparing"}'; end if;
  draft := agent_checkpoint.review_report(r.attempt_id,r.evidence);
  if t.source_digest is distinct from agent_checkpoint.review_digest(r.attempt_id) or draft is null then return '{"status":"stale_source"}'; end if;
  select * into d from agent_checkpoint.observation_decisions where review_id=r.id and version=r.version;
  if r.status='pending' and r.version<3 and d.id is null then
    -- At most 175 Unicode code points also fits the existing 350 UTF-16 unit report contract.
    select coalesce(jsonb_agg(jsonb_build_object('turnId',q.id,'turn',q.report_position,
      'quote',left(q.body,175)) order by q.report_position),'[]') into options from (
      select s.* from recruiter_private.voice_turns s where s.attempt_id=r.attempt_id and s.role='user'
        and s.report_position is not null and agent_checkpoint.review_report(r.attempt_id,jsonb_build_array(
          jsonb_build_object('id',s.id,'turn',s.report_position,'start',1,'length',least(175,char_length(s.body))))) is not null
      order by s.report_position limit 20
    ) q;
  end if;
  return jsonb_build_object('status',r.status,'id',r.id,'version',r.version,'fingerprint',r.fingerprint,
    'draft',case when r.status<>'discarded' then draft end,'options',coalesce(options,'[]'::jsonb),
    'action',d.action,'note',d.note,'decidedAt',d.decided_at);
end $$;

create function public.decide_observation_review(p_interview uuid,p_review uuid,p_version integer,p_fingerprint text,
  p_action text,p_replacement uuid default null,p_note text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid := recruiter_private.actor_id(); r agent_checkpoint.observation_reviews;
  t agent_checkpoint.threads; d agent_checkpoint.observation_decisions; s recruiter_private.voice_turns; revised jsonb;
begin
  select x.* into r from agent_checkpoint.observation_reviews x join public.voice_attempts a on a.id=x.attempt_id
    join public.interviews i on i.interview_id=a.interview_id
    where x.id=p_review and i.interview_id=p_interview and i.owner_id=actor for update of x;
  if r.id is null then return '{"status":"denied"}'; end if;
  if not agent_checkpoint.review_current(r) then return '{"status":"expired"}'; end if;
  if p_version is distinct from r.version or p_fingerprint is distinct from r.fingerprint then return '{"status":"stale_version"}'; end if;
  if p_action is null or p_action not in ('approve','discard','revise','resume')
    or (p_replacement is not null and p_action <> 'revise')
    or (p_note is not null and (p_action='resume' or char_length(p_note) not between 1 and 400))
    then return '{"status":"invalid_decision"}'; end if;
  select * into t from agent_checkpoint.threads where thread_id=r.thread_id;
  if t.source_digest is distinct from agent_checkpoint.review_digest(r.attempt_id)
    or agent_checkpoint.review_report(r.attempt_id,r.evidence) is null then return '{"status":"stale_source"}'; end if;
  select * into d from agent_checkpoint.observation_decisions where review_id=r.id and version=r.version;
  if d.id is not null then
    if d.actor<>actor or (p_action<>'resume' and
      (p_action<>d.action or p_replacement is distinct from d.replacement or p_note is distinct from d.note))
      then return '{"status":"decision_conflict"}'; end if;
    if d.applied_at is not null then return jsonb_build_object('status',r.status); end if;
    update agent_checkpoint.observation_decisions set resume_until=clock_timestamp()+interval '2 minutes' where id=d.id;
    return jsonb_build_object('status','recorded','resumeKey',d.resume_key);
  end if;
  if r.status<>'pending' or p_action='resume' then return '{"status":"decision_conflict"}'; end if;
  if p_action='revise' then
    if r.version>=3 or p_replacement is null then return '{"status":"invalid_decision"}'; end if;
    select * into s from recruiter_private.voice_turns where attempt_id=r.attempt_id and id=p_replacement
      and role='user' and report_position is not null;
    if not found then return '{"status":"invalid_decision"}'; end if;
    revised := jsonb_build_array(jsonb_build_object('id',s.id,'turn',s.report_position,'start',1,'length',least(175,char_length(s.body))));
    if revised=r.evidence or agent_checkpoint.review_report(r.attempt_id,revised) is null then return '{"status":"invalid_decision"}'; end if;
  end if;
  insert into agent_checkpoint.observation_decisions (review_id,version,fingerprint,actor,action,note,replacement,revised_evidence,next_fingerprint)
    values(r.id,r.version,r.fingerprint,actor,p_action,p_note,p_replacement,revised,
      case when revised is not null then agent_checkpoint.review_fingerprint(t.source_digest,r.version+1,revised) end)
    returning * into d;
  return jsonb_build_object('status','recorded','resumeKey',d.resume_key);
end $$;

create function agent_checkpoint.apply_review(p_review uuid,p_decision uuid default null) returns text
language plpgsql security definer set search_path='' as $$
declare r agent_checkpoint.observation_reviews; a public.voice_attempts; t agent_checkpoint.threads;
  d agent_checkpoint.observation_decisions; draft jsonb; outcome text;
begin
  select * into r from agent_checkpoint.observation_reviews where id=p_review;
  if r.id is null then return 'denied'; end if;
  select * into a from public.voice_attempts where id=r.attempt_id;
  -- Use parent-first row locks for ownership, revocation, and publication.
  perform 1 from public.interviews where interview_id=a.interview_id for share;
  perform 1 from public.candidate_invitations where id=a.invitation_id for share;
  select * into a from public.voice_attempts where id=r.attempt_id for update;
  select * into r from agent_checkpoint.observation_reviews where id=p_review for update;
  if not coalesce(agent_checkpoint.review_can_access(r.thread_id),false) then return 'denied'; end if;
  select * into t from agent_checkpoint.threads where thread_id=r.thread_id;
  draft := agent_checkpoint.review_report(r.attempt_id,r.evidence);
  if t.source_digest is distinct from agent_checkpoint.review_digest(r.attempt_id) or draft is null then return 'stale_source'; end if;
  if r.status='preparing' and p_decision is null then
    update agent_checkpoint.observation_reviews set status='pending' where id=r.id;
    return 'pending';
  end if;
  select * into d from agent_checkpoint.observation_decisions where id=p_decision and review_id=r.id and version=r.version
    and resume_key::text=current_setting('voice_review.resume',true) and applied_at is null for update;
  if not found or d.fingerprint<>r.fingerprint then return 'denied'; end if;
  if d.action='revise' then
    if agent_checkpoint.review_report(r.attempt_id,d.revised_evidence) is null then return 'stale_source'; end if;
    update agent_checkpoint.observation_reviews set version=version+1,fingerprint=d.next_fingerprint,evidence=d.revised_evidence where id=r.id;
    outcome := 'pending';
  elsif d.action='approve' then
    update agent_checkpoint.observation_reviews set status='approved' where id=r.id;
    insert into public.interview_results(interview_id,voice_attempt_id,fullname,conversation_transcript)
      values(a.interview_id,a.id,'Candidate',draft) on conflict(voice_attempt_id) do nothing;
    update public.voice_attempts set status='completed',completed_at=clock_timestamp(),claim_token=null,claim_until=null,
      revision=revision+1 where id=a.id;
    outcome := 'approved';
  else
    update agent_checkpoint.observation_reviews set status='discarded' where id=r.id;
    update public.voice_attempts set status='incomplete',claim_token=null,claim_until=null,revision=revision+1 where id=a.id;
    outcome := 'discarded';
  end if;
  if outcome in ('approved','discarded') then
    update agent_checkpoint.threads set status='completed' where thread_id=r.thread_id;
  end if;
  update agent_checkpoint.observation_decisions set applied_at=clock_timestamp() where id=d.id;
  return outcome;
end $$;

create function agent_checkpoint.require_review_for_report() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists (select 1 from public.voice_attempts where id=new.voice_attempt_id and review_required)
    and not exists (select 1 from agent_checkpoint.observation_reviews r
      join agent_checkpoint.observation_decisions d on d.review_id=r.id and d.version=r.version and d.fingerprint=r.fingerprint
      where r.attempt_id=new.voice_attempt_id and r.status='approved' and d.action='approve'
        and agent_checkpoint.review_report(r.attempt_id,r.evidence)=new.conversation_transcript)
    then raise exception 'Observation approval required' using errcode='42501'; end if;
  return new;
end $$;
create trigger observation_approval_gate before insert or update of voice_attempt_id,conversation_transcript on public.interview_results
  for each row execute function agent_checkpoint.require_review_for_report();

-- Restore only a status hint on the candidate page. No review records or choices are exposed.
create or replace function recruiter_private.voice_candidate_view(a public.voice_attempts) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('id', a.id, 'status', a.status, 'questionIndex', a.question_index,
    'totalQuestions', jsonb_array_length(a.approved_questions), 'question',
       case when a.status = 'active' then a.approved_questions -> (a.question_index - 1) ->> 'question' end,
    'followUp', case when a.status = 'active' then a.follow_up end,
    'startedAt', a.started_at, 'durationSeconds', a.duration_seconds, 'reportReceived', a.report_received,
    'answered', a.status = 'active' and exists (
      select 1 from recruiter_private.voice_turns t where t.attempt_id = a.id and t.role = 'user' and t.source_ms >= a.question_at_ms
    ))
    || case when a.review_required then jsonb_build_object('reviewRequired',true,'reviewQueued',exists (
      select 1 from agent_checkpoint.observation_reviews r where r.attempt_id=a.id and r.status<>'preparing'
    )) else '{}'::jsonb end
$$;

-- Candidate session expiry does not shorten recruiter review. Explicit revocation and retention still do.
create or replace function agent_checkpoint.purge_expired() returns bigint
language plpgsql set search_path='' as $$
declare removed bigint;
begin
  delete from agent_checkpoint.threads t using public.voice_attempts a,public.candidate_invitations i
    where t.attempt_id=a.id and i.id=a.invitation_id and (t.expires_at<=clock_timestamp()
      or i.revoked_at is not null or (t.version=1 and i.session_expires_at<=clock_timestamp()));
  get diagnostics removed=row_count;
  return removed;
end $$;

revoke all on function agent_checkpoint.review_digest(uuid),agent_checkpoint.review_fingerprint(text,integer,jsonb),
  agent_checkpoint.review_report(uuid,jsonb),agent_checkpoint.review_current(agent_checkpoint.observation_reviews),
  agent_checkpoint.prepare_review(text,uuid,jsonb),agent_checkpoint.review_can_access(text),
  agent_checkpoint.open_review(uuid,uuid,uuid),agent_checkpoint.apply_review(uuid,uuid),agent_checkpoint.require_review_for_report()
  from public,anon,authenticated,service_role,voice_checkpoint_runtime;
grant execute on function agent_checkpoint.prepare_review(text,uuid,jsonb),agent_checkpoint.open_review(uuid,uuid,uuid),
  agent_checkpoint.apply_review(uuid,uuid) to voice_checkpoint_runtime;
revoke all on function public.list_observation_reviews(uuid),public.read_observation_review(uuid,uuid),
  public.decide_observation_review(uuid,uuid,integer,text,text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.list_observation_reviews(uuid),public.read_observation_review(uuid,uuid),
  public.decide_observation_review(uuid,uuid,integer,text,text,uuid,text) to authenticated;

notify pgrst,'reload schema';
commit;
