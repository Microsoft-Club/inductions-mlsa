-- Separate event creation from the atomic change of active event.
create unique index inductions_name_ci on public.inductions (lower(btrim(name)));

create table public.event_audit (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.inductions on delete cascade,
  -- Preserve the authenticated actor identifier after a staff account is removed.
  actor_id uuid not null,
  action text not null,
  created_at timestamptz not null default clock_timestamp(),
  from_state text,
  to_state text not null
);
alter table public.event_audit enable row level security;
revoke all on public.event_audit from anon, authenticated;
grant select on public.event_audit to authenticated;
create policy admin_read on public.event_audit for select to authenticated using (public.has_role('admin'));

-- Keep the selected event stable throughout a staff action, including check-in and import.
create or replace function public.require_active_induction() returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform pg_advisory_xact_lock_shared(hashtextextended('active induction', 0));
  select id into v_id from public.inductions where is_active;
  if v_id is null then raise exception 'No active induction'; end if;
  return v_id;
end $$;

create or replace function public.create_induction(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_current uuid;
begin
  perform pg_advisory_xact_lock_shared(hashtextextended('active induction', 0));
  select id into v_current from public.inductions where is_active;
  insert into public.inductions(name) values (btrim(p_name)) returning id into v_id;
  if v_current is not null then
    insert into public.panels(induction_id, name, is_default, sort_order)
    select v_id, name, is_default, sort_order from public.panels where induction_id=v_current and deleted_at is null;
    insert into public.evaluation_criteria(induction_id, key, label, category, sort_order)
    select v_id, key, label, category, sort_order from public.evaluation_criteria where induction_id=v_current;
  else
    insert into public.panels (induction_id, name, is_default, sort_order)
    values (v_id, 'Panel 1', true, 1), (v_id, 'Panel 2', true, 2);
    insert into public.evaluation_criteria (induction_id, key, label, category, sort_order) values
      (v_id, 'communication', 'Communication', 'general', 1),
      (v_id, 'confidence_attitude', 'Confidence & Attitude', 'general', 2),
      (v_id, 'teamwork', 'Teamwork', 'general', 3),
      (v_id, 'commitment', 'Commitment', 'general', 4),
      (v_id, 'problem_solving', 'Problem Solving', 'general', 5),
      (v_id, 'fit_dev', 'Dev', 'team_fit', 6),
      (v_id, 'fit_logikal', 'LogiKal', 'team_fit', 7),
      (v_id, 'fit_lnd', 'L&D', 'team_fit', 8),
      (v_id, 'fit_marketing', 'Marketing', 'team_fit', 9),
      (v_id, 'fit_brainees', 'Brainees', 'team_fit', 10);
  end if;
  return v_id;
end $$;

create function public.admin_create_event(p_name text, p_target_interview_minutes int) returns uuid
language plpgsql security definer set search_path = '' as $$
declare actor uuid; event uuid;
begin
  actor := public.require_role('admin');
  if p_name is null or length(btrim(p_name)) not between 1 and 80 then raise exception 'Name must be 1 to 80 characters'; end if;
  if p_target_interview_minutes is null or p_target_interview_minutes not between 1 and 180 then raise exception 'Target must be 1 to 180 minutes'; end if;
  event := public.create_induction(p_name);
  update public.inductions set target_interview_minutes=p_target_interview_minutes where id=event;
  insert into public.event_audit(event_id,actor_id,action,to_state) values(event,actor,'created','inactive');
  return event;
exception when unique_violation then raise exception 'An event with this name already exists';
end $$;

create function public.admin_activate_event(p_event_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid; old_id uuid;
begin
  actor := public.require_role('admin');
  perform pg_advisory_xact_lock(hashtextextended('active induction', 0));
  select id into old_id from public.inductions where is_active for update;
  if old_id = p_event_id then return; end if;
  if not exists(select 1 from public.inductions where id=p_event_id) then raise exception 'Event not found'; end if;
  if exists(select 1 from public.candidates where induction_id=old_id and status in ('waiting','interviewing')) then
    raise exception 'Finish the waiting queue and current interviews before switching events';
  end if;
  update public.inductions set is_active=false where id=old_id;
  update public.inductions set is_active=true where id=p_event_id;
  update public.profiles set current_panel_id=null where current_panel_id is not null;
  insert into public.event_audit(event_id,actor_id,action,from_state,to_state) values(p_event_id,actor,'activated','inactive','active');
  perform public.broadcast_board();
end $$;
revoke all on function public.admin_create_event(text,int), public.admin_activate_event(uuid) from public, anon;
grant execute on function public.admin_create_event(text,int), public.admin_activate_event(uuid) to authenticated;
