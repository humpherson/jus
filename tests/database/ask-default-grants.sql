-- Reproduce hosted Supabase's direct API-role grants for newly created functions.
-- Apply before Ask migrations, in the disposable test database only.
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
