-- Website-only, explicitly confirmed multi-day check-ins. No journal data rewrite.
begin;
create table public.ask_batch_intents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.ask_consent(user_id) on delete cascade,
  consent_version uuid not null,
  changes jsonb,
  expires_at timestamptz not null default now() + interval '10 minutes',
  consumed boolean not null default false,
  check (consumed or (changes is not null and jsonb_typeof(changes)='array' and jsonb_array_length(changes) between 1 and 31)),
  check (octet_length(changes::text) <= 131072)
);
alter table public.ask_batch_intents enable row level security;
alter table public.ask_batch_intents force row level security;
revoke all on public.ask_batch_intents from public, anon, authenticated;
grant select on public.ask_batch_intents to authenticated;
grant all on public.ask_batch_intents to service_role;
create policy ask_batch_owner_read on public.ask_batch_intents for select to authenticated
  using (public.ask_website() and user_id=auth.uid());

-- Consent changes and history clearing erase pending batch notes immediately.
create function public.ask_erase_batches() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.version is distinct from old.version or not new.enabled then
    delete from public.ask_batch_intents where user_id=new.user_id;
  end if;
  return new;
end $$;
create trigger ask_batches_revoked after update of version,enabled on public.ask_consent
  for each row execute function public.ask_erase_batches();

create function public.ask_propose_batch(changes jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.ask_consent; item jsonb; prior jsonb; entry_day date; reviewed jsonb := '[]'; result public.ask_batch_intents;
begin
  if not public.ask_website() then raise exception 'Website sign-in required'; end if;
  select * into c from public.ask_consent where user_id=auth.uid() and enabled for update;
  if not found then raise exception 'Consent required'; end if;
  if public.journal_today() is null then raise exception 'Journal timezone required'; end if;
  if jsonb_typeof(changes) is distinct from 'array' then raise exception 'Expected check-ins'; end if;
  if jsonb_array_length(changes) not between 1 and 31 then raise exception 'Choose 1 to 31 days'; end if;
  if (select count(distinct x->>'day') from jsonb_array_elements(changes) x) <> jsonb_array_length(changes) then raise exception 'Duplicate journal date'; end if;
  for item in select value from jsonb_array_elements(changes) order by value->>'day' loop
    if jsonb_typeof(item) is distinct from 'object' then raise exception 'Invalid check-in'; end if;
    if (item - array['action','day','mood','note']) <> '{}'::jsonb then raise exception 'Unknown check-in field'; end if;
    if jsonb_typeof(item->'day') is distinct from 'string' or (item->>'day') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Invalid journal date'; end if;
    entry_day := (item->>'day')::date;
    if entry_day < date '0100-01-01' or entry_day > public.journal_today() then raise exception 'Invalid journal date'; end if;
    if item->>'action' is null or item->>'action' not in ('create','update')
      or item->>'mood' is null or item->>'mood' not in ('green','amber','red')
      or jsonb_typeof(item->'note') is distinct from 'string' or char_length(item->>'note')>280 then raise exception 'Invalid check-in'; end if;
    select to_jsonb(e) into prior from public.mood_entries e where user_id=auth.uid() and day=entry_day;
    if ((item->>'action')='create' and prior is not null) or ((item->>'action')='update' and prior is null) then raise exception 'Reload the entry and try again'; end if;
    reviewed := reviewed || jsonb_build_array(jsonb_build_object('operation',item->>'action','day',entry_day,'mood',item->>'mood','note',item->>'note','previous',prior));
  end loop;
  delete from public.ask_batch_intents where user_id=auth.uid() and (expires_at<now() or consumed);
  if (select count(*) from public.ask_batch_intents where user_id=auth.uid())>=20 then raise exception 'Too many pending changes'; end if;
  insert into public.ask_batch_intents(user_id,consent_version,changes) values(auth.uid(),c.version,reviewed) returning * into result;
  return jsonb_build_object('id',result.id,'changes',result.changes);
end $$;

create function public.ask_confirm_batch(intent uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c public.ask_consent; batch public.ask_batch_intents; item jsonb; prior jsonb; entry_day date;
begin
  if not public.ask_website() then raise exception 'Website sign-in required'; end if;
  -- Serialize with consent changes and other confirmations before locking entries.
  select * into c from public.ask_consent where user_id=auth.uid() and enabled for update;
  if not found then raise exception 'Consent required'; end if;
  select * into batch from public.ask_batch_intents where id=intent and user_id=auth.uid() for update;
  if not found or batch.consumed or batch.expires_at<=now() or batch.consent_version<>c.version then raise exception 'Request a fresh confirmation'; end if;
  -- One RPC transaction: a conflict on any day rolls every preceding write back.
  for item in select value from jsonb_array_elements(batch.changes) order by value->>'day' loop
    entry_day := (item->>'day')::date;
    select to_jsonb(e) into prior from public.mood_entries e where user_id=auth.uid() and day=entry_day for update;
    if prior is distinct from nullif(item->'previous','null'::jsonb) then raise exception 'Entry changed. Request a fresh confirmation'; end if;
    if entry_day>public.journal_today() then raise exception 'Invalid journal date'; end if;
    if item->>'operation'='create' then
      insert into public.mood_entries(user_id,day,mood,note) values(auth.uid(),entry_day,item->>'mood',item->>'note');
    elsif item->>'operation'='update' then
      update public.mood_entries set mood=item->>'mood',note=item->>'note' where user_id=auth.uid() and day=entry_day;
    else raise exception 'Invalid batch operation';
    end if;
  end loop;
  update public.ask_batch_intents set consumed=true,changes=null where id=intent;
end $$;

revoke all on function public.ask_erase_batches(),public.ask_propose_batch(jsonb),public.ask_confirm_batch(uuid) from public,anon,authenticated;
grant execute on function public.ask_propose_batch(jsonb),public.ask_confirm_batch(uuid) to authenticated;
commit;
