begin;

-- Profiles are tied to Auth UUIDs. Legacy Users (including storage paths) stays private.
create table public.recruiter_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text check (char_length(name) <= 160),
  picture text check (char_length(picture) <= 2048),
  created_at timestamptz not null default now()
);
alter table public.recruiter_profiles enable row level security;
revoke all on table public.recruiter_profiles from public, anon, authenticated, service_role;

-- Check the trusted Auth row, including confirmation for non-anonymous accounts.
create function recruiter_private.actor_id() returns uuid
language sql stable security definer set search_path = ''
as $$
  select u.id from auth.users as u
  where u.id = (select auth.uid())
    and not u.is_anonymous and u.email_confirmed_at is not null
$$;
revoke all on function recruiter_private.actor_id() from public, anon, authenticated, service_role;
grant usage on schema recruiter_private to authenticated;
grant execute on function recruiter_private.actor_id() to authenticated;

-- An unmapped row retains a NULL owner and remains invisible to every application role.
update public.interviews as i
set owner_id = m.owner_id
from recruiter_private.legacy_interview_owners as m
join auth.users as u on u.id = m.owner_id and not u.is_anonymous and u.email_confirmed_at is not null
where i.interview_id = m.interview_id and i.owner_id is null;

alter table public.interviews alter column owner_id set default recruiter_private.actor_id();
-- Guard the retained round relationship without trusting or discarding existing orphan values.
alter table public.interviews add constraint interview_original_fk
  foreign key ("originalInterviewId") references public.interviews(interview_id) on delete set null not valid;
create index interviews_owner_created_idx on public.interviews(owner_id, created_at desc);
create index interviews_original_idx on public.interviews("originalInterviewId") where "originalInterviewId" is not null;
create index interview_feedback_parent_idx on public."interview-feedback"(interview_id);

create policy profile_read_own on public.recruiter_profiles
  for select to authenticated using (user_id = (select recruiter_private.actor_id()));
create policy profile_create_own on public.recruiter_profiles
  for insert to authenticated with check (user_id = (select recruiter_private.actor_id()));
create policy profile_update_own on public.recruiter_profiles
  for update to authenticated using (user_id = (select recruiter_private.actor_id()))
  with check (user_id = (select recruiter_private.actor_id()));
grant select (user_id, name, picture, created_at), insert (user_id, name, picture),
  update (name, picture) on public.recruiter_profiles to authenticated;

create policy interview_read_own on public.interviews
  for select to authenticated using (owner_id = (select recruiter_private.actor_id()));
create policy interview_create_own on public.interviews
  for insert to authenticated with check (
    owner_id = (select recruiter_private.actor_id()) and not "isSecondRound"
      and "originalInterviewId" is null
  );
create policy interview_delete_own on public.interviews
  for delete to authenticated using (owner_id = (select recruiter_private.actor_id()));
grant select (interview_id, created_at, "jobPosition", "jobDescription", duration, type, "questionList"),
  insert (interview_id, "jobPosition", "jobDescription", duration, type, "questionList"),
  delete on public.interviews to authenticated;

create policy results_read_owned_interview on public.interview_results for select to authenticated
  using (exists (select 1 from public.interviews as i where i.interview_id = interview_results.interview_id));
grant select (id, interview_id, fullname, completed_at, conversation_transcript)
  on public.interview_results to authenticated;

create policy feedback_read_owned_interview on public."interview-feedback" for select to authenticated
  using (exists (select 1 from public.interviews as i where i.interview_id = "interview-feedback".interview_id));
grant select (id, interview_id, created_at, feedback) on public."interview-feedback" to authenticated;

-- No application grants on legacy Users, Recommended People or the owner mapping.
notify pgrst, 'reload schema';
commit;
