create function pg_temp.check_it(ok boolean, label text) returns void
language plpgsql set search_path = ''
as $$
begin
  if ok is not true then raise exception 'Failed: %', label; end if;
end
$$;

create function pg_temp.denied(command text) returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  execute command;
  raise exception 'Expected insufficient_privilege for %', command;
exception when insufficient_privilege then null;
end
$$;

grant execute on function pg_temp.check_it(boolean, text), pg_temp.denied(text) to anon, authenticated;

create temp table cases (name text primary key, value jsonb);
grant select, insert, update on cases to authenticated, anon;
create temp table scope (
  a uuid not null, b uuid not null, a_interview uuid not null, b_interview uuid not null, new_interview uuid not null
);
insert into scope values (
  '10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002',
  '20000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002',
  '20000000-0000-4000-8000-000000000005'
);
grant select on scope to authenticated, anon;

create table public.phase1b_acl_probe (id bigint generated always as identity);
create function public.phase1b_acl_probe() returns int language sql as $$ select 1 $$;
select pg_temp.check_it(not has_table_privilege('anon', 'public.phase1b_acl_probe', 'SELECT'), 'new tables have no anonymous grants');
select pg_temp.check_it(not has_sequence_privilege('authenticated', 'public.phase1b_acl_probe_id_seq', 'USAGE'), 'new sequences have no default grants');
select pg_temp.check_it(not has_function_privilege('anon', 'public.phase1b_acl_probe()', 'EXECUTE'), 'new functions require explicit execution grants');
drop function public.phase1b_acl_probe();
drop table public.phase1b_acl_probe;

select pg_temp.check_it((select count(*) = 2 from public.interviews where owner_id is null), 'unverified and unconfirmed records quarantined');
select pg_temp.check_it(not exists (
  select 1 from pg_policies where schemaname = 'public' and policyname = 'legacy_custom_permissive'
), 'custom permissive legacy policy was removed');
select pg_temp.check_it(not has_column_privilege('authenticated', 'public.interviews', 'resumeText', 'SELECT'), 'legacy column ACL removed');
select pg_temp.check_it(not has_table_privilege('service_role', 'public.interviews', 'SELECT'), 'application has no service role data grant');

set role anon;
select pg_temp.denied('select interview_id from public.interviews');
select pg_temp.denied('select user_id from public.recruiter_profiles');
select pg_temp.denied('select id from public.interview_results');
select pg_temp.denied('select id from public."interview-feedback"');
select pg_temp.denied('select id from public.candidate_invitations');
select pg_temp.denied('select id from public."Users"');
select pg_temp.denied('select id from public."Recommended People"');
select pg_temp.denied('select public.issue_interview_invitation(null)');
select pg_temp.denied('select public.revoke_interview_invitation(null,null)');
select pg_temp.check_it(public.read_candidate_interview((select a_interview from scope), null)->>'status' = 'invalid', 'UUID alone grants no access');
select pg_temp.check_it(public.redeem_interview_invitation((select a_interview from scope), repeat('0',64))->>'status' = 'invalid', 'unknown token');
reset role;

set role authenticated;
set request.jwt.claim.sub = '10000000-0000-4000-8000-000000000001';
insert into public.recruiter_profiles (user_id, name) select a, 'Recruiter One' from scope;
insert into public.recruiter_profiles (user_id, name) select a, 'Recruiter One Updated' from scope
  on conflict (user_id) do update set name = excluded.name;
select pg_temp.check_it((select name from public.recruiter_profiles) = 'Recruiter One Updated', 'self-profile upsert');
select pg_temp.denied('insert into public.recruiter_profiles (user_id) select b from pg_temp.scope');
select pg_temp.check_it((select count(*) from public.interviews) = 1, 'only the curated A interview visible');
select pg_temp.check_it(exists(select 1 from public.interviews where interview_id = (select a_interview from scope)), 'audited ownership wins over spoofed email');
select pg_temp.check_it((select count(*) from public.interview_results) = 1, 'results inherit owned interview');
select pg_temp.check_it((select count(*) from public."interview-feedback") = 1, 'feedback inherits owned interview');
select pg_temp.denied('select cv_file_path from public."Users"');
select pg_temp.denied('select id from public."Recommended People"');
select pg_temp.denied('insert into public.interview_results (interview_id) select a_interview from pg_temp.scope');
select pg_temp.denied('insert into public."interview-feedback" (interview_id) select a_interview from pg_temp.scope');
select pg_temp.denied('insert into public.interviews (interview_id, owner_id) select new_interview, b from pg_temp.scope');
select pg_temp.denied('insert into public.interviews (interview_id, "userEmail") select new_interview, ''viewer@example.test'' from pg_temp.scope');
select pg_temp.denied('update public.interviews set "jobPosition" = ''Modified''');
with removed as (
  delete from public.interviews where interview_id = (select b_interview from scope) returning interview_id
) select pg_temp.check_it((select count(*) = 0 from removed), 'cross-recruiter delete ignored');
insert into public.interviews (interview_id, "jobPosition", duration, "questionList")
  select new_interview, 'Published synthetic interview', '15 Min', '[]' from scope
  on conflict (interview_id) do nothing;
