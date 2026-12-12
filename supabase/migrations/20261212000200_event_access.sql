-- Accounts identify people. Only club admins have authority across events.
create table public.event_memberships (
  event_id uuid not null references public.inductions(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  role public.app_role not null check (role <> 'admin'),
  primary key (event_id, profile_id)
);
create index event_memberships_by_person on public.event_memberships(profile_id, event_id);
alter table public.event_memberships enable row level security;
revoke all on public.event_memberships from public, anon, authenticated;
grant select on public.event_memberships to authenticated;
insert into public.event_memberships(event_id, profile_id, role)
select i.id, p.id, p.role from public.inductions i cross join public.profiles p
where i.is_active and p.role <> 'admin';

create function public.event_role(p_event_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when p.role = 'admin' then 'admin' else m.role::text end
    from public.profiles p left join public.event_memberships m
      on m.profile_id = p.id and m.event_id = p_event_id
   where p.id = auth.uid() and p.is_active
$$;
revoke all on function public.event_role(uuid) from public, anon;
grant execute on function public.event_role(uuid) to authenticated;

create or replace function public.current_app_role() returns text
language sql stable security definer set search_path = '' as $$
  select public.event_role(public.active_induction_id())
$$;
create or replace function public.has_role(variadic p_roles text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.current_app_role() = any(p_roles), false)
$$;
create or replace function public.require_role(variadic p_roles text[]) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.has_role('admin') then
    -- A staff operation must finish on the event and assignment it was authorized for.
    perform pg_advisory_xact_lock_shared(hashtextextended('active induction', 0));
    perform pg_advisory_xact_lock_shared(hashtextextended('event access:' || auth.uid()::text, 0));
  end if;
  if not public.has_role(variadic p_roles) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return auth.uid();
end $$;

create policy admin_reads_assignments on public.event_memberships for select to authenticated
using ((select public.has_role('admin')));
alter policy "staff read inductions" on public.inductions using (public.event_role(id) is not null);

-- Raw operational records belong exclusively to the live workspace. An archive
-- exposes the limited report below, even for somebody staffed on both events.
create policy live_event_only on public.candidates as restrictive for select to authenticated
using (induction_id in (select id from public.inductions where is_active));
create policy live_event_only on public.panels as restrictive for select to authenticated
using (induction_id in (select id from public.inductions where is_active));
create policy live_event_only on public.queue_entries as restrictive for select to authenticated
using (induction_id in (select id from public.inductions where is_active));
create policy live_event_only on public.interviews as restrictive for select to authenticated
using (induction_id in (select id from public.inductions where is_active));
create policy live_event_only on public.evaluation_criteria as restrictive for select to authenticated
using (induction_id in (select id from public.inductions where is_active));
create policy live_interview_only on public.messages as restrictive for select to authenticated
using (interview_id in (select id from public.interviews));
create policy live_interview_only on public.evaluations as restrictive for select to authenticated
using (interview_id in (select id from public.interviews));

-- Realtime subscriptions can outlive an assignment. Broadcast only an
-- invalidation; subscribers already fetch the data through authorized reads.
create or replace function public.broadcast_interview(p_interview_id uuid, p_event text, p_payload jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send('{}'::jsonb, p_event, 'interview:' || p_interview_id::text, true);
exception when others then
  raise warning 'broadcast_interview failed: %', sqlerrm;
end $$;
alter policy "panelists receive interview broadcasts" on realtime.messages using (
  extension = 'broadcast' and (select public.has_role('admin','panelist'))
  and exists (select 1 from public.interviews i where 'interview:' || i.id::text = (select realtime.topic()))
);

create or replace function public.interview_messages(p_interview_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_role('admin','panelist');
  return coalesce((select jsonb_agg(public.message_json(m) order by m.created_at)
    from public.messages m join public.interviews i on i.id = m.interview_id
    where i.id = p_interview_id and i.induction_id = public.require_active_induction()), '[]'::jsonb);
end $$;
create or replace function public.evaluation_count(p_interview_id uuid) returns int
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_role('admin','panelist');
  return (select count(*)::int from public.evaluations e join public.interviews i on i.id = e.interview_id
    where i.id = p_interview_id and i.induction_id = public.require_active_induction());
end $$;
create or replace function public.authorize_photo_view(p_candidate_id uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare c public.candidates;
begin
  perform public.require_role('admin','queue_manager','panelist','photographer');
  select * into c from public.candidates where id = p_candidate_id and induction_id = public.require_active_induction();
  if public.current_app_role() = 'photographer' and c.status is distinct from 'waiting' then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if c.photo_taken_at is null then return null; end if;
  return public.photo_key(c.induction_id, c.id);
end $$;

create function public.my_events() returns table(id uuid, name text, is_active boolean, role text)
language sql stable security definer set search_path = '' as $$
  select i.id, i.name, i.is_active, public.event_role(i.id) from public.inductions i
  where public.event_role(i.id) is not null order by i.is_active desc, i.created_at desc, i.id
$$;

create function public.set_event_access(p_event_id uuid, p_profile_id uuid, p_role public.app_role) returns void
language plpgsql security definer set search_path = '' as $$
declare live boolean; account_role public.app_role; previous public.app_role;
begin
  perform public.require_role('admin');
  perform pg_advisory_xact_lock_shared(hashtextextended('active induction', 0));
  perform pg_advisory_xact_lock(hashtextextended('event access:' || p_profile_id::text, 0));
  select is_active into strict live from public.inductions where id = p_event_id;
  select role into strict account_role from public.profiles where id = p_profile_id for update;
  if account_role = 'admin' or p_role = 'admin' then raise exception 'Club admins manage all events'; end if;
  select role into previous from public.event_memberships where event_id = p_event_id and profile_id = p_profile_id;
  if previous is not distinct from p_role then return; end if;
  if p_role is null then
    delete from public.event_memberships where event_id = p_event_id and profile_id = p_profile_id;
  else
    insert into public.event_memberships(event_id,profile_id,role) values(p_event_id,p_profile_id,p_role)
    on conflict (event_id,profile_id) do update set role = excluded.role;
  end if;
  if live then
    update public.profiles set current_panel_id = null where id = p_profile_id and current_panel_id is not null;
    perform public.broadcast_board();
  end if;
end $$;

create function public.staff_archive_summary(p_event_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare event public.inductions; assigned text := public.event_role(p_event_id);
begin
  if assigned is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into event from public.inductions where id = p_event_id and not is_active;
  if not found then raise exception 'This event is unavailable in the archive'; end if;
  return jsonb_build_object(
    'name', event.name, 'published', event.results_published,
    'registered', (select count(*) from public.candidates where induction_id = event.id),
    'attended', (select count(*) from public.candidates where induction_id = event.id and checked_in_at is not null),
    'interviewed', (select count(distinct candidate_id) from public.interviews where induction_id = event.id and status = 'ended'),
    'selections', coalesce((select jsonb_agg(jsonb_build_object('full_name',full_name,'reg_number',reg_number) order by number)
      from public.candidates where induction_id = event.id and event.results_published and decision = 'selected'), '[]'::jsonb),
    'evaluations', coalesce((select jsonb_agg(jsonb_build_object('interview_id',i.id,'name',c.full_name,'scores',e.scores,
        'recommendation',e.recommendation,'comments',e.comments) order by i.started_at)
      from public.evaluations e join public.interviews i on i.id = e.interview_id
      join public.candidates c on c.id = i.candidate_id where assigned = 'panelist'
        and i.induction_id = event.id and i.status = 'ended' and e.panelist_id = auth.uid()), '[]'::jsonb),
    'criteria', coalesce((select jsonb_object_agg(key,label) from public.evaluation_criteria where induction_id = event.id and assigned='panelist'), '{}'::jsonb)
  );
end $$;
revoke all on function public.my_events(), public.set_event_access(uuid,uuid,public.app_role), public.staff_archive_summary(uuid) from public, anon;
grant execute on function public.my_events(), public.set_event_access(uuid,uuid,public.app_role), public.staff_archive_summary(uuid) to authenticated;
