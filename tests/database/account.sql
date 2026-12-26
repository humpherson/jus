\set ON_ERROR_STOP on
begin;
insert into auth.users values ('00000000-0000-0000-0000-000000000011'),('00000000-0000-0000-0000-000000000012');
insert into public.mcp_clients(client_id,name,resource,enabled) values ('10000000-0000-0000-0000-000000000011','Shared client','https://api.example/mcp',true);
insert into public.journal_settings(user_id,timezone) select id,'Europe/London' from auth.users where id in ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000012');
insert into public.mood_entries(user_id,day,mood,note) select id,'2026-01-01','amber','Synthetic account test' from auth.users where id in ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000012');
insert into public.mcp_connections(user_id,client_id) select id,'10000000-0000-0000-0000-000000000011' from auth.users where id in ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000012');
insert into public.mcp_replays(user_id,ticket_id,result) select id,gen_random_uuid(),'{"status":"saved"}' from auth.users where id in ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000012');
insert into public.mcp_rate_limits(user_id,bucket,minute,requests) select id,'read',date_trunc('minute',now()),1 from auth.users where id in ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000012');
delete from auth.users where id='00000000-0000-0000-0000-000000000011';
do $$ declare t text; v_count integer; begin
  foreach t in array array['journal_settings','mood_entries','mcp_connections','mcp_replays','mcp_rate_limits'] loop
    execute format('select count(*) from public.%I where user_id=$1',t) into v_count using '00000000-0000-0000-0000-000000000011'::uuid;
    if v_count<>0 then raise exception 'Deleted account remains in %',t; end if;
    execute format('select count(*) from public.%I where user_id=$1',t) into v_count using '00000000-0000-0000-0000-000000000012'::uuid;
    if v_count<>1 then raise exception 'Other account changed in %',t; end if;
  end loop;
  if not exists(select 1 from public.mcp_clients where client_id='10000000-0000-0000-0000-000000000011') then raise exception 'Shared registration deleted'; end if;
end $$;
rollback;
