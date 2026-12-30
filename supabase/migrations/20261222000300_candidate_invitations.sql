begin;

create table public.candidate_invitations (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  interview_id uuid not null references public.interviews(interview_id) on delete cascade,
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null check (expires_at > created_at),
  revoked_at timestamptz,
  redeemed_at timestamptz,
  session_hash bytea unique check (octet_length(session_hash) = 32),
  session_expires_at timestamptz,
  constraint complete_redemption check (
    (redeemed_at is null and session_hash is null and session_expires_at is null)
    or (redeemed_at is not null and session_hash is not null and session_expires_at is not null and session_expires_at > redeemed_at
        and session_expires_at <= expires_at)
  )
);
create index candidate_invitations_interview_idx on public.candidate_invitations(interview_id, created_at desc);
alter table public.candidate_invitations enable row level security;
revoke all on table public.candidate_invitations from public, anon, authenticated, service_role;
create policy invitation_read_owned_interview on public.candidate_invitations for select to authenticated
  using (exists (select 1 from public.interviews as i where i.interview_id = candidate_invitations.interview_id));
grant select (id, interview_id, created_at, expires_at, revoked_at, redeemed_at)
  on public.candidate_invitations to authenticated;

create function recruiter_private.random_token() returns text
language sql volatile set search_path = ''
as $$
  select pg_catalog.replace(pg_catalog.gen_random_uuid()::text || pg_catalog.gen_random_uuid()::text, '-', '')
$$;
revoke all on function recruiter_private.random_token() from public, anon, authenticated, service_role;

create function public.issue_interview_invitation(p_interview_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := recruiter_private.actor_id();
  v_token text;
  v_invite public.candidate_invitations%rowtype;
begin
  if v_owner is null or not exists (
    select 1 from public.interviews as i where i.interview_id = p_interview_id and i.owner_id = v_owner
  ) then return null; end if;
  v_token := recruiter_private.random_token();
  insert into public.candidate_invitations (interview_id, token_hash, expires_at)
    values (p_interview_id, pg_catalog.sha256(pg_catalog.convert_to(v_token, 'UTF8')), now() + interval '30 days')
    returning * into v_invite;
  return jsonb_build_object('id', v_invite.id, 'token', v_token, 'expiresAt', v_invite.expires_at);
end
$$;

create function public.revoke_interview_invitation(p_interview_id uuid, p_invitation_id uuid) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  update public.candidate_invitations as c
  set revoked_at = coalesce(c.revoked_at, now())
  from public.interviews as i
  where c.id = p_invitation_id and c.interview_id = p_interview_id and i.interview_id = c.interview_id
    and i.owner_id = recruiter_private.actor_id();
  return found;
end
$$;

create function recruiter_private.candidate_questions(p_value jsonb) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare v_questions jsonb := p_value;
begin
  if jsonb_typeof(v_questions) = 'string' then
    begin
      v_questions := (v_questions #>> '{}')::jsonb;
    exception when invalid_text_representation then
      return '[]'::jsonb;
    end;
  end if;
  if jsonb_typeof(v_questions) = 'object' then v_questions := v_questions -> 'interviewQuestions'; end if;
  if jsonb_typeof(v_questions) is distinct from 'array' then return '[]'::jsonb; end if;

  return (select coalesce(jsonb_agg(jsonb_build_object('question', q.question) order by q.position), '[]'::jsonb)
    from (
      select left(trim(coalesce(value ->> 'question', value ->> 'Interviewquestion')), 350) as question, position
      from jsonb_array_elements(v_questions) with ordinality as elements(value, position)
      where jsonb_typeof(coalesce(value -> 'question', value -> 'Interviewquestion')) = 'string'
        and trim(coalesce(value ->> 'question', value ->> 'Interviewquestion')) <> ''
      order by position limit 20
    ) as q);
end
$$;
revoke all on function recruiter_private.candidate_questions(jsonb) from public, anon, authenticated, service_role;

create function recruiter_private.candidate_details(p_interview_id uuid) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object('interview_id', i.interview_id, 'jobPosition', left(i."jobPosition", 160),
    'duration', left(i.duration, 20), 'questionList', recruiter_private.candidate_questions(i."questionList"))
  from public.interviews as i where i.interview_id = p_interview_id
$$;
revoke all on function recruiter_private.candidate_details(uuid) from public, anon, authenticated, service_role;

-- The row lock ensures only one concurrent exchange can mint a candidate session.
create function public.redeem_interview_invitation(p_interview_id uuid, p_token text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_invite public.candidate_invitations%rowtype;
  v_session text;
  v_now timestamptz;
  v_expires timestamptz;
begin
  if p_token is null or length(p_token) <> 64 or p_token !~ '^[0-9a-f]+$' then
    return '{"status":"invalid"}'::jsonb;
  end if;
  select c.* into v_invite from public.candidate_invitations as c
    where c.interview_id = p_interview_id and c.token_hash = pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8'))
    for update;
  if not found then return '{"status":"invalid"}'::jsonb; end if;

  v_now := clock_timestamp();
  if v_invite.revoked_at is not null then return '{"status":"revoked"}'::jsonb; end if;
  if v_invite.expires_at <= v_now then return '{"status":"expired"}'::jsonb; end if;
  if v_invite.redeemed_at is not null then return '{"status":"used"}'::jsonb; end if;

  v_session := recruiter_private.random_token();
  v_expires := least(v_invite.expires_at, v_now + interval '1 day');
  update public.candidate_invitations set redeemed_at = v_now, session_expires_at = v_expires,
    session_hash = pg_catalog.sha256(pg_catalog.convert_to(v_session, 'UTF8'))
    where id = v_invite.id;
  return jsonb_build_object('status', 'ok', 'session', v_session, 'expiresAt', v_expires,
    'interview', recruiter_private.candidate_details(p_interview_id));
end
$$;

create function public.read_candidate_interview(p_interview_id uuid, p_session text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_invite public.candidate_invitations%rowtype;
begin
  if p_session is null or length(p_session) <> 64 or p_session !~ '^[0-9a-f]+$' then
    return '{"status":"invalid"}'::jsonb;
  end if;
  select c.* into v_invite from public.candidate_invitations as c
    where c.interview_id = p_interview_id and c.session_hash = pg_catalog.sha256(pg_catalog.convert_to(p_session, 'UTF8'));
  if not found then return '{"status":"invalid"}'::jsonb; end if;
  if v_invite.revoked_at is not null then return '{"status":"revoked"}'::jsonb; end if;
  if v_invite.expires_at <= now() or v_invite.session_expires_at <= now() then return '{"status":"expired"}'::jsonb; end if;
  return jsonb_build_object('status', 'ok', 'interview', recruiter_private.candidate_details(p_interview_id));
end
$$;

revoke all on function public.issue_interview_invitation(uuid), public.revoke_interview_invitation(uuid, uuid),
  public.redeem_interview_invitation(uuid, text), public.read_candidate_interview(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.issue_interview_invitation(uuid), public.revoke_interview_invitation(uuid, uuid) to authenticated;
grant execute on function public.redeem_interview_invitation(uuid, text), public.read_candidate_interview(uuid, text) to anon;

notify pgrst, 'reload schema';
commit;
