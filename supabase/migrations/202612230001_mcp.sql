-- Local/staging first. No clients are enabled by this migration.
begin;
create table public.mcp_clients (
  client_id uuid primary key,
  name text not null check (char_length(name) between 1 and 100),
  resource text not null check (resource like 'https://%'),
  redirect_uris text[] not null default '{}',
  enabled boolean not null default false
);
create table public.mcp_connections (
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid not null references public.mcp_clients(client_id),
  version uuid not null default gen_random_uuid(),
  active boolean not null default true,
  connected_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key(user_id, client_id)
);
create table public.mcp_replays (
  user_id uuid not null references auth.users(id) on delete cascade,
  ticket_id uuid not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key(user_id, ticket_id)
);
create table public.mcp_rate_limits (
  user_id uuid not null references auth.users(id) on delete cascade,
  bucket text not null check (bucket in ('read','preview','confirm')),
  minute timestamptz not null,
  requests integer not null check (requests > 0),
  primary key(user_id,bucket,minute)
);
alter table public.mcp_clients enable row level security;
alter table public.mcp_clients force row level security;
alter table public.mcp_connections enable row level security;
alter table public.mcp_connections force row level security;
alter table public.mcp_replays enable row level security;
alter table public.mcp_replays force row level security;
alter table public.mcp_rate_limits enable row level security;
alter table public.mcp_rate_limits force row level security;
revoke all on public.mcp_clients, public.mcp_connections, public.mcp_replays, public.mcp_rate_limits from public, anon, authenticated;
grant select on public.mcp_clients, public.mcp_connections to authenticated;
create policy client_info on public.mcp_clients for select to authenticated using (enabled);
create policy own_connections on public.mcp_connections for select to authenticated using (
  user_id = (select auth.uid()) and
  ((select auth.jwt()->>'client_id') is null or client_id::text = (select auth.jwt()->>'client_id'))
);

-- A helper with a fixed search path, no caller-selected identity, no dynamic SQL.
create function public.mcp_allowed() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.mcp_connections g join public.mcp_clients c using(client_id)
    where g.user_id = (select auth.uid()) and g.client_id::text = (select auth.jwt()->>'client_id')
      and g.version::text = (select auth.jwt()->>'jus_connection_version') and g.active and c.enabled
  )
$$;
revoke all on function public.mcp_allowed() from public, anon;
grant execute on function public.mcp_allowed() to authenticated;

-- Existing browser sessions retain their owner permissions. OAuth tokens cannot
-- directly mutate entries/settings, even if a client ignores the tool interface.
alter policy owner_select on public.mood_entries using ((select auth.uid()) = user_id and ((select auth.jwt()->>'client_id') is null or (select public.mcp_allowed())));
alter policy owner_insert on public.mood_entries with check ((select auth.uid()) = user_id and (select auth.jwt()->>'client_id') is null and day <= (select public.journal_today()));
alter policy owner_update on public.mood_entries using ((select auth.uid()) = user_id and (select auth.jwt()->>'client_id') is null) with check ((select auth.uid()) = user_id and (select auth.jwt()->>'client_id') is null and day <= (select public.journal_today()));
alter policy owner_delete on public.mood_entries using ((select auth.uid()) = user_id and (select auth.jwt()->>'client_id') is null);
alter policy settings_owner_select on public.journal_settings using ((select auth.uid()) = user_id and ((select auth.jwt()->>'client_id') is null or (select public.mcp_allowed())));
alter policy settings_owner_insert on public.journal_settings with check ((select auth.uid()) = user_id and (select auth.jwt()->>'client_id') is null);

