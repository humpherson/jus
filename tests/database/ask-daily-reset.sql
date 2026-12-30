\set ON_ERROR_STOP on
begin;
insert into auth.users values ('00000000-0000-4000-8000-000000000093');
insert into public.ask_consent(user_id,enabled) values ('00000000-0000-4000-8000-000000000093',true);
insert into public.ask_threads(id,user_id) values ('10000000-0000-4000-8000-000000000093','00000000-0000-4000-8000-000000000093');
do $$ declare v uuid; r uuid; i integer; allocation bigint; begin
  select version into v from public.ask_consent where user_id='00000000-0000-4000-8000-000000000093';
  for i in 1..5 loop
    r:=gen_random_uuid();
    perform public.ask_begin_run('00000000-0000-4000-8000-000000000093','10000000-0000-4000-8000-000000000093',r,'Synthetic',v);
    perform public.ask_finish_run(r,100000,'complete');
  end loop;
  -- Model earlier transactions without editing production timestamps.
  update public.ask_runs set created_at=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC';
  select allocated_micro into allocation from public.ask_budget;
  update public.ask_consent set daily_reset_at=now() where user_id='00000000-0000-4000-8000-000000000093';
  if (select count(*) from public.ask_runs)<>5 or (select allocated_micro from public.ask_budget)<>allocation then raise exception 'Reset lost history or costs'; end if;
  for i in 1..5 loop
    r:=gen_random_uuid();
    perform public.ask_begin_run('00000000-0000-4000-8000-000000000093','10000000-0000-4000-8000-000000000093',r,'After reset',v);
    perform public.ask_finish_run(r,100000,'complete');
  end loop;
  begin perform public.ask_begin_run('00000000-0000-4000-8000-000000000093','10000000-0000-4000-8000-000000000093',gen_random_uuid(),'Sixth after reset',v); raise exception 'Reset made allowance unlimited'; exception when raise_exception then if SQLERRM<>'Daily limit reached' then raise; end if; end;
  -- An old reset must not exempt today's runs.
  update public.ask_consent set daily_reset_at=now()-interval '1 day';
  begin perform public.ask_begin_run('00000000-0000-4000-8000-000000000093','10000000-0000-4000-8000-000000000093',gen_random_uuid(),'Old reset',v); raise exception 'Reset persisted next day'; exception when raise_exception then if SQLERRM<>'Daily limit reached' then raise; end if; end;
  -- Resetting daily allowance cannot restore the monthly budget.
  update public.ask_consent set daily_reset_at=clock_timestamp();
  update public.ask_budget set allocated_micro=49900000;
  begin perform public.ask_begin_run('00000000-0000-4000-8000-000000000093','10000000-0000-4000-8000-000000000093',gen_random_uuid(),'Monthly cap',v); raise exception 'Reset bypassed monthly cap'; exception when raise_exception then if SQLERRM<>'Monthly budget reached' then raise; end if; end;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000093',true);
select set_config('request.jwt.claims','{"role":"authenticated"}',true);
do $$ begin
  begin update public.ask_consent set daily_reset_at=now(); raise exception 'Browser reset its own allowance'; exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
