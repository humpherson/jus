-- Additive, website-only Ask jus. storage. Apply only after owner approval.
begin;
create function public.ask_website() returns boolean language sql stable set search_path = '' as $$
  select auth.uid() is not null and auth.jwt()->>'client_id' is null
$$;
revoke all on function public.ask_website() from public;
grant execute on function public.ask_website() to authenticated;

create table public.ask_consent (
  user_id uuid primary key references auth.users on delete cascade,
  enabled boolean not null default false,
  version uuid not null default gen_random_uuid(),
  disclosure_version integer not null default 1 check (disclosure_version = 1),
  updated_at timestamptz not null default now()
);
create table public.ask_threads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  name text not null default 'New conversation' check (char_length(name) between 1 and 80),
  created_at timestamptz not null default now()
);
create table public.ask_views (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  artifact jsonb not null check (octet_length(artifact::text) <= 262144),
  created_at timestamptz not null default now()
);
create table public.ask_runs (
  id uuid primary key,
  user_id uuid not null references auth.users on delete cascade,
  thread_id uuid references public.ask_threads on delete set null,
  consent_version uuid not null,
  prompt text check (char_length(prompt) <= 4000),
  status text not null default 'running' check (status in ('running','complete','failed','cancelled','uncertain')),
  events jsonb not null default '[]',
  messages jsonb not null default '[]',
  artifact jsonb,
  cancelled boolean not null default false,
  reserved_micro bigint not null default 700000,
  cost_micro bigint,
  budget_month date not null,
  created_at timestamptz not null default now(),
  deadline timestamptz not null default now() + interval '100 seconds',
  check (octet_length(events::text) <= 2097152),
  check (octet_length(messages::text) <= 262144)
);
create index ask_runs_thread on public.ask_runs(thread_id, created_at);
create index ask_runs_user on public.ask_runs(user_id, created_at);
-- Deleting a conversation erases its content but retains the day's usage count.
-- The aggregate budget also survives deletion of the account itself.
create function public.ask_erase_thread() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.ask_runs set prompt=null,events='[]',messages='[]',artifact=null,cancelled=true where thread_id=old.id;
  return old;
end $$;
revoke all on function public.ask_erase_thread() from public;
create trigger ask_thread_erased before delete on public.ask_threads for each row execute function public.ask_erase_thread();
create table public.ask_budget (
  month date primary key,
  allocated_micro bigint not null default 0 check (allocated_micro between 0 and 50000000)
);
create table public.ask_intents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  consent_version uuid not null,
  operation text not null check (operation in ('create','update','delete')),
  day date not null,
  mood text check (mood in ('green','amber','red')),
  note text check (char_length(note) <= 280),
  previous jsonb,
  expires_at timestamptz not null default now() + interval '10 minutes',
  consumed boolean not null default false
);

