-- Initial migration: development projects only; do not apply over the draft table.
begin;
create table public.journal_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  timezone text not null,
  created_at timestamptz not null default now()
);
alter table public.journal_settings enable row level security;
alter table public.journal_settings force row level security;
revoke all on public.journal_settings from public, anon, authenticated;
grant select on public.journal_settings to authenticated;
grant insert (user_id, timezone) on public.journal_settings to authenticated;
create policy settings_owner_select on public.journal_settings for select to authenticated using ((select auth.uid()) = user_id);
create policy settings_owner_insert on public.journal_settings for insert to authenticated with check ((select auth.uid()) = user_id);
create function public.validate_journal_timezone() returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'Invalid journal timezone' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.validate_journal_timezone() from public;
create trigger journal_timezone_valid before insert on public.journal_settings for each row execute function public.validate_journal_timezone();
create function public.get_or_create_journal_timezone(requested_timezone text) returns text language plpgsql set search_path = '' as $$
declare saved_timezone text;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  select timezone into saved_timezone from public.journal_settings where user_id = (select auth.uid());
  if saved_timezone is not null then return saved_timezone; end if;
  insert into public.journal_settings (user_id, timezone) values ((select auth.uid()), requested_timezone) on conflict (user_id) do nothing;
  select timezone into saved_timezone from public.journal_settings where user_id = (select auth.uid());
  return saved_timezone;
end;
$$;
revoke all on function public.get_or_create_journal_timezone(text) from public;
grant execute on function public.get_or_create_journal_timezone(text) to authenticated;
create function public.journal_today() returns date language sql stable set search_path = '' as $$
  select (current_timestamp at time zone timezone)::date from public.journal_settings where user_id = (select auth.uid())
$$;
revoke all on function public.journal_today() from public;
grant execute on function public.journal_today() to authenticated;
create table public.mood_entries (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null check (day >= date '0100-01-01' and day <= date '9999-12-31'),
  mood text not null check (mood in ('green', 'amber', 'red')),
  note text not null default '' check (char_length(note) <= 280),
  revision integer not null default 1 check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.mood_entries enable row level security;
alter table public.mood_entries force row level security;
revoke all on public.mood_entries from public, anon, authenticated;
grant select, delete on public.mood_entries to authenticated;
grant insert (user_id, day, mood, note) on public.mood_entries to authenticated;
grant update (mood, note) on public.mood_entries to authenticated;
create policy owner_select on public.mood_entries for select to authenticated using ((select auth.uid()) = user_id);
create policy owner_insert on public.mood_entries for insert to authenticated with check ((select auth.uid()) = user_id and day <= (select public.journal_today()));
create policy owner_update on public.mood_entries for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id and day <= (select public.journal_today()));
create policy owner_delete on public.mood_entries for delete to authenticated using ((select auth.uid()) = user_id);
create function public.update_mood_entry_revision() returns trigger language plpgsql set search_path = '' as $$
begin
  new.revision := old.revision + 1;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.update_mood_entry_revision() from public;
create trigger mood_entry_updated before update on public.mood_entries for each row execute function public.update_mood_entry_revision();
create index mood_entries_notes on public.mood_entries (user_id, day desc) where note <> '';
commit;