create function public.mcp_connect(p_client_id uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_version uuid;
begin
  if auth.uid() is null or auth.jwt()->>'client_id' is not null then raise exception 'Browser sign-in required' using errcode = '42501'; end if;
  if not exists(select 1 from public.mcp_clients where client_id = p_client_id and enabled) then raise exception 'Client unavailable' using errcode = '42501'; end if;
  if not exists(select 1 from public.journal_settings where user_id = auth.uid()) then raise exception 'Journal timezone required' using errcode = '23514'; end if;
  insert into public.mcp_connections(user_id,client_id) values(auth.uid(),p_client_id)
    on conflict(user_id,client_id) do update set active = true, version = gen_random_uuid(), connected_at = now(), revoked_at = null
    returning version into v_version;
  return v_version;
end $$;
create function public.mcp_disconnect(p_client_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or auth.jwt()->>'client_id' is not null then raise exception 'Browser sign-in required' using errcode = '42501'; end if;
  update public.mcp_connections set active=false, version=gen_random_uuid(), revoked_at=now() where user_id=auth.uid() and client_id=p_client_id;
end $$;
revoke all on function public.mcp_connect(uuid), public.mcp_disconnect(uuid) from public, anon;
grant execute on function public.mcp_connect(uuid), public.mcp_disconnect(uuid) to authenticated;

create function public.mcp_take_rate(p_bucket text) returns boolean language plpgsql security definer set search_path = '' as $$
declare v_limit integer; v_count integer;
begin
  if not public.mcp_allowed() then raise exception 'Connection required' using errcode='42501'; end if;
  v_limit := case p_bucket when 'read' then 60 when 'preview' then 10 when 'confirm' then 10 else 0 end;
  if v_limit=0 then raise exception 'Invalid bucket' using errcode='22023'; end if;
  insert into public.mcp_rate_limits as r(user_id,bucket,minute,requests)
    values(auth.uid(),p_bucket,date_trunc('minute',now()),1)
    on conflict(user_id,bucket,minute) do update set requests=r.requests+1 where r.requests<v_limit
    returning requests into v_count;
  return v_count is not null;
end $$;
revoke all on function public.mcp_take_rate(text) from public, anon;
grant execute on function public.mcp_take_rate(text) to authenticated;

-- Supabase Auth hook: only the registered client receives the MCP audience.
-- Register this hook in Auth settings separately after staging verification.
create function public.mcp_access_token_hook(event jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_claims jsonb := event->'claims'; v_resource text; v_version uuid;
begin
  select resource into v_resource from public.mcp_clients where client_id::text = coalesce(event->>'client_id',v_claims->>'client_id') and enabled;
  if v_resource is not null then
    select version into v_version from public.mcp_connections where user_id::text = coalesce(event->>'user_id',v_claims->>'sub') and client_id::text=coalesce(event->>'client_id',v_claims->>'client_id') and active;
    v_claims := jsonb_set(v_claims,'{aud}',to_jsonb(v_resource));
    v_claims := jsonb_set(v_claims,'{jus_connection_version}',coalesce(to_jsonb(v_version::text),'null'::jsonb));
  end if;
  return jsonb_build_object('claims',v_claims);
end $$;
revoke all on function public.mcp_access_token_hook(jsonb) from public, anon, authenticated;
grant execute on function public.mcp_access_token_hook(jsonb) to supabase_auth_admin;

-- Only the backend may call this function, after verifying the signed widget
-- ticket and caller token. No raw note or ticket is retained in the replay ledger.
create function public.mcp_commit(
  p_user_id uuid, p_client_id uuid, p_version uuid, p_ticket_id uuid,
  p_expires_at timestamptz, p_action text, p_day date, p_mood text, p_note text,
  p_revision integer, p_created_at timestamptz
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_connection public.mcp_connections; v_entry public.mood_entries; v_timezone text; v_result jsonb; v_revision integer;
begin
  if p_expires_at is null or p_expires_at<=now() or p_expires_at>now()+interval '10 minutes 5 seconds' then raise exception 'Preview expired' using errcode='23514'; end if;
  select g.* into v_connection from public.mcp_connections g join public.mcp_clients c using(client_id)
    where g.user_id=p_user_id and g.client_id=p_client_id and g.active and c.enabled for update of g;
  if not found or v_connection.version<>p_version then raise exception 'Connection required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_ticket_id::text,0));
  select result into v_result from public.mcp_replays where user_id=p_user_id and ticket_id=p_ticket_id;
  if found then return v_result; end if;
  select timezone into v_timezone from public.journal_settings where user_id=p_user_id;
  if v_timezone is null or p_day is null or p_day>(current_timestamp at time zone v_timezone)::date then raise exception 'Invalid journal date' using errcode='23514'; end if;
  select * into v_entry from public.mood_entries where user_id=p_user_id and day=p_day for update;
  if p_action='create' then
    if found then raise exception 'Entry changed; preview again' using errcode='40001'; end if;
    insert into public.mood_entries(user_id,day,mood,note) values(p_user_id,p_day,p_mood,p_note) returning revision into v_revision;
  elsif p_action in ('update','delete') then
    if not found or p_revision is null or p_created_at is null or v_entry.revision<>p_revision or v_entry.created_at<>p_created_at then raise exception 'Entry changed; preview again' using errcode='40001'; end if;
    if p_action='update' then
      update public.mood_entries set mood=p_mood,note=p_note where user_id=p_user_id and day=p_day returning revision into v_revision;
    else
      delete from public.mood_entries where user_id=p_user_id and day=p_day;
    end if;
  else raise exception 'Invalid action' using errcode='22023'; end if;
  v_result := jsonb_build_object('status','saved','action',p_action,'day',p_day,'revision',v_revision);
  insert into public.mcp_replays(user_id,ticket_id,result) values(p_user_id,p_ticket_id,v_result);
  return v_result;
end $$;
revoke all on function public.mcp_commit(uuid,uuid,uuid,uuid,timestamptz,text,date,text,text,integer,timestamptz) from public, anon, authenticated;
grant execute on function public.mcp_commit(uuid,uuid,uuid,uuid,timestamptz,text,date,text,text,integer,timestamptz) to service_role;

create function public.mcp_cancel(p_user_id uuid,p_client_id uuid,p_version uuid,p_ticket_id uuid,p_expires_at timestamptz) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_version uuid; v_result jsonb;
begin
  if p_expires_at is null or p_expires_at<=now() then raise exception 'Preview expired' using errcode='23514'; end if;
  select g.version into v_version from public.mcp_connections g join public.mcp_clients c using(client_id) where g.user_id=p_user_id and g.client_id=p_client_id and g.active and c.enabled for update of g;
  if not found or v_version<>p_version then raise exception 'Connection required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_ticket_id::text,0));
  insert into public.mcp_replays(user_id,ticket_id,result) values(p_user_id,p_ticket_id,jsonb_build_object('status','cancelled')) on conflict do nothing;
  select result into v_result from public.mcp_replays where user_id=p_user_id and ticket_id=p_ticket_id;
  return v_result;
end $$;
revoke all on function public.mcp_cancel(uuid,uuid,uuid,uuid,timestamptz) from public, anon, authenticated;
grant execute on function public.mcp_cancel(uuid,uuid,uuid,uuid,timestamptz) to service_role;

create function public.mcp_cleanup() returns void language sql security definer set search_path='' as $$
  delete from public.mcp_replays where created_at<now()-interval '24 hours';
  delete from public.mcp_rate_limits where minute<now()-interval '24 hours';
$$;
revoke all on function public.mcp_cleanup() from public, anon, authenticated;
grant execute on function public.mcp_cleanup() to service_role;
-- Schedule the cleanup hourly when pg_cron is enabled; pure PostgreSQL tests do
-- not require that extension. The runbook includes verifying the hosted job.
do $outer$ begin
  if exists(select 1 from pg_extension where extname='pg_cron') then
    execute $cron$select cron.schedule('jus-mcp-cleanup','13 * * * *','select public.mcp_cleanup()')$cron$;
  end if;
end $outer$;
commit;
