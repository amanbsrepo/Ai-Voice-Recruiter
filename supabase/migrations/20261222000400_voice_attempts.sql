begin;

-- Phase 5 pilot has no worker provisioned by this migration.
create table recruiter_private.voice_worker (
  singleton boolean primary key default true check (singleton),
  token_hash bytea not null check (octet_length(token_hash) = 32)
);
alter table recruiter_private.voice_worker enable row level security;
revoke all on recruiter_private.voice_worker from public, anon, authenticated, service_role;

alter table public.candidate_invitations add unique (id, interview_id);
create table public.voice_attempts (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  interview_id uuid not null,
  invitation_id uuid not null unique,
  foreign key (invitation_id, interview_id) references public.candidate_invitations(id, interview_id) on delete cascade,
  provider_call_id text not null unique default pg_catalog.gen_random_uuid()::text check (length(provider_call_id) between 1 and 128),
  status text not null default 'created' check (status in ('created','active','awaiting_finalization','completed','interrupted','incomplete','failed')),
  approved_questions jsonb not null check (jsonb_typeof(approved_questions) = 'array' and jsonb_array_length(approved_questions) between 1 and 20),
  duration_seconds integer not null check (duration_seconds between 300 and 3600),
  question_index integer not null default 1 check (question_index between 1 and jsonb_array_length(approved_questions) + 1),
  question_at_ms bigint,
  followed integer[] not null default '{}' check (cardinality(followed) <= 2),
  follow_up text check (length(follow_up) <= 350),
  revision integer not null default 0 check (revision >= 0),
  consent_version text not null default 'synthetic-voice-v1' check (consent_version = 'synthetic-voice-v1'),
  created_at timestamptz not null default clock_timestamp(),
  started_at timestamptz,
  ended_at timestamptz,
  completed_at timestamptz,
  report_received boolean not null default false,
  claim_token uuid,
  claim_until timestamptz,
  check ((claim_token is null) = (claim_until is null)),
  check ((status = 'completed') = (completed_at is not null)),
  check (status <> 'active' or (started_at is not null and question_at_ms is not null)),
  check (status not in ('awaiting_finalization','completed','interrupted','incomplete','failed') or ended_at is not null)
);
create index voice_attempts_interview_idx on public.voice_attempts(interview_id);
alter table public.voice_attempts enable row level security;
revoke all on public.voice_attempts from public, anon, authenticated, service_role;
create policy voice_attempt_read_owned on public.voice_attempts for select to authenticated
  using (exists (select 1 from public.interviews i where i.interview_id = voice_attempts.interview_id));
grant select (id, interview_id, status, question_index, created_at, started_at, ended_at, completed_at)
  on public.voice_attempts to authenticated;

create table recruiter_private.voice_turns (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  attempt_id uuid not null references public.voice_attempts on delete cascade,
  source_key bytea not null,
  source_ms bigint not null,
  role text not null check (role in ('assistant','user')),
  body text not null check (length(body) between 1 and 3000),
  report_position integer check (report_position between 1 and 120),
  received_at timestamptz not null default clock_timestamp(),
  unique (attempt_id, source_key),
  unique (attempt_id, report_position)
);
create table recruiter_private.voice_tool_receipts (
  attempt_id uuid not null references public.voice_attempts on delete cascade,
  call_id text not null check (length(call_id) between 1 and 128),
  request_key bytea not null,
  result jsonb not null check (octet_length(result::text) <= 4096),
  primary key (attempt_id, call_id)
);
alter table recruiter_private.voice_turns enable row level security;
alter table recruiter_private.voice_tool_receipts enable row level security;
revoke all on recruiter_private.voice_turns, recruiter_private.voice_tool_receipts from public, anon, authenticated, service_role;

alter table public.interview_results add column voice_attempt_id uuid unique references public.voice_attempts on delete cascade;
create policy voice_report_retention on public.interview_results as restrictive for select to authenticated
  using (voice_attempt_id is null or exists (
    select 1 from public.voice_attempts a where a.id = interview_results.voice_attempt_id
      and a.created_at >= now() - interval '7 days'
  ));

