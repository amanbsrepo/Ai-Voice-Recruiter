insert into auth.users (id, email, email_confirmed_at) values
  ('10000000-0000-4000-8000-000000000001', 'one@example.test', now()),
  ('10000000-0000-4000-8000-000000000002', 'two@example.test', now()),
  ('10000000-0000-4000-8000-000000000003', 'unconfirmed@example.test', null);
insert into auth.users (id, is_anonymous) values ('10000000-0000-4000-8000-000000000004', true);

insert into public."Users" (name, email, cv_file_path)
values ('Legacy Profile', 'one@example.test', 'synthetic/file.pdf');
insert into public.interviews (interview_id, "jobPosition", "jobDescription", "userEmail", duration, "questionList") values
  ('20000000-0000-4000-8000-000000000001', 'First synthetic interview', 'Owner-only description',
    'two@example.test', '15 Min', '[{"question":"Synthetic question","type":"Technical","private":"excluded"}]'),
  ('20000000-0000-4000-8000-000000000002', 'Second synthetic interview', 'Owner-only description',
    'one@example.test', '15 Min', '[]'),
  ('20000000-0000-4000-8000-000000000003', 'Unmapped spoofed owner', null, 'one@example.test', '15 Min', '[]'),
  ('20000000-0000-4000-8000-000000000004', 'Unconfirmed mapping', null, 'unconfirmed@example.test', '15 Min', '[]');
insert into public.interview_results (interview_id, fullname)
select interview_id, 'Synthetic applicant' from public.interviews;
insert into public."interview-feedback" (interview_id, feedback)
select interview_id, '{"summary":"Synthetic feedback"}' from public.interviews;
insert into public."Recommended People" (first_interview_id, "userName")
values ('20000000-0000-4000-8000-000000000001', 'Historical synthetic record');

alter table public.interviews enable row level security;
create policy legacy_custom_permissive on public.interviews for all to public using (true) with check (true);
grant select ("resumeText") on public.interviews to anon, authenticated;
grant select (cv_file_path) on public."Users" to authenticated;
