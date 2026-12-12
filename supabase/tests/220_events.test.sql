begin;
select no_plan();
select tests.reset_app();
select tests.create_user('boss','admin');
select tests.create_user('desk','queue_manager');
select tests.seat('desk','Panel 1');
select tests.add_candidate(1);
update public.panels set name='Custom' where name='Panel 2';
update public.evaluation_criteria set label='Custom fit' where key='fit_dev';
select tests.login_as('desk');
select throws_ok($$select public.admin_create_event('Next',20)$$,'42501','Not allowed','only admins create');
select throws_ok($$select public.admin_activate_event(gen_random_uuid())$$,'42501','Not allowed','only admins activate');
select tests.login_as('boss');
select set_config('tests.next',public.admin_create_event('Next',20)::text,true);
select throws_ok($$select public.admin_create_event('neXt',10)$$,'P0001','An event with this name already exists','names ignore case');
select is((select is_active from public.inductions where name='Next'),false,'created inactive');
select is((select target_interview_minutes from public.inductions where name='Next'),20,'target saved');
-- Verify stored inactive configuration directly. Operational tables expose only the live workspace.
select tests.as_postgres();
select results_eq($$select name,is_default,sort_order from public.panels where induction_id=current_setting('tests.next')::uuid order by sort_order$$,
  $$select name,is_default,sort_order from public.panels where induction_id=(select id from public.inductions where is_active) order by sort_order$$,'panel configuration copied');
select results_eq($$select key,label,category,sort_order from public.evaluation_criteria where induction_id=current_setting('tests.next')::uuid order by key$$,
  $$select key,label,category,sort_order from public.evaluation_criteria where induction_id=(select id from public.inductions where is_active) order by key$$,'criteria copied');
select tests.login_as('boss');
select public.check_in(tests.candidate_id(1));
select throws_ok($$select public.admin_activate_event(current_setting('tests.next')::uuid)$$,'P0001','Finish the waiting queue and current interviews before switching events','waiting prevents activation');
select public.send_in(tests.candidate_id(1),tests.panel_id('Panel 1'));
select throws_ok($$select public.admin_activate_event(current_setting('tests.next')::uuid)$$,'P0001','Finish the waiting queue and current interviews before switching events','interview prevents activation');
select public.end_interview(tests.interview_id(1));
select public.admin_activate_event(current_setting('tests.next')::uuid);
select is((select array_agg(name) from public.inductions where is_active),array['Next'],'only requested event active');
select is((select count(*) from public.profiles where current_panel_id is not null),0::bigint,'seats cleared');
select is((select array_agg(action order by created_at) from public.event_audit where actor_id=auth.uid() and event_id=current_setting('tests.next')::uuid),array['created','activated'],'both actions audited');
select * from finish();
rollback;
