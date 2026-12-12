begin;
select no_plan();
select tests.reset_app();
select tests.create_user('boss','admin');
select tests.create_user('staff','panelist');
select tests.add_candidate(1,'Archive candidate');
select set_config('tests.archive',public.active_induction_id()::text,true);
select tests.login_as('boss');
select throws_ok($$select public.archived_event_results(current_setting('tests.archive')::uuid)$$,
  'P0001','This event is unavailable in the archive','the archive only serves inactive events');
select public.admin_activate_event(public.admin_create_event('Next',15));
select tests.as_postgres();
select tests.add_candidate(1,'Current candidate');
select tests.login_as('boss');
select is(jsonb_array_length(public.archived_event_results(current_setting('tests.archive')::uuid)->'rows'),1,'only historical rows returned');
select is(public.archived_event_results(current_setting('tests.archive')::uuid)#>>'{rows,0,full_name}','Archive candidate','candidate belongs to requested event');
select is(public.results_table()#>>'{0,full_name}','Current candidate','viewing an archive keeps the active event');
select tests.login_as('staff');
select throws_ok($$select public.archived_event_results(current_setting('tests.archive')::uuid)$$,
  '42501','Not allowed','staff cannot request the full admin results report');
select * from finish();
rollback;