select pg_temp.check_it((select count(*) from public.interviews) = 2, 'own new publication visible');
select pg_temp.check_it(public.issue_interview_invitation((select b_interview from scope)) is null, 'A cannot issue invitation for B');
insert into cases select 'valid', public.issue_interview_invitation(a_interview) from scope;
insert into cases select 'expired', public.issue_interview_invitation(a_interview) from scope;
insert into cases select 'revoked', public.issue_interview_invitation(a_interview) from scope;
insert into cases select 'cascade', public.issue_interview_invitation(new_interview) from scope;
select pg_temp.check_it((select count(*) from public.candidate_invitations) = 4, 'A sees only own invitation metadata');
select pg_temp.denied('select token_hash from public.candidate_invitations');
select pg_temp.denied('select session_hash from public.candidate_invitations');
select pg_temp.denied('update public.candidate_invitations set revoked_at = now()');
select pg_temp.denied('insert into public.candidate_invitations (interview_id, token_hash, expires_at) select a_interview, null, now() from pg_temp.scope');
select pg_temp.check_it(public.revoke_interview_invitation(
  (select a_interview from scope), (select (value->>'id')::uuid from cases where name = 'revoked')
), 'A may revoke own invitation');
reset role;

-- Mutate the synthetic time only as the cluster administrator.
update public.candidate_invitations set created_at = now() - interval '31 days', expires_at = now() - interval '1 day'
where id = (select (value->>'id')::uuid from cases where name = 'expired');
select pg_temp.check_it(exists(
  select 1 from public.candidate_invitations where token_hash =
    (select sha256(convert_to(value->>'token', 'UTF8')) from cases where name = 'valid')
), 'database stores the invite hash');

set role authenticated;
set request.jwt.claim.sub = '10000000-0000-4000-8000-000000000002';
insert into public.recruiter_profiles (user_id, name) select b, 'Recruiter Two' from scope;
select pg_temp.check_it((select count(*) from public.recruiter_profiles) = 1, 'B cannot read A profile');
with updated as (update public.recruiter_profiles set name = 'Denied' where user_id = (select a from scope) returning user_id)
select pg_temp.check_it((select count(*) = 0 from updated), 'B cannot update A profile');
select pg_temp.check_it((select count(*) from public.interviews) = 1, 'B sees own interview only');
select pg_temp.check_it((select count(*) from public.interview_results) = 1, 'B sees own candidate result only');
select pg_temp.check_it((select count(*) from public.candidate_invitations) = 0, 'B cannot enumerate A invitations');
select pg_temp.check_it(not public.revoke_interview_invitation(
  (select a_interview from scope), (select (value->>'id')::uuid from cases where name = 'valid')
), 'B cannot revoke A invitation');
reset role;

set role authenticated;
set request.jwt.claim.sub = '10000000-0000-4000-8000-000000000003';
select pg_temp.check_it((select count(*) from public.interviews) = 0, 'unconfirmed account denied');
select pg_temp.denied('insert into public.interviews (interview_id) values (gen_random_uuid())');
set request.jwt.claim.sub = '10000000-0000-4000-8000-000000000004';
select pg_temp.check_it((select count(*) from public.interviews) = 0, 'Supabase anonymous account denied');
select pg_temp.check_it(public.issue_interview_invitation((select a_interview from scope)) is null, 'anonymous Auth account cannot issue invite');
reset role;

