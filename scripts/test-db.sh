#!/usr/bin/env bash
set -euo pipefail
# Requires local PostgreSQL 16+ binaries; never connects to configured remote DBs.
task_db_dir=$(mktemp -d /tmp/jus-db.XXXXXX)
task_db_port=55439
cleanup() { pg_ctl -D "$task_db_dir/data" -m immediate stop >/dev/null 2>&1 || true; }
trap cleanup EXIT
initdb -D "$task_db_dir/data" -U postgres --auth=trust --no-locale --encoding=UTF8 >/dev/null
pg_ctl -D "$task_db_dir/data" -l "$task_db_dir/server.log" -o "-h 127.0.0.1 -p $task_db_port -k $task_db_dir" start >/dev/null
psql -X -h 127.0.0.1 -p "$task_db_port" -U postgres -v ON_ERROR_STOP=1 -f tests/database/bootstrap.sql >/dev/null
psql -X -h 127.0.0.1 -p "$task_db_port" -U postgres -v ON_ERROR_STOP=1 -f supabase/migrations/202612210001_mood_entries.sql >/dev/null
psql -X -h 127.0.0.1 -p "$task_db_port" -U postgres -v ON_ERROR_STOP=1 -f supabase/migrations/202612230001_mcp.sql >/dev/null
psql -X -h 127.0.0.1 -p "$task_db_port" -U postgres -v ON_ERROR_STOP=1 -f supabase/migrations/202612260001_mcp_receipt_status.sql >/dev/null
psql -X -h 127.0.0.1 -p "$task_db_port" -U postgres -v ON_ERROR_STOP=1 -f tests/database/ask-default-grants.sql >/dev/null
psql -X -h 127.0.0.1 -p "$task_db_port" -U postgres -v ON_ERROR_STOP=1 -f supabase/migrations/202612290001_ask_jus.sql >/dev/null
psql -X -h 127.0.0.1 -p "$task_db_port" -U postgres -v ON_ERROR_STOP=1 -f supabase/migrations/202612300001_ask_function_grants.sql >/dev/null
psql -X -h 127.0.0.1 -p "$task_db_port" -U postgres -v ON_ERROR_STOP=1 -f supabase/migrations/202612300002_ask_daily_reset.sql >/dev/null
psql -X -h 127.0.0.1 -p "$task_db_port" -U postgres -v ON_ERROR_STOP=1 -f supabase/migrations/202612300003_ask_batch_changes.sql >/dev/null
psql -X -h 127.0.0.1 -p "$task_db_port" -U postgres -v ON_ERROR_STOP=1 -f tests/database/ask-batch.sql >/dev/null
psql -X -h 127.0.0.1 -p "$task_db_port" -U postgres -v ON_ERROR_STOP=1 -f tests/database/ask-grants.sql >/dev/null
psql -X -h 127.0.0.1 -p "$task_db_port" -U postgres -v ON_ERROR_STOP=1 -f tests/database/ask.sql >/dev/null
psql -X -h 127.0.0.1 -p "$task_db_port" -U postgres -v ON_ERROR_STOP=1 -f tests/database/ask-daily-reset.sql >/dev/null
psql -X -h 127.0.0.1 -p "$task_db_port" -U postgres -v ON_ERROR_STOP=1 -f tests/database/receipt-status.sql >/dev/null
psql -X -h 127.0.0.1 -p "$task_db_port" -U postgres -v ON_ERROR_STOP=1 -f tests/database/security.sql >/dev/null
psql -X -h 127.0.0.1 -p "$task_db_port" -U postgres -v ON_ERROR_STOP=1 -f tests/database/mcp.sql >/dev/null
psql -X -h 127.0.0.1 -p "$task_db_port" -U postgres -v ON_ERROR_STOP=1 -f tests/database/account.sql >/dev/null
printf 'PASS: local PostgreSQL migration, owner RLS, grants, constraints, concurrency and cascade.\n'
