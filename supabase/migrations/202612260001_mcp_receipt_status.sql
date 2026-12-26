-- Receipt restoration is backend-only. Browser/OAuth roles remain denied.
begin;
grant select on public.mcp_replays to service_role;
commit;
