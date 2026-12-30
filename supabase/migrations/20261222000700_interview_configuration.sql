-- Legacy interviews retain their original question snapshot and defaults.
alter table public.interviews add column settings jsonb;

create function recruiter_private.valid_interview_settings(config jsonb, questions jsonb) returns boolean
language sql immutable set search_path='' as $$
  select case when config is null then true
    when jsonb_typeof(config) <> 'object' or jsonb_typeof(questions) is distinct from 'array' then false
    when not (config ?& array['experience','difficulty','questionCount','adaptiveFollowUps'])
      or (config - array['experience','difficulty','questionCount','adaptiveFollowUps','mix']) <> '{}'::jsonb then false
    when config->>'experience' is null or config->>'experience' not in ('Fresher','Junior','Mid-level','Senior')
      or config->>'difficulty' is null or config->>'difficulty' not in ('Easy','Medium','Hard','Mixed')
      or jsonb_typeof(config->'adaptiveFollowUps') <> 'boolean'
      or jsonb_typeof(config->'questionCount') <> 'number'
      or config->>'questionCount' !~ '^([1-9]|1[0-9]|20)$' then false
    when config ? 'mix' and (jsonb_typeof(config->'mix') <> 'object'
      or not ((config->'mix') ?& array['Easy','Medium','Hard'])
      or ((config->'mix') - array['Easy','Medium','Hard']) <> '{}'::jsonb) then false
    when config ? 'mix' and exists (select 1 from jsonb_each(config->'mix') as item
      where jsonb_typeof(item.value) <> 'number' or item.value::text !~ '^(0|[1-9][0-9]?|100)$') then false
    when config ? 'mix' and (select sum(item.value::text::integer) from jsonb_each(config->'mix') as item) <> 100 then false
    else jsonb_array_length(questions) = (config->>'questionCount')::integer
      and not exists (select 1 from jsonb_array_elements(questions) q
        where q->>'difficulty' is null or q->>'difficulty' not in ('Easy','Medium','Hard')
          or (config->>'difficulty' <> 'Mixed' and q->>'difficulty' <> config->>'difficulty'))
  end
$$;
revoke all on function recruiter_private.valid_interview_settings(jsonb,jsonb) from public, anon, service_role;
grant execute on function recruiter_private.valid_interview_settings(jsonb,jsonb) to authenticated;
alter table public.interviews add constraint interview_settings_valid
  check (recruiter_private.valid_interview_settings(settings, "questionList"));
grant select (settings, "isSecondRound", "originalInterviewId"), insert (settings) on public.interviews to authenticated;

alter table public.voice_attempts add column adaptive_follow_ups boolean not null default true;
create function recruiter_private.snapshot_adaptive_setting() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  select coalesce((i.settings->>'adaptiveFollowUps')::boolean,true) into new.adaptive_follow_ups
  from public.interviews i where i.interview_id=new.interview_id;
  return new;
end
$$;
revoke all on function recruiter_private.snapshot_adaptive_setting() from public, anon, authenticated, service_role;
create trigger snapshot_adaptive_setting before insert on public.voice_attempts
for each row execute function recruiter_private.snapshot_adaptive_setting();

create or replace function recruiter_private.candidate_details(p_interview_id uuid) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object('interview_id', i.interview_id, 'jobPosition', left(i."jobPosition", 160),
    'duration', left(i.duration, 20), 'questionList', recruiter_private.candidate_questions(i."questionList"))
  || case when i.settings->>'adaptiveFollowUps' = 'false' then '{"adaptiveFollowUps":false}'::jsonb else '{}'::jsonb end
  from public.interviews as i where i.interview_id = p_interview_id
$$;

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
    || case when not a.adaptive_follow_ups then '{"adaptiveFollowUps":false}'::jsonb else '{}'::jsonb end
    || case when a.review_required then jsonb_build_object('reviewRequired',true,'reviewQueued',exists (
      select 1 from agent_checkpoint.observation_reviews r where r.attempt_id=a.id and r.status<>'preparing'
    )) else '{}'::jsonb end
$$;

create or replace function public.voice_progress(p_worker text, p_call text, p_tool_id text, p_intent text, p_index integer,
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
    if not a.adaptive_follow_ups then return '{"status":"follow_up_disabled"}'; end if;
    if a.started_at + make_interval(secs => a.duration_seconds) < clock_timestamp() + interval '35 seconds'
      then return '{"status":"insufficient_time"}'; end if;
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

-- Recruiters deliberately copy one follow-up from an owned first-round plan.
-- The parent row lock serializes retries. Invitations and candidate data stay separate.
create function public.create_recruiter_second_round(p_source uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid := recruiter_private.actor_id();
  source public.interviews;
  round_id uuid;
begin
  if actor is null then return '{"status":"denied"}'; end if;
  select * into source from public.interviews
    where interview_id=p_source and owner_id=actor and not "isSecondRound" and "originalInterviewId" is null
    for update;
  if source.interview_id is null or jsonb_array_length(recruiter_private.candidate_questions(source."questionList")) = 0
    then return '{"status":"denied"}'; end if;
  select interview_id into round_id from public.interviews
    where "originalInterviewId"=p_source and owner_id=actor and "isSecondRound"
    order by created_at, interview_id limit 1;
  if round_id is not null then
    return jsonb_build_object('status','existing','interview_id',round_id);
  end if;
  round_id := gen_random_uuid();
  insert into public.interviews (interview_id,owner_id,"jobPosition","jobDescription",duration,type,"questionList",
    settings,"isSecondRound","originalInterviewId")
  values (round_id,actor,left(source."jobPosition",143)||' · Second round',source."jobDescription",source.duration,
    source.type,source."questionList",source.settings,true,p_source);
  return jsonb_build_object('status','created','interview_id',round_id);
end
$$;
revoke all on function public.create_recruiter_second_round(uuid) from public, anon, service_role;
grant execute on function public.create_recruiter_second_round(uuid) to authenticated;
