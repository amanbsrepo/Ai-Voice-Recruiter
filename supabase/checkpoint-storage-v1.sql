-- Execute as the local schema owner after PostgresSaver.setup().
begin;

do $$
declare name text;
begin
  foreach name in array array['checkpoints','checkpoint_blobs','checkpoint_writes'] loop
    execute format('alter table agent_checkpoint.%I enable row level security',name);
    if not exists (
      select 1 from pg_constraint where conname='phase6_thread'
        and conrelid=to_regclass(format('agent_checkpoint.%I',name))
    ) then
      execute format('alter table agent_checkpoint.%I add constraint phase6_thread foreign key (thread_id)
        references agent_checkpoint.threads(thread_id) on delete cascade',name);
    end if;
    execute format('drop policy if exists phase6_access on agent_checkpoint.%I',name);
    execute format('create policy phase6_access on agent_checkpoint.%I to voice_checkpoint_runtime
      using (agent_checkpoint.can_access(thread_id)) with check (agent_checkpoint.can_access(thread_id))',name);
    execute format('revoke all on agent_checkpoint.%I from public, anon, authenticated, service_role, voice_checkpoint_runtime',name);
    execute format('grant select, insert, update on agent_checkpoint.%I to voice_checkpoint_runtime',name);
  end loop;
end $$;

revoke all on agent_checkpoint.checkpoint_migrations from public, anon, authenticated, service_role, voice_checkpoint_runtime;
commit;
