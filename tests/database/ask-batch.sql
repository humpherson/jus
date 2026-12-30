\set ON_ERROR_STOP on
begin;
insert into auth.users values ('00000000-0000-4000-8000-000000000091'),('00000000-0000-4000-8000-000000000092');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000091',true);
select set_config('request.jwt.claims','{"role":"authenticated"}',true);
select public.get_or_create_journal_timezone('Europe/London');
select public.ask_set_consent(true);
insert into public.mood_entries(user_id,day,mood,note) values(auth.uid(),'2000-01-03','amber','Original');
do $$
declare batch jsonb; bad jsonb; rejected boolean; owner_batch uuid; payload jsonb;
begin
  batch:=public.ask_propose_batch('[{"action":"create","day":"2000-01-01","mood":"green","note":"First"},{"action":"update","day":"2000-01-03","mood":"red","note":"Updated"}]');
  if exists(select 1 from public.mood_entries where day='2000-01-01') then raise exception 'Proposal saved without confirmation'; end if;
  if batch->'changes'->1->'previous'->>'note'<>'Original' then raise exception 'Review omitted existing entry'; end if;
  perform public.ask_confirm_batch((batch->>'id')::uuid);
  if (select count(*) from public.mood_entries where day in ('2000-01-01','2000-01-03'))<>2 or not exists(select 1 from public.mood_entries where day='2000-01-03' and mood='red' and note='Updated') then raise exception 'Batch not saved'; end if;
  rejected:=false;
  begin perform public.ask_confirm_batch((batch->>'id')::uuid); exception when raise_exception then rejected:=true; end;
  if not rejected then raise exception 'Replay accepted'; end if;

  batch:=public.ask_propose_batch('[{"action":"create","day":"2000-01-02","mood":"green","note":"Must roll back"},{"action":"update","day":"2000-01-03","mood":"amber","note":"Stale proposal"}]');
  update public.mood_entries set note='Changed elsewhere' where day='2000-01-03';
  rejected:=false;
  begin perform public.ask_confirm_batch((batch->>'id')::uuid); exception when raise_exception then rejected:=true; end;
  if not rejected or exists(select 1 from public.mood_entries where day='2000-01-02') then raise exception 'Conflict partially saved batch'; end if;
  if not exists(select 1 from public.mood_entries where day='2000-01-03' and note='Changed elsewhere') then raise exception 'Conflict overwrote newer entry'; end if;

  -- Empty/oversized/duplicate/future/invalid dates, Unicode limits, removals and injected fields.
  for bad in select x from jsonb_array_elements(jsonb_build_array(
    '[]'::jsonb, '{}'::jsonb,
    '[{"action":"create","day":"2000-01-02","mood":"green","note":""},{"action":"create","day":"2000-01-02","mood":"red","note":""}]'::jsonb,
    '[{"action":"create","day":"9999-01-01","mood":"green","note":""}]'::jsonb,
    '[{"action":"create","day":"2000-02-30","mood":"green","note":""}]'::jsonb,
    '[{"action":"delete","day":"2000-01-01","note":""}]'::jsonb,
    '[{"action":"create","day":"2000-01-02","mood":"purple","note":""}]'::jsonb,
    '[{"action":"create","day":"2000-01-02","mood":"green","note":"","user_id":"00000000-0000-4000-8000-000000000092"}]'::jsonb,
    jsonb_build_array(jsonb_build_object('action','create','day','2000-01-02','mood','green','note',repeat('😀',281))),
    (select jsonb_agg(jsonb_build_object('action','create','day',date '2000-03-01'+d,'mood','green','note','')) from generate_series(0,31) d)
  )) x loop
    rejected:=false;
    begin perform public.ask_propose_batch(bad); exception when others then rejected:=true; end;
    if not rejected then raise exception 'Invalid batch accepted: %',bad; end if;
  end loop;

  select jsonb_agg(jsonb_build_object('action','create','day',date '2000-03-01'+d,'mood','amber','note',repeat('😀',280))) into payload from generate_series(0,30) d;
  batch:=public.ask_propose_batch(payload);
  if jsonb_array_length(batch->'changes')<>31 then raise exception 'Full month rejected'; end if;
  perform public.ask_confirm_batch((batch->>'id')::uuid);
  if (select count(*) from public.mood_entries where day between '2000-03-01' and '2000-03-31' and char_length(note)=280)<>31 then raise exception 'Unicode notes truncated'; end if;

  batch:=public.ask_propose_batch('[{"action":"create","day":"2000-04-01","mood":"green","note":"Private pending"}]');
  owner_batch:=(batch->>'id')::uuid;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000092',true);
  perform public.get_or_create_journal_timezone('Europe/London');
  perform public.ask_set_consent(true);
  if exists(select 1 from public.ask_batch_intents where id=owner_batch) then raise exception 'Batch leaked across owners'; end if;
  rejected:=false;
  begin perform public.ask_confirm_batch(owner_batch); exception when raise_exception then rejected:=true; end;
  if not rejected then raise exception 'Cross-owner confirmation accepted'; end if;

  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000091',true);
  perform set_config('request.jwt.claims','{"role":"authenticated","client_id":"delegated"}',true);
  rejected:=false;
  begin perform public.ask_confirm_batch(owner_batch); exception when raise_exception then rejected:=true; end;
  if not rejected or exists(select 1 from public.ask_batch_intents) then raise exception 'Delegated batch access accepted'; end if;
  perform set_config('request.jwt.claims','{"role":"authenticated"}',true);
  perform public.ask_set_consent(false);
  if exists(select 1 from public.ask_batch_intents) then raise exception 'Consent revocation retained notes'; end if;
end $$;
reset role;
do $$
declare f text; batch jsonb;
begin
  foreach f in array array['public.ask_propose_batch(jsonb)','public.ask_confirm_batch(uuid)','public.ask_erase_batches()'] loop
    if has_function_privilege('anon',f,'EXECUTE') then raise exception 'Anonymous batch access'; end if;
  end loop;
  if has_function_privilege('authenticated','public.ask_erase_batches()','EXECUTE') then raise exception 'Exposed internal trigger'; end if;
  if has_table_privilege('authenticated','public.ask_batch_intents','INSERT') or has_table_privilege('authenticated','public.ask_batch_intents','UPDATE') or has_table_privilege('authenticated','public.ask_batch_intents','DELETE') then raise exception 'Direct batch mutation exposed'; end if;
  -- Expired batches fail, and account deletion removes pending private notes.
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000091',true);
  perform public.ask_set_consent(true);
  batch:=public.ask_propose_batch('[{"action":"create","day":"2000-04-02","mood":"green","note":"Expired"}]');
  update public.ask_batch_intents set expires_at=now()-interval '1 second' where id=(batch->>'id')::uuid;
  begin perform public.ask_confirm_batch((batch->>'id')::uuid); raise exception 'Expiry accepted'; exception when raise_exception then if SQLERRM='Expiry accepted' then raise; end if; end;
  delete from auth.users where id='00000000-0000-4000-8000-000000000091';
  if exists(select 1 from public.ask_batch_intents where user_id='00000000-0000-4000-8000-000000000091') then raise exception 'Account cascade missed batch'; end if;
end $$;
rollback;
