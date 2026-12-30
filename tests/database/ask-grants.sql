\set ON_ERROR_STOP on
begin;
do $$
declare f text;
begin
  foreach f in array array[
    'public.ask_website()', 'public.ask_erase_thread()',
    'public.ask_set_consent(boolean)',
    'public.ask_propose_change(text,date,text,text)',
    'public.ask_confirm_change(uuid)',
    'public.ask_begin_run(uuid,uuid,uuid,text,uuid)',
    'public.ask_finish_run(uuid,bigint,text)'
  ] loop
    if has_function_privilege('anon',f,'EXECUTE') then
      raise exception 'Anonymous execute grant remains on %', f;
    end if;
  end loop;
  foreach f in array array[
    'public.ask_erase_thread()',
    'public.ask_begin_run(uuid,uuid,uuid,text,uuid)',
    'public.ask_finish_run(uuid,bigint,text)'
  ] loop
    if has_function_privilege('authenticated',f,'EXECUTE') then
      raise exception 'Browser execute grant remains on %', f;
    end if;
  end loop;
  if not has_function_privilege('service_role','public.ask_begin_run(uuid,uuid,uuid,text,uuid)','EXECUTE')
     or not has_function_privilege('service_role','public.ask_finish_run(uuid,bigint,text)','EXECUTE') then
    raise exception 'Backend accounting permission missing';
  end if;
end $$;
set local role anon;
do $$ begin
  begin
    perform public.ask_set_consent(true);
    raise exception 'Anonymous consent function accessible';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.ask_confirm_change('00000000-0000-4000-8000-000000000001');
    raise exception 'Anonymous confirmation function accessible';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
