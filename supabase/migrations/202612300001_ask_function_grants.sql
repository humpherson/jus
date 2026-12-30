-- Hosted Supabase may grant new functions directly to API roles by default.
-- Revoke those grants explicitly; revoking PUBLIC alone is insufficient.
begin;
revoke all on function
  public.ask_website(),
  public.ask_erase_thread(),
  public.ask_set_consent(boolean),
  public.ask_propose_change(text,date,text,text),
  public.ask_confirm_change(uuid),
  public.ask_begin_run(uuid,uuid,uuid,text,uuid),
  public.ask_finish_run(uuid,bigint,text)
from public, anon, authenticated;

grant execute on function
  public.ask_website(),
  public.ask_set_consent(boolean),
  public.ask_propose_change(text,date,text,text),
  public.ask_confirm_change(uuid)
to authenticated;

grant execute on function
  public.ask_begin_run(uuid,uuid,uuid,text,uuid),
  public.ask_finish_run(uuid,bigint,text)
to service_role;
commit;
