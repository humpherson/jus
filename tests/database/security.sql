\set ON_ERROR_STOP on
begin;
insert into auth.users values ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true);
select public.get_or_create_journal_timezone('Europe/London');
do $$ begin
  if public.get_or_create_journal_timezone('Pacific/Kiritimati') <> 'Europe/London' then raise exception 'Timezone changed on reinitialization'; end if;
  if public.journal_today() <> (current_timestamp at time zone 'Europe/London')::date then raise exception 'Server date is incorrect'; end if;
  begin
    insert into public.mood_entries (user_id, day, mood) values ('00000000-0000-0000-0000-000000000001', public.journal_today() + 1, 'green');
    raise exception 'Future-day insert was allowed';
  exception when insufficient_privilege then null; end;
  begin update public.journal_settings set timezone = 'Pacific/Kiritimati'; raise exception 'Timezone mutation allowed'; exception when insufficient_privilege then null; end;
end $$;
insert into public.mood_entries (user_id, day, mood) values ('00000000-0000-0000-0000-000000000001', '2026-01-01', 'green');
do $$ begin
  begin
    insert into public.mood_entries (user_id, day, mood) values ('00000000-0000-0000-0000-000000000002', '2026-01-01', 'red');
    raise exception 'Cross-owner insert was allowed';
  exception when insufficient_privilege then null; end;
  begin
    update public.mood_entries set user_id = '00000000-0000-0000-0000-000000000002';
    raise exception 'Owner replacement was allowed';
  exception when insufficient_privilege then null; end;
  begin
    update public.mood_entries set note = repeat('x',281);
    raise exception 'Overlength note was allowed';
  exception when check_violation then null; end;
  begin
    update public.mood_entries set mood = 'blue';
    raise exception 'Invalid mood was allowed';
  exception when check_violation then null; end;
  begin
    insert into public.mood_entries (user_id, day, mood) values ('00000000-0000-0000-0000-000000000001', '2026-01-01', 'amber');
    raise exception 'Duplicate date was allowed';
  exception when unique_violation then null; end;
end $$;
update public.mood_entries set mood = 'amber' where day = '2026-01-01' and revision = 1;
do $$ begin
  if (select revision from public.mood_entries where day = '2026-01-01') <> 2 then raise exception 'Revision did not advance'; end if;
  update public.mood_entries set mood = 'red' where day = '2026-01-01' and revision = 1;
  if found then raise exception 'Stale write succeeded'; end if;
end $$;
-- User text stays data, including strings resembling HTML and SQL syntax.
update public.mood_entries set note = $note$<img src=x onerror="alert(1)">'; DROP TABLE public.mood_entries; --$note$ where day = '2026-01-01';
do $$ begin
  if (select note from public.mood_entries where day = '2026-01-01') <> $note$<img src=x onerror="alert(1)">'; DROP TABLE public.mood_entries; --$note$ then
    raise exception 'Literal note content was altered';
  end if;
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', true);
do $$ begin
  if exists(select 1 from public.journal_settings) then raise exception 'Other account settings read was allowed'; end if;
  begin insert into public.journal_settings(user_id,timezone) values ('00000000-0000-0000-0000-000000000002','Invalid/Timezone'); raise exception 'Invalid timezone allowed'; exception when check_violation then null; end;
  if exists(select 1 from public.mood_entries) then raise exception 'Other account read was allowed'; end if;
  update public.mood_entries set mood = 'red';
  if found then raise exception 'Other account update was allowed'; end if;
  delete from public.mood_entries;
  if found then raise exception 'Other account delete was allowed'; end if;
end $$;
select public.get_or_create_journal_timezone('America/Los_Angeles');
set local role anon;
do $$ begin
  begin perform * from public.journal_settings; raise exception 'Anonymous settings read allowed'; exception when insufficient_privilege then null; end;
  begin perform public.get_or_create_journal_timezone('UTC'); raise exception 'Anonymous settings initialization allowed'; exception when insufficient_privilege then null; end;
  begin perform * from public.mood_entries; raise exception 'Anonymous select was allowed'; exception when insufficient_privilege then null; end;
  begin insert into public.mood_entries(user_id,day,mood) values ('00000000-0000-0000-0000-000000000001','2026-01-02','red'); raise exception 'Anonymous insert was allowed'; exception when insufficient_privilege then null; end;
  begin update public.mood_entries set mood='red'; raise exception 'Anonymous update was allowed'; exception when insufficient_privilege then null; end;
  begin delete from public.mood_entries; raise exception 'Anonymous delete was allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-000000000001';
do $$ begin if exists(select 1 from public.mood_entries) then raise exception 'Cascade cleanup failed'; end if; end $$;
rollback;