create function recruiter_private.voice_expire(a public.voice_attempts) returns public.voice_attempts
language plpgsql set search_path = '' as $$
begin
  if (a.status = 'active' and clock_timestamp() >= a.started_at + make_interval(secs => a.duration_seconds + 30))
    or (a.status = 'awaiting_finalization' and not a.report_received and clock_timestamp() >= a.ended_at + interval '30 seconds') then
    update public.voice_attempts set status = case when a.status = 'active' then 'interrupted' else 'incomplete' end,
      ended_at = coalesce(a.ended_at, clock_timestamp()), revision = revision + 1 where id = a.id returning * into a;
  end if;
  return a;
end $$;

create function recruiter_private.voice_candidate_view(a public.voice_attempts) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', a.id, 'status', a.status, 'questionIndex', a.question_index,
    'totalQuestions', jsonb_array_length(a.approved_questions), 'question',
       case when a.status = 'active' then a.approved_questions -> (a.question_index - 1) ->> 'question' end,
    'followUp', case when a.status = 'active' then a.follow_up end,
    'startedAt', a.started_at, 'durationSeconds', a.duration_seconds, 'reportReceived', a.report_received,
    'answered', a.status = 'active' and exists (
      select 1 from recruiter_private.voice_turns t where t.attempt_id = a.id and t.role = 'user' and t.source_ms >= a.question_at_ms
    ))
$$;

