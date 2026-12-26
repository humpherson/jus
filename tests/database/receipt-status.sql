-- Test the explicit backend read privilege without depending on hosted defaults.
begin;
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000099');
insert into public.mcp_replays(user_id,ticket_id,result) values
  ('00000000-0000-4000-8000-000000000099','30000000-0000-4000-8000-000000000099','{"status":"saved","action":"delete","day":"2026-12-26"}');
set local role service_role;
do $$ begin
  if not exists(select 1 from public.mcp_replays where ticket_id='30000000-0000-4000-8000-000000000099') then raise exception 'Backend cannot read receipts'; end if;
end $$;
reset role;
set local role authenticated;
do $$ begin
  begin perform * from public.mcp_replays; raise exception 'Authenticated receipt read allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
  begin perform * from public.mcp_replays; raise exception 'Anonymous receipt read allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