-- Website users may manage only their own named objects. Runtime and accounting
-- records cannot be inserted/rewritten by browser or delegated sessions.
do $$
declare t text;
begin
  foreach t in array array['ask_consent','ask_threads','ask_views','ask_runs','ask_budget','ask_intents'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    if t <> 'ask_budget' then
      execute format('grant select on public.%I to authenticated', t);
      execute format('create policy ask_owner_read on public.%I for select to authenticated using (public.ask_website() and user_id = auth.uid())', t);
    end if;
    if t in ('ask_threads','ask_views') then
      execute format('grant insert, delete on public.%I to authenticated', t);
      execute format('grant update (name) on public.%I to authenticated', t);
      execute format('create policy ask_owner_insert on public.%I for insert to authenticated with check (public.ask_website() and user_id = auth.uid())', t);
      execute format('create policy ask_owner_update on public.%I for update to authenticated using (public.ask_website() and user_id = auth.uid()) with check (public.ask_website() and user_id = auth.uid())', t);
      execute format('create policy ask_owner_delete on public.%I for delete to authenticated using (public.ask_website() and user_id = auth.uid())', t);
    end if;
  end loop;
end $$;

create function public.ask_set_consent(allowed boolean) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if not public.ask_website() then raise exception 'Website sign-in required'; end if;
  insert into public.ask_consent(user_id,enabled) values(auth.uid(),allowed)
    on conflict(user_id) do update set enabled=allowed,version=gen_random_uuid(),updated_at=now()
    returning version into v;
  if not allowed then
    update public.ask_runs set cancelled=true where user_id=auth.uid() and status='running';
    delete from public.ask_intents where user_id=auth.uid();
  end if;
  return v;
end $$;

create function public.ask_begin_run(owner uuid, thread uuid, run uuid, question text, consent uuid) returns void language plpgsql security definer set search_path = '' as $$
declare m date := date_trunc('month',now() at time zone 'UTC')::date; allocated bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ask:'||owner::text,0));
  perform 1 from public.ask_consent where user_id=owner and enabled and version=consent for update;
  if not found then raise exception 'Consent required'; end if;
  if not exists(select 1 from public.ask_threads where id=thread and user_id=owner) then raise exception 'Unknown conversation'; end if;
  if exists(select 1 from public.ask_runs where user_id=owner and status='running' and deadline>now()) then raise exception 'A generation is already running'; end if;
  if (select count(*) from public.ask_runs where user_id=owner and created_at >= date_trunc('day',now() at time zone 'UTC') at time zone 'UTC') >= 5 then raise exception 'Daily limit reached'; end if;
  insert into public.ask_budget(month) values(m) on conflict do nothing;
  select allocated_micro into allocated from public.ask_budget where month=m for update;
  if allocated+700000 > 50000000 then raise exception 'Monthly budget reached'; end if;
  update public.ask_budget set allocated_micro=allocated_micro+700000 where month=m;
  insert into public.ask_runs(id,user_id,thread_id,prompt,consent_version,budget_month) values(run,owner,thread,question,consent,m);
end $$;

create function public.ask_finish_run(run uuid, actual_micro bigint, outcome text) returns void language plpgsql security definer set search_path = '' as $$
declare r public.ask_runs;
begin
  select * into r from public.ask_runs where id=run for update;
  if not found or r.status <> 'running' then return; end if;
  if actual_micro is not null and (actual_micro<0 or actual_micro>r.reserved_micro) then raise exception 'Invalid usage'; end if;
  update public.ask_runs set status=outcome,cost_micro=actual_micro where id=run;
  -- Unknown usage keeps the full reservation, including after account deletion.
  if actual_micro is not null then
    update public.ask_budget set allocated_micro=allocated_micro-r.reserved_micro+actual_micro where month=r.budget_month;
  end if;
end $$;

create function public.ask_propose_change(action text, entry_day date, entry_mood text default null, entry_note text default '') returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.ask_consent; prior jsonb; result public.ask_intents;
begin
  if not public.ask_website() then raise exception 'Website sign-in required'; end if;
  select * into c from public.ask_consent where user_id=auth.uid() and enabled for update;
  if not found then raise exception 'Consent required'; end if;
  if entry_day < date '0100-01-01' or entry_day > public.journal_today() then raise exception 'Invalid journal date'; end if;
  select to_jsonb(e) into prior from public.mood_entries e where user_id=auth.uid() and day=entry_day;
  if action not in ('create','update','delete') or (action='create' and prior is not null) or (action<>'create' and prior is null) then raise exception 'Reload the entry and try again'; end if;
  if action<>'delete' and (entry_mood is null or entry_mood not in ('green','amber','red') or entry_note is null or char_length(entry_note)>280) then raise exception 'Invalid check-in'; end if;
  delete from public.ask_intents where user_id=auth.uid() and (expires_at<now() or consumed);
  if (select count(*) from public.ask_intents where user_id=auth.uid())>=20 then raise exception 'Too many pending changes'; end if;
  insert into public.ask_intents(user_id,consent_version,operation,day,mood,note,previous)
    values(auth.uid(),c.version,action,entry_day,case when action='delete' then null else entry_mood end,case when action='delete' then null else entry_note end,prior) returning * into result;
  return to_jsonb(result);
end $$;

create function public.ask_confirm_change(intent uuid) returns void language plpgsql security definer set search_path = '' as $$
declare i public.ask_intents; prior jsonb;
begin
  if not public.ask_website() then raise exception 'Website sign-in required'; end if;
  -- Same lock order as consent revocation, then intent, then journal row.
  perform 1 from public.ask_consent where user_id=auth.uid() and enabled for update;
  if not found then raise exception 'Consent required'; end if;
  select * into i from public.ask_intents where id=intent and user_id=auth.uid() for update;
  if not found or i.consumed or i.expires_at<=now() or not exists(select 1 from public.ask_consent where user_id=auth.uid() and enabled and version=i.consent_version) then raise exception 'Request a fresh confirmation'; end if;
  select to_jsonb(e) into prior from public.mood_entries e where user_id=auth.uid() and day=i.day for update;
  if prior is distinct from i.previous then raise exception 'Entry changed. Request a fresh confirmation'; end if;
  if i.day>public.journal_today() then raise exception 'Invalid journal date'; end if;
  if i.operation='create' then
    insert into public.mood_entries(user_id,day,mood,note) values(auth.uid(),i.day,i.mood,i.note);
  elsif i.operation='update' then
    update public.mood_entries set mood=i.mood,note=i.note where user_id=auth.uid() and day=i.day;
  else
    delete from public.mood_entries where user_id=auth.uid() and day=i.day;
  end if;
  update public.ask_intents set consumed=true,note=null,previous=null where id=intent;
end $$;

revoke all on function public.ask_set_consent(boolean), public.ask_propose_change(text,date,text,text),public.ask_confirm_change(uuid) from public;
grant execute on function public.ask_set_consent(boolean), public.ask_propose_change(text,date,text,text),public.ask_confirm_change(uuid) to authenticated;
revoke all on function public.ask_begin_run(uuid,uuid,uuid,text,uuid),public.ask_finish_run(uuid,bigint,text) from public,anon,authenticated;
grant execute on function public.ask_begin_run(uuid,uuid,uuid,text,uuid),public.ask_finish_run(uuid,bigint,text) to service_role;
commit;