create function public.voice_candidate(p_interview uuid, p_session text, p_consent boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_invite public.candidate_invitations; a public.voice_attempts; v_plan jsonb; v_duration text;
begin
  if not exists (select 1 from recruiter_private.voice_worker) or p_session is null or p_session !~ '^[a-f0-9]{64}$' then
    return '{"status":"denied"}';
  end if;
  select * into v_invite from public.candidate_invitations
    where interview_id = p_interview and session_hash = sha256(convert_to(p_session, 'UTF8')) for update;
  if not found or v_invite.revoked_at is not null or least(v_invite.expires_at, v_invite.session_expires_at) <= clock_timestamp() then
    return '{"status":"denied"}';
  end if;
  select * into a from public.voice_attempts where invitation_id = v_invite.id for update;
  if a.id is null and p_consent is true then
    select duration, recruiter_private.candidate_questions("questionList") into v_duration, v_plan
      from public.interviews where interview_id = p_interview;
    select jsonb_agg(value order by first_position) into v_plan from (
      select distinct on (key) value, position as first_position from (
        select value, position, regexp_replace(lower(normalize(value ->> 'question')), '[[:punct:][:space:]]+', '', 'g') as key
        from jsonb_array_elements(v_plan) with ordinality as q(value, position)
      ) normalized where key <> '' order by key, position
    ) distinct_questions;
    if v_plan is null or coalesce(v_duration,'') not in ('5 Min','15 Min','30 Min','45 Min','60 Min') then return '{"status":"invalid_plan"}'; end if;
    insert into public.voice_attempts (interview_id, invitation_id, approved_questions, duration_seconds)
      values (p_interview, v_invite.id, v_plan, split_part(v_duration, ' ', 1)::integer * 60) returning * into a;
  end if;
  if a.id is null then return '{"status":"none"}'; end if;
  a := recruiter_private.voice_expire(a);
  return jsonb_build_object('status','ok','attempt', recruiter_private.voice_candidate_view(a));
end $$;

create function recruiter_private.voice_locked(p_worker text, p_call text, p_interview uuid, p_session text) returns public.voice_attempts
language plpgsql set search_path = '' as $$
declare v_invite public.candidate_invitations; a public.voice_attempts;
begin
  if p_worker is null or p_worker !~ '^[a-f0-9]{64}$' or not exists (
    select 1 from recruiter_private.voice_worker where token_hash = sha256(convert_to(p_worker, 'UTF8'))
  ) then return null; end if;
  select * into v_invite from public.candidate_invitations where id = (
    select invitation_id from public.voice_attempts
    where provider_call_id = p_call or
      (p_call is null and interview_id = p_interview and p_session ~ '^[a-f0-9]{64}$' and invitation_id = (
        select id from public.candidate_invitations where interview_id = p_interview and session_hash = sha256(convert_to(p_session, 'UTF8'))
      ))
  ) for update;
  if not found or v_invite.revoked_at is not null or least(v_invite.expires_at, v_invite.session_expires_at) <= clock_timestamp() then return null; end if;
  select * into a from public.voice_attempts where invitation_id = v_invite.id for update;
  return recruiter_private.voice_expire(a);
end $$;

create function recruiter_private.put_voice_turn(p_attempt uuid, p_ms bigint, p_role text, p_text text, p_position integer)
returns boolean language plpgsql set search_path = '' as $$
begin
  insert into recruiter_private.voice_turns (attempt_id, source_key, source_ms, role, body, report_position)
  values (p_attempt, sha256(convert_to(jsonb_build_array(p_ms,p_role,p_text)::text, 'UTF8')), p_ms, p_role, p_text, p_position)
  on conflict (attempt_id, source_key) do update set report_position = excluded.report_position
    where excluded.report_position is not null and voice_turns.report_position is null;
  return found;
end $$;

create function public.voice_event(p_worker text, p_call text, p_kind text, p_ms bigint, p_payload jsonb default '{}',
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
      update public.voice_attempts set status='active', started_at=clock_timestamp(), question_at_ms=p_ms, revision=revision+1 where id=a.id;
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

create function public.voice_context(p_worker text, p_call text default null, p_interview uuid default null, p_session text default null,
  p_tool_id text default null, p_intent text default null, p_index integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.voice_attempts; v_answer jsonb; v_previous recruiter_private.voice_tool_receipts;
begin
  a := recruiter_private.voice_locked(p_worker,p_call,p_interview,p_session);
  if a.id is null then return '{"status":"denied"}'; end if;
  if p_tool_id is not null then
    select * into v_previous from recruiter_private.voice_tool_receipts where attempt_id=a.id and call_id=p_tool_id;
    if found then return jsonb_build_object('status','replay','result',
      case when v_previous.request_key=sha256(convert_to(jsonb_build_array(p_intent,p_index)::text, 'UTF8'))
        then v_previous.result else '{"status":"conflict"}' end);
    end if;
  end if;
  select jsonb_build_object('id',id,'text',body,'ms',source_ms) into v_answer from recruiter_private.voice_turns
    where attempt_id=a.id and role='user' and source_ms>=a.question_at_ms
    order by source_ms desc, received_at desc, id desc limit 1;
  return jsonb_build_object('status','ok','attempt',recruiter_private.voice_candidate_view(a),
    'call',a.provider_call_id,'questionAtMs',a.question_at_ms,'answer',v_answer,'revision',a.revision,'followed',a.followed,
    'remainingSeconds',case when a.status='active' then greatest(0,floor(extract(epoch from
        (a.started_at + make_interval(secs => a.duration_seconds) - clock_timestamp())))::integer) else 0 end);
end $$;

create function public.voice_progress(p_worker text, p_call text, p_tool_id text, p_intent text, p_index integer,
  p_revision integer, p_answer uuid, p_follow_up text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.voice_attempts; v_key bytea; v_previous recruiter_private.voice_tool_receipts; v_result jsonb;
begin
  a := recruiter_private.voice_locked(p_worker,p_call,null,null);
  if a.id is null then return '{"status":"denied"}'; end if;
  v_key := sha256(convert_to(jsonb_build_array(p_intent,p_index)::text, 'UTF8'));
  select * into v_previous from recruiter_private.voice_tool_receipts where attempt_id=a.id and call_id=p_tool_id;
  if found then return case when v_previous.request_key=v_key then v_previous.result else '{"status":"conflict"}' end; end if;
  if a.status<>'active' or a.started_at + make_interval(secs => a.duration_seconds) <= clock_timestamp()
    or a.question_index>jsonb_array_length(a.approved_questions) then return '{"status":"inactive"}'; end if;
  if a.revision is distinct from p_revision or a.question_index is distinct from p_index
    or not exists (select 1 from recruiter_private.voice_turns where id=p_answer and attempt_id=a.id and role='user' and source_ms>=a.question_at_ms)
    then return '{"status":"conflict"}'; end if;
  if p_intent='advance' then
    update public.voice_attempts set question_index=question_index+1,
      question_at_ms=greatest(floor(extract(epoch from clock_timestamp())*1000)::bigint,
        1 + (select coalesce(max(source_ms),0) from recruiter_private.voice_turns where attempt_id=a.id)),
      follow_up=null, revision=revision+1 where id=a.id returning * into a;
    v_result := jsonb_build_object('status','ok','index',a.question_index,
      'question',a.approved_questions -> (a.question_index-1) ->> 'question');
  elsif p_intent='follow_up' and length(p_follow_up) between 10 and 350 then
    if p_index=any(a.followed) or cardinality(a.followed)>=2 then return '{"status":"follow_up_limit"}'; end if;
    if exists (
      select 1 from jsonb_array_elements(a.approved_questions) item
      where regexp_replace(lower(normalize(item->>'question')), '[[:punct:][:space:]]+', '', 'g') =
        regexp_replace(lower(normalize(p_follow_up)), '[[:punct:][:space:]]+', '', 'g')
    ) or exists (
      select 1 from recruiter_private.voice_tool_receipts r
      where r.attempt_id=a.id and r.result ? 'answerTurnId' and r.result->>'question'=p_follow_up
    ) then return '{"status":"repeated_question"}'; end if;
    update public.voice_attempts set followed=array_append(followed,p_index), follow_up=p_follow_up, revision=revision+1 where id=a.id;
    v_result := jsonb_build_object('status','ok','question',p_follow_up,'answerTurnId',p_answer);
  else return '{"status":"invalid_tool"}';
  end if;
  insert into recruiter_private.voice_tool_receipts values (a.id,p_tool_id,v_key,v_result);
  return v_result;
end $$;

create function public.voice_finish(p_worker text, p_call text, p_action text, p_claim uuid default null, p_report jsonb default null)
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

-- Expire source text and quoted pilot reports together, while preserving lifecycle metadata.
create function recruiter_private.purge_voice_data() returns void language plpgsql set search_path = '' as $$
begin
  delete from public.interview_results r using public.voice_attempts a where r.voice_attempt_id=a.id and a.created_at<now()-interval '7 days';
  delete from recruiter_private.voice_turns t using public.voice_attempts a where t.attempt_id=a.id and a.created_at<now()-interval '7 days';
  delete from recruiter_private.voice_tool_receipts t using public.voice_attempts a where t.attempt_id=a.id and a.created_at<now()-interval '7 days';
end $$;

revoke all on function recruiter_private.voice_expire(public.voice_attempts),
  recruiter_private.voice_candidate_view(public.voice_attempts), recruiter_private.voice_locked(text,text,uuid,text),
  recruiter_private.put_voice_turn(uuid,bigint,text,text,integer), recruiter_private.purge_voice_data()
  from public, anon, authenticated, service_role;
revoke all on function public.voice_candidate(uuid,text,boolean), public.voice_event(text,text,text,bigint,jsonb,integer),
  public.voice_context(text,text,uuid,text,text,text,integer), public.voice_progress(text,text,text,text,integer,integer,uuid,text),
  public.voice_finish(text,text,text,uuid,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.voice_candidate(uuid,text,boolean), public.voice_event(text,text,text,bigint,jsonb,integer),
  public.voice_context(text,text,uuid,text,text,text,integer), public.voice_progress(text,text,text,text,integer,integer,uuid,text),
  public.voice_finish(text,text,text,uuid,jsonb) to anon;

notify pgrst, 'reload schema';
commit;
