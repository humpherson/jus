\set ON_ERROR_STOP on
begin;
insert into auth.users values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
insert into public.mcp_clients(client_id,name,resource,enabled) values ('10000000-0000-0000-0000-000000000001','jus. ChatGPT','https://api.example.com/mcp',true);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.get_or_create_journal_timezone('Europe/London');
select public.mcp_connect('10000000-0000-0000-0000-000000000001');
insert into public.mood_entries(user_id,day,mood,note) values ('00000000-0000-0000-0000-000000000001','2026-01-01','green','Private A');
select set_config('request.jwt.claims',jsonb_build_object('client_id','10000000-0000-0000-0000-000000000001','jus_connection_version',(select version::text from public.mcp_connections where user_id=auth.uid()))::text,true);
do $$ begin
  if not public.mcp_allowed() or (select count(*) from public.mood_entries)<>1 then raise exception 'Approved OAuth cannot read its entries'; end if;
  begin insert into public.mood_entries(user_id,day,mood) values(auth.uid(),'2026-01-02','red'); raise exception 'OAuth direct insert allowed'; exception when insufficient_privilege then null; end;
  update public.mood_entries set note='Unauthorized';
  if found then raise exception 'OAuth direct update allowed'; end if;
  delete from public.mood_entries;
  if found then raise exception 'OAuth direct delete allowed'; end if;
  begin perform public.mcp_connect('10000000-0000-0000-0000-000000000001'); raise exception 'OAuth self-consent allowed'; exception when insufficient_privilege then null; end;
  begin perform public.mcp_disconnect('10000000-0000-0000-0000-000000000001'); raise exception 'OAuth connection mutation allowed'; exception when insufficient_privilege then null; end;
  begin perform public.mcp_commit(auth.uid(),'10000000-0000-0000-0000-000000000001',gen_random_uuid(),gen_random_uuid(),now()+interval '5 minutes','delete','2026-01-01',null,null,1,now()); raise exception 'OAuth commit RPC bypass allowed'; exception when insufficient_privilege then null; end;
  for i in 1..60 loop if not public.mcp_take_rate('read') then raise exception 'Read limit too low'; end if; end loop;
  if public.mcp_take_rate('read') then raise exception 'Read rate limit bypass'; end if;
  for i in 1..10 loop if not public.mcp_take_rate('confirm') then raise exception 'Confirm limit too low'; end if; end loop;
  if public.mcp_take_rate('confirm') then raise exception 'Confirm rate limit bypass'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$ begin
  if public.mcp_allowed() or exists(select 1 from public.mood_entries) or exists(select 1 from public.mcp_connections) then raise exception 'Unconnected B read A'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select set_config('request.jwt.claims','{"client_id":"10000000-0000-0000-0000-000000000002"}',true);