set role anon;
set request.jwt.claim.sub = '';
select pg_temp.check_it(public.redeem_interview_invitation(
  (select b_interview from scope), (select value->>'token' from cases where name = 'valid')
)->>'status' = 'invalid', 'invitation bound to one interview');
select pg_temp.check_it(public.redeem_interview_invitation(
  (select a_interview from scope), (select value->>'token' from cases where name = 'expired')
)->>'status' = 'expired', 'expired invite denied');
select pg_temp.check_it(public.redeem_interview_invitation(
  (select a_interview from scope), (select value->>'token' from cases where name = 'revoked')
)->>'status' = 'revoked', 'revoked invite denied');
insert into cases select 'redemption', public.redeem_interview_invitation(
  (select a_interview from scope), (select value->>'token' from cases where name = 'valid')
);
select pg_temp.check_it((select value->>'status' from cases where name = 'redemption') = 'ok', 'authorized redemption');
select pg_temp.check_it((select value->'interview'->'questionList' from cases where name = 'redemption') =
  '[{"question":"Synthetic question"}]'::jsonb, 'direct RPC strips extra question keys');
select pg_temp.check_it((select count(*) from jsonb_object_keys((select value->'interview' from cases where name = 'redemption'))) = 4,
  'only four candidate fields');
select pg_temp.check_it(public.redeem_interview_invitation(
  (select a_interview from scope), (select value->>'token' from cases where name = 'valid')
)->>'status' = 'used', 'single-use replay blocked');
select pg_temp.check_it(public.read_candidate_interview(
  (select a_interview from scope), (select value->>'session' from cases where name = 'redemption')
)->>'status' = 'ok', 'redeemed browser can reload');
select pg_temp.check_it(public.read_candidate_interview(
  (select b_interview from scope), (select value->>'session' from cases where name = 'redemption')
)->>'status' = 'invalid', 'session cannot cross interview boundary');
select pg_temp.denied('select id from public.interview_results');
reset role;

update public.candidate_invitations set redeemed_at = now() - interval '2 hours', session_expires_at = now() - interval '1 hour'
where id = (select (value->>'id')::uuid from cases where name = 'valid');
set role anon;
select pg_temp.check_it(public.read_candidate_interview(
  (select a_interview from scope), (select value->>'session' from cases where name = 'redemption')
)->>'status' = 'expired', 'browser session expiration enforced');
reset role;

insert into public.interview_results (interview_id) select new_interview from scope;
insert into public."interview-feedback" (interview_id) select new_interview from scope;

set role authenticated;
set request.jwt.claim.sub = '10000000-0000-4000-8000-000000000001';
select pg_temp.check_it(public.revoke_interview_invitation(
  (select a_interview from scope), (select (value->>'id')::uuid from cases where name = 'valid')
), 'owner revocation invalidates an issued session');
with removed as (
  delete from public.interviews where interview_id = (select new_interview from scope) returning interview_id
) select pg_temp.check_it((select count(*) = 1 from removed), 'owner can delete interview');
reset role;
select pg_temp.check_it(not exists (
  select 1 from public.candidate_invitations where interview_id = (select new_interview from scope)
), 'invitation cascades when interview is deleted');
select pg_temp.check_it(not exists (
  select 1 from public.interview_results where interview_id = (select new_interview from scope)
), 'results cascade when interview is deleted');
select pg_temp.check_it(not exists (
  select 1 from public."interview-feedback" where interview_id = (select new_interview from scope)
), 'retained feedback cascades when interview is deleted');

set role anon;
select pg_temp.check_it(public.read_candidate_interview(
  (select a_interview from scope), (select value->>'session' from cases where name = 'redemption')
)->>'status' = 'revoked', 'revoked session denied');
reset role;

do $$
begin
  begin
    insert into public.candidate_invitations (interview_id, token_hash, expires_at)
      values ('20000000-0000-4000-8000-000000000099', sha256('synthetic'::bytea), now() + interval '1 day');
    raise exception 'Missing parent interview was accepted';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into public.candidate_invitations (interview_id, token_hash, expires_at, redeemed_at, session_hash)
      values ((select a_interview from pg_temp.scope), sha256('synthetic'::bytea), now() + interval '1 day', now(), sha256('synthetic'::bytea));
    raise exception 'Partial redemption was accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.interviews (interview_id, "originalInterviewId")
      values (gen_random_uuid(), '20000000-0000-4000-8000-000000000099');
    raise exception 'Missing first interview was accepted';
  exception when foreign_key_violation then null;
  end;
end
$$;
