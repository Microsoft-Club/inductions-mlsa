create function public.admin_deactivate_event(p_event_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid; projector text;
begin
  actor := public.require_role('admin');
  perform pg_advisory_xact_lock(hashtextextended('active induction', 0));
  select display_key into projector from public.inductions where id=p_event_id and is_active for update;
  if not found then raise exception 'This event is no longer active'; end if;
  if exists(select 1 from public.candidates where induction_id=p_event_id and status in ('waiting','interviewing')) then
    raise exception 'Finish the waiting queue and current interviews before archiving';
  end if;
  update public.inductions set is_active=false where id=p_event_id;
  update public.profiles set current_panel_id=null where current_panel_id is not null;
  insert into public.event_audit(event_id,actor_id,action,from_state,to_state)
    values(p_event_id,actor,'deactivated','active','inactive');
  perform realtime.send('{}'::jsonb,'changed','board',true);
  perform realtime.send('{}'::jsonb,'snapshot','display:' || projector,false);
end $$;
revoke all on function public.admin_deactivate_event(uuid) from public, anon;
grant execute on function public.admin_deactivate_event(uuid) to authenticated;