do $$ begin if public.mcp_allowed() or exists(select 1 from public.mood_entries) then raise exception 'Unapproved client read allowed'; end if; end $$;
reset role;
-- Exercise the backend-only atomic RPC with real grants, not a mocked DB.
do $$ declare v_version uuid; v_result jsonb; v_created timestamptz; begin
  select version into v_version from public.mcp_connections where user_id='00000000-0000-0000-0000-000000000001';
  select created_at into v_created from public.mood_entries where day='2026-01-01';
  if not has_function_privilege('service_role','public.mcp_commit(uuid,uuid,uuid,uuid,timestamptz,text,date,text,text,integer,timestamptz)','execute') then raise exception 'Backend commit grant missing'; end if;
  if public.mcp_cancel('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',v_version,'20000000-0000-0000-0000-000000000009',now()+interval '5 minutes')->>'status'<>'cancelled' then raise exception 'Cancellation failed'; end if;
  if public.mcp_commit('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',v_version,'20000000-0000-0000-0000-000000000009',now()+interval '5 minutes','delete','2026-01-01',null,null,1,v_created)->>'status'<>'cancelled' then raise exception 'Cancelled preview committed'; end if;
  v_result := public.mcp_commit('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',v_version,'20000000-0000-0000-0000-000000000001',now()+interval '5 minutes','update','2026-01-01','amber','Confirmed',1,v_created);
  if (v_result->>'revision')::integer<>2 then raise exception 'Confirmed update failed'; end if;
  if public.mcp_commit('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',v_version,'20000000-0000-0000-0000-000000000001',now()+interval '5 minutes','update','2026-01-01','amber','Confirmed',1,v_created)<>v_result then raise exception 'Retry is not idempotent'; end if;
  if (select count(*) from public.mcp_replays where ticket_id='20000000-0000-0000-0000-000000000001')<>1 then raise exception 'Duplicate replay ledger entry'; end if;
  begin perform public.mcp_commit('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',v_version,gen_random_uuid(),now()+interval '5 minutes','delete','2026-01-01',null,null,1,v_created); raise exception 'Stale delete allowed'; exception when serialization_failure then null; end;
  begin perform public.mcp_commit('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',v_version,gen_random_uuid(),now()-interval '1 minute','delete','2026-01-01',null,null,2,v_created); raise exception 'Expired preview allowed'; exception when check_violation then null; end;
  begin perform public.mcp_commit('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',v_version,gen_random_uuid(),now()+interval '5 minutes','create','9999-01-01','green','',null,null); raise exception 'Future entry allowed'; exception when check_violation then null; end;
  perform public.mcp_commit('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',v_version,gen_random_uuid(),now()+interval '5 minutes','delete','2026-01-01',null,null,2,v_created);
  perform public.mcp_commit('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',v_version,gen_random_uuid(),now()+interval '5 minutes','create','2026-01-01','red','New entry',null,null);
  -- Even when a recreated row has revision 1, its identity must match the preview.
  update public.mood_entries set created_at=now()+interval '1 microsecond' where day='2026-01-01';
  begin perform public.mcp_commit('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',v_version,gen_random_uuid(),now()+interval '5 minutes','delete','2026-01-01',null,null,1,v_created-interval '1 second'); raise exception 'Recreated entry changed by stale preview'; exception when serialization_failure then null; end;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{}',true);
select public.mcp_disconnect('10000000-0000-0000-0000-000000000001');
select set_config('request.jwt.claims',jsonb_build_object('client_id','10000000-0000-0000-0000-000000000001','jus_connection_version',(select version::text from public.mcp_connections where user_id=auth.uid()))::text,true);
do $$ begin
  if public.mcp_allowed() or exists(select 1 from public.mood_entries) then raise exception 'Revoked access still allowed'; end if;
end $$;
-- Reconnecting must not resurrect a previously issued access token.
select set_config('request.jwt.claims','{}',true);
select public.mcp_connect('10000000-0000-0000-0000-000000000001');
select set_config('request.jwt.claims','{"client_id":"10000000-0000-0000-0000-000000000001","jus_connection_version":"00000000-0000-0000-0000-000000000000"}',true);
do $$ begin if public.mcp_allowed() or exists(select 1 from public.mood_entries) then raise exception 'Old token resurrected after reconnect'; end if; end $$;
select set_config('request.jwt.claims','{}',true);
select public.mcp_disconnect('10000000-0000-0000-0000-000000000001');
reset role;
do $$ declare v_version uuid; begin
  select version into v_version from public.mcp_connections where user_id='00000000-0000-0000-0000-000000000001';
  begin perform public.mcp_commit('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',v_version,gen_random_uuid(),now()+interval '5 minutes','delete','2026-01-01',null,null,1,now()); raise exception 'Revoked commit allowed'; exception when insufficient_privilege then null; end;
  if public.mcp_access_token_hook('{"claims":{"aud":"authenticated"}}')->'claims'->>'aud'<>'authenticated' then raise exception 'Website audience changed'; end if;
  if public.mcp_access_token_hook('{"claims":{"aud":"authenticated","client_id":"10000000-0000-0000-0000-000000000001"}}')->'claims'->>'aud'<>'https://api.example.com/mcp' then raise exception 'OAuth audience not configured'; end if;
end $$;
set local role anon;
do $$ begin
  begin perform * from public.mcp_connections; raise exception 'Anonymous grants access'; exception when insufficient_privilege then null; end;
  begin perform public.mcp_commit(null,null,null,null,null,null,null,null,null,null,null); raise exception 'Anonymous commit'; exception when insufficient_privilege then null; end;
end $$;
reset role;
delete from auth.users where id='00000000-0000-0000-0000-000000000001';
do $$ begin if exists(select 1 from public.mcp_connections) or exists(select 1 from public.mcp_replays) or exists(select 1 from public.mcp_rate_limits) then raise exception 'MCP account cascade failed'; end if; end $$;
rollback;
