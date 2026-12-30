\set ON_ERROR_STOP on
begin;
insert into auth.users values ('00000000-0000-4000-8000-000000000091'),('00000000-0000-4000-8000-000000000092');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000091',true);
select set_config('request.jwt.claims','{"role":"authenticated"}',true);
select public.get_or_create_journal_timezone('Europe/London');
select public.ask_set_consent(true);
insert into public.ask_threads(id,user_id,name) values('10000000-0000-4000-8000-000000000091',auth.uid(),'Synthetic private thread');
do $$ declare i jsonb; begin
  i:=public.ask_propose_change('create','2026-01-02','amber','Only after confirmation');
  if exists(select 1 from public.mood_entries where day='2026-01-02') then raise exception 'Proposal mutated journal'; end if;
  perform public.ask_confirm_change((i->>'id')::uuid);
  if not exists(select 1 from public.mood_entries where day='2026-01-02' and note='Only after confirmation') then raise exception 'Confirmation not applied'; end if;
  begin perform public.ask_confirm_change((i->>'id')::uuid); raise exception 'Replay accepted'; exception when raise_exception then if SQLERRM='Replay accepted' then raise; end if; end;
  i:=public.ask_propose_change('update','2026-01-02','green','New note');
  update public.mood_entries set note='Changed elsewhere' where day='2026-01-02';
  begin perform public.ask_confirm_change((i->>'id')::uuid); raise exception 'Stale accepted'; exception when raise_exception then if SQLERRM='Stale accepted' then raise; end if; end;
  i:=public.ask_propose_change('delete','2026-01-02');
  perform public.ask_set_consent(false);
  begin perform public.ask_confirm_change((i->>'id')::uuid); raise exception 'Revoked accepted'; exception when raise_exception then if SQLERRM='Revoked accepted' then raise; end if; end;
  perform public.ask_set_consent(true);
  begin perform public.ask_begin_run(auth.uid(),'10000000-0000-4000-8000-000000000091',gen_random_uuid(),'Forbidden',gen_random_uuid()); raise exception 'Browser controlled budget'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000092',true);
do $$ begin
  if exists(select 1 from public.ask_threads) or exists(select 1 from public.ask_consent) or exists(select 1 from public.ask_intents) then raise exception 'Cross-owner access'; end if;
  delete from public.ask_threads where id='10000000-0000-4000-8000-000000000091';
  if found then raise exception 'Cross-owner deletion'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000091',true);
select set_config('request.jwt.claims','{"client_id":"private-mcp"}',true);
do $$ begin
  if exists(select 1 from public.ask_threads) then raise exception 'MCP accessed Ask history'; end if;
  begin perform public.ask_set_consent(true); raise exception 'MCP consent'; exception when raise_exception then if SQLERRM='MCP consent' then raise; end if; end;
end $$;
reset role;
select set_config('request.jwt.claims','{}',true);
do $$ declare v uuid; r uuid; i integer; allocation bigint; begin
  select version into v from public.ask_consent where user_id='00000000-0000-4000-8000-000000000091';
  for i in 1..5 loop
    r:=gen_random_uuid();
    perform public.ask_begin_run('00000000-0000-4000-8000-000000000091','10000000-0000-4000-8000-000000000091',r,'Synthetic question',v);
    begin perform public.ask_begin_run('00000000-0000-4000-8000-000000000091','10000000-0000-4000-8000-000000000091',gen_random_uuid(),'Parallel',v); raise exception 'Concurrent accepted'; exception when raise_exception then if SQLERRM='Concurrent accepted' then raise; end if; end;
    perform public.ask_finish_run(r,100000,'complete');
    perform public.ask_finish_run(r,0,'complete'); -- cannot refund twice
  end loop;
  select allocated_micro into allocation from public.ask_budget;
  if allocation<>500000 then raise exception 'Wrong reconciliation %',allocation; end if;
  begin perform public.ask_begin_run('00000000-0000-4000-8000-000000000091','10000000-0000-4000-8000-000000000091',gen_random_uuid(),'Sixth',v); raise exception 'Daily bypass'; exception when raise_exception then if SQLERRM='Daily bypass' then raise; end if; end;
end $$;
delete from public.ask_threads where id='10000000-0000-4000-8000-000000000091';
do $$ begin
  if (select count(*) from public.ask_runs)<>5 then raise exception 'Deletion bypasses daily accounting'; end if;
  if exists(select 1 from public.ask_runs where prompt is not null or events<>'[]' or messages<>'[]' or artifact is not null) then raise exception 'Deleted conversation retained'; end if;
end $$;
-- Unknown provider usage keeps the reservation. Shared cap is global.
insert into public.ask_threads(id,user_id) values('10000000-0000-4000-8000-000000000092','00000000-0000-4000-8000-000000000092');
insert into public.ask_consent(user_id,enabled) values('00000000-0000-4000-8000-000000000092',true);
do $$ declare r uuid:=gen_random_uuid(); v uuid; begin
  select version into v from public.ask_consent where user_id='00000000-0000-4000-8000-000000000092';
  perform public.ask_begin_run('00000000-0000-4000-8000-000000000092','10000000-0000-4000-8000-000000000092',r,'Unknown usage',v);
  perform public.ask_finish_run(r,null,'uncertain');
  if (select allocated_micro from public.ask_budget)<>1200000 then raise exception 'Unknown usage refunded'; end if;
  update public.ask_budget set allocated_micro=49900000;
  begin perform public.ask_begin_run('00000000-0000-4000-8000-000000000092','10000000-0000-4000-8000-000000000092',gen_random_uuid(),'Over budget',v); raise exception 'Cap bypass'; exception when raise_exception then if SQLERRM='Cap bypass' then raise; end if; end;
end $$;
delete from auth.users where id='00000000-0000-4000-8000-000000000091';
do $$ begin
  if exists(select 1 from public.ask_runs where user_id='00000000-0000-4000-8000-000000000091') or exists(select 1 from public.ask_consent where user_id='00000000-0000-4000-8000-000000000091') then raise exception 'Account not erased'; end if;
  if (select allocated_micro from public.ask_budget)<>49900000 then raise exception 'Account deletion refunded global budget'; end if;
end $$;
rollback;
