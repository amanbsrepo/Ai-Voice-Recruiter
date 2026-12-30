#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
test_root="$(mktemp -d /tmp/voice-phase1b-pg.XXXXXX)"
bin_dir="$(pg_config --bindir)"

pg() { env -i PATH="$bin_dir:/usr/bin:/bin" LC_ALL=C "$@"; }
cleanup() {
  if test -f "$test_root/data/postmaster.pid"; then
    pg "$bin_dir/pg_ctl" -D "$test_root/data" -m immediate -w stop >/dev/null
  fi
  rm -rf "$test_root"
}
trap cleanup EXIT

# No inherited libpq configuration, TCP listener, hosted URL, or shared socket.
pg "$bin_dir/initdb" -D "$test_root/data" --username=voice_phase1b --no-locale --encoding=UTF8 --auth-local=trust --auth-host=reject >/dev/null
mkdir "$test_root/socket"
if ! pg "$bin_dir/pg_ctl" -D "$test_root/data" -l "$test_root/postgres.log" \
    -o "-c listen_addresses='' -c unix_socket_directories=$test_root/socket -c log_statement=none" -w start >/dev/null; then
  sed -n '1,20p' "$test_root/postgres.log" >&2
  exit 1
fi

sql() {
  pg "$bin_dir/psql" -X -q -h "$test_root/socket" -U voice_phase1b -d postgres -v ON_ERROR_STOP=1 "$@"
}

sql -f "$root/tests/postgres/auth-fixture.sql"
migration="$root/supabase/migrations/20261222000100_base_and_lockdown.sql"
# Bootstrap the exact legacy table definitions, then seed intentionally permissive policies.
sed '/^create schema if not exists recruiter_private;/,$d' "$migration" | sed '/^begin;$/d' | sql
sql -f "$root/tests/postgres/legacy-fixture.sql"
sql -f "$migration"
sql -f "$root/tests/postgres/ownership-fixture.sql"
sql -f "$root/supabase/migrations/20261222000200_recruiter_isolation.sql"
sql -f "$root/supabase/migrations/20261222000300_candidate_invitations.sql"
sql -f "$root/supabase/migrations/20261222000400_voice_attempts.sql"
sql -f "$root/supabase/migrations/20261222000500_agent_checkpoint_threads.sql"
sql -f "$root/supabase/migrations/20261222000600_observation_review.sql"
sql -f "$root/supabase/migrations/20261222000700_interview_configuration.sql"
sql -f "$root/supabase/migrations/20261222000800_staging_live_voice.sql"
sql -f "$root/supabase/migrations/20261222000900_observation_recovery.sql"
sql -f "$root/tests/postgres/isolation.sql" -f "$root/tests/postgres/voice.sql" -f "$root/tests/postgres/live-voice.sql"
cd "$root"
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON tests/checkpoints-postgres.mjs "$test_root/socket"
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON tests/observation-review-postgres.mjs "$test_root/socket"
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON tests/observation-recovery-postgres.mjs "$test_root/socket"

# Also prove that the complete migration chain succeeds against an empty application schema.
pg "$bin_dir/createdb" -h "$test_root/socket" -U voice_phase1b voice_fresh
fresh() {
  pg "$bin_dir/psql" -X -q -h "$test_root/socket" -U voice_phase1b -d voice_fresh -v ON_ERROR_STOP=1 "$@"
}
sed '/^create role /d' "$root/tests/postgres/auth-fixture.sql" | fresh
for file in "$root"/supabase/migrations/*.sql; do fresh -f "$file"; done
echo 'Phase 1B isolation, Phase 5 voice lifecycle and RLS, and fresh PostgreSQL migration checks passed.'
