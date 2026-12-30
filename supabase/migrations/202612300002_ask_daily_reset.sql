-- Admin-only allowance resets preserve run history and monthly cost accounting.
begin;
alter table public.ask_consent add column daily_reset_at timestamptz;
comment on column public.ask_consent.daily_reset_at is
  'Admin-controlled daily allowance cutoff; UTC midnight takes precedence on following days.';

create or replace function public.ask_begin_run(owner uuid, thread uuid, run uuid, question text, consent uuid) returns void language plpgsql security definer set search_path = '' as $$
declare m date := date_trunc('month',now() at time zone 'UTC')::date; allocated bigint; cutoff timestamptz := date_trunc('day',now() at time zone 'UTC') at time zone 'UTC';
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ask:'||owner::text,0));
  select greatest(cutoff,daily_reset_at) into cutoff from public.ask_consent where user_id=owner and enabled and version=consent for update;
  if not found then raise exception 'Consent required'; end if;
  if not exists(select 1 from public.ask_threads where id=thread and user_id=owner) then raise exception 'Unknown conversation'; end if;
  if exists(select 1 from public.ask_runs where user_id=owner and status='running' and deadline>now()) then raise exception 'A generation is already running'; end if;
  if (select count(*) from public.ask_runs where user_id=owner and created_at >= cutoff) >= 5 then raise exception 'Daily limit reached'; end if;
  insert into public.ask_budget(month) values(m) on conflict do nothing;
  select allocated_micro into allocated from public.ask_budget where month=m for update;
  if allocated+700000 > 50000000 then raise exception 'Monthly budget reached'; end if;
  update public.ask_budget set allocated_micro=allocated_micro+700000 where month=m;
  insert into public.ask_runs(id,user_id,thread_id,prompt,consent_version,budget_month) values(run,owner,thread,question,consent,m);
end $$;

revoke all on function public.ask_begin_run(uuid,uuid,uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.ask_begin_run(uuid,uuid,uuid,text,uuid) to service_role;
commit;
