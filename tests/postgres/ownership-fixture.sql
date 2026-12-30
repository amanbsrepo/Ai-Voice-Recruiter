insert into recruiter_private.legacy_interview_owners (interview_id, owner_id) values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002'),
  ('20000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000003');
do $$
begin
  begin
    insert into recruiter_private.legacy_interview_owners (interview_id, owner_id) values
      ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002');
    raise exception 'Ambiguous ownership was accepted';
  exception when unique_violation then null;
  end;
end
$$;
