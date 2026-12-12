begin;
select no_plan();
select tests.reset_app();
select tests.create_user('boss','admin');
select tests.create_user('first','panelist');
select tests.create_user('second','panelist');
select tests.create_user('camera','photographer');
select tests.create_user('desk','queue_manager');
select set_config('tests.old', public.active_induction_id()::text, true);
select set_config('tests.person', tests.add_candidate(1,'Selected candidate')::text, true);
select tests.add_candidate(2,'Absent candidate');
update public.candidates set checked_in_at=now(), status='interviewed', decision='selected', photo_taken_at=now() where number=1;
insert into public.interviews(induction_id,candidate_id,panel_id,status,ended_at)
values(public.active_induction_id(),tests.candidate_id(1),tests.panel_id('Panel 1'),'ended',now());
select set_config('tests.interview', tests.interview_id(1)::text, true);
insert into public.evaluations(interview_id,panelist_id,recommendation,scores,comments)
values(tests.interview_id(1),tests.user_id('first'),'yes','{"communication":4}','My notes'),
      (tests.interview_id(1),tests.user_id('second'),'maybe','{"communication":3}','Another review');
insert into public.messages(interview_id,author_id,body) values(tests.interview_id(1),tests.user_id('first'),'Panel discussion');

select tests.login_as('boss');
select set_config('tests.live', public.admin_create_event('Next',15)::text, true);
select public.admin_create_event('Unassigned',20);
select public.admin_activate_event(current_setting('tests.live')::uuid);
select is((select count(*)::int from public.my_events()),3,'club admin sees every event');
select throws_ok($$select public.set_decision(current_setting('tests.person')::uuid,'not_selected')$$,
  'P0001','Candidate not found','even admins cannot edit an archived decision');
select public.set_event_access(current_setting('tests.live')::uuid,tests.user_id('first'),'queue_manager');
select public.set_event_access(current_setting('tests.live')::uuid,tests.user_id('desk'),'panelist');
select public.set_event_access(current_setting('tests.old')::uuid,tests.user_id('second'),null);

select tests.login_as('first');
select results_eq($$select name,role from public.my_events() order by name$$,
  $$values ('Next','queue_manager'), ('Test Induction','panelist')$$,'one person has independent roles in two events');
select is((select count(id)::int from public.inductions),2,'direct event list respects the assignments');
select lives_ok($$select public.board_snapshot()$$,'queue manager can open the live board');
select throws_ok($$select public.set_my_panel(null)$$,'42501','Not allowed','old panelist role gives no live panel access');
select set_config('tests.report',public.staff_archive_summary(current_setting('tests.old')::uuid)::text,true);
select ok(current_setting('tests.report')::jsonb @> '{"registered":2,"attended":1,"interviewed":1,"published":false,"selections":[]}',
  'archive reports attendance and interview totals');
select is(current_setting('tests.report')::jsonb->'selections','[]'::jsonb,'unpublished decisions stay private');
select is(jsonb_array_length(current_setting('tests.report')::jsonb->'evaluations'),1,'only one personal evaluation is visible');
select is(current_setting('tests.report')::jsonb#>>'{evaluations,0,comments}','My notes','the panelist sees their own submission');
select is((select count(*)::int from public.candidates where induction_id=current_setting('tests.old')::uuid),0,'raw archive applications stay private');
select is(public.authorize_photo_view(current_setting('tests.person')::uuid),null::text,'archive photos stay private');
select throws_ok($$select public.archived_event_results(current_setting('tests.old')::uuid)$$,
  '42501','Not allowed','staff cannot request full rankings');
select throws_ok($$select public.set_event_access(current_setting('tests.live')::uuid,auth.uid(),'panelist')$$,
  '42501','Not allowed','staff cannot grant themselves a different role');

select tests.login_as('second');
select is((select count(*)::int from public.my_events()),0,'new events do not inherit staff');
select is((select count(id)::int from public.inductions),0,'unassigned account cannot enumerate events');
select throws_ok($$select public.staff_archive_summary(current_setting('tests.old')::uuid)$$,
  '42501','Not allowed','revocation takes effect even with a historical submission');
select throws_ok($$select public.board_snapshot()$$,'42501','Not allowed','no live workspace without assignment');

select tests.login_as('desk');
select is(public.interview_messages(current_setting('tests.interview')::uuid),'[]'::jsonb,'live panelists cannot load archive chat');
select is(public.evaluation_count(current_setting('tests.interview')::uuid),0,'archive tallies stay out of live interview RPCs');
select is((select count(*)::int from public.messages),0,'direct chat reads are also restricted');
select throws_ok($$select public.submit_evaluation(current_setting('tests.interview')::uuid,'{}','yes','edit')$$,
  'P0001','Interview not found','a live panelist cannot edit archived evaluations');
select throws_ok($$select public.post_message(current_setting('tests.interview')::uuid,'late edit')$$,
  'P0001','Interview not found','an archived interview cannot receive new messages');
select is(public.staff_archive_summary(current_setting('tests.old')::uuid)->'evaluations','[]'::jsonb,'archived queue role does not get panel evaluations');
select lives_ok($$select public.set_my_panel(tests.panel_id('Panel 1'))$$,'event role allows the new panelist to take a seat');
select tests.login_as('boss');
select public.set_event_access(current_setting('tests.live')::uuid,tests.user_id('desk'),'photographer');
select is((select current_panel_id from public.profiles where username='desk'),null::uuid,'changing a live assignment releases its seat');
select tests.login_as('desk');
select lives_ok($$select public.photo_queue()$$,'changed live assignment applies immediately');
select throws_ok($$select public.board_snapshot()$$,'42501','Not allowed','previous live permissions are removed');

select tests.as_postgres();
update public.inductions set results_published=true where id=current_setting('tests.old')::uuid;
select tests.login_as('camera');
select results_eq($$select name,role from public.my_events()$$,$$values ('Test Induction','photographer')$$,'archive-only photographer sees one assignment');
select is(public.staff_archive_summary(current_setting('tests.old')::uuid)->'selections',
  '[{"full_name":"Selected candidate","reg_number":"T000001"}]'::jsonb,'staff may read published selections');
select is(public.staff_archive_summary(current_setting('tests.old')::uuid)->'evaluations','[]'::jsonb,'photographer cannot see evaluations');
select throws_ok($$select public.photo_queue()$$,'42501','Not allowed','archived photographer has no live photo workspace');
select tests.as_postgres();
update public.profiles set is_active=false where username='camera';
select tests.login_as('camera');
select is((select count(*)::int from public.my_events()),0,'disabled account sees no assignments');
select throws_ok($$select public.staff_archive_summary(current_setting('tests.old')::uuid)$$,
  '42501','Not allowed','disabled account cannot open its old archive link');
select * from finish();
rollback;
