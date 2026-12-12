-- Bind dashboard confirmation to the active event the admin was shown.
create function public.admin_activate_event(p_event_id uuid, p_expected_active_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role('admin');
  perform pg_advisory_xact_lock(hashtextextended('active induction', 0));
  if public.active_induction_id() is distinct from p_expected_active_id then
    raise exception 'The active event changed. Review the events list and try again.';
  end if;
  perform public.admin_activate_event(p_event_id);
end $$;
revoke all on function public.admin_activate_event(uuid,uuid) from public, anon;
grant execute on function public.admin_activate_event(uuid,uuid) to authenticated;
