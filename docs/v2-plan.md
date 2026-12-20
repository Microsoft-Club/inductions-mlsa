# v2 Plan: Microsoft Club GIKI Inductions

As of 25 Nov 2026. This replaces the multi-club platform plan of 31 Oct and 8 Nov 2026, which is kept in [archive/v2-plan-multi-club.md](archive/v2-plan-multi-club.md). The [Claude doc](https://claude.ai/artifact/FuTZRsatfnJreQVoth1nzd) copy still shows the multi-club plan; this file is the one the team builds against.

## Problem

The app already runs Microsoft Club GIKI's inductions, but every new induction needs a developer:

- A new event is created by running `select public.create_induction('…');` in the Supabase SQL editor. It silently replaces the current event, even if interviews are running, and leaves no record of who did it.
- The teams and scoring criteria (Dev, LogiKal, L&D, Marketing, Brainees) are hardcoded in `create_induction()` and in the form layout (`supabase/functions/_shared/formLayout.ts`). Adding Brainees in October 2026 took a migration.
- Candidates arrive through CSV import or a Google Form whose Apps Script calls the `form-sync` function. The form's columns are hardcoded, so changing a question means changing code.
- The screens only show the active event. Past events can't be opened from the app.

## Goals and non-goals

**Goal:** Microsoft Club GIKI can run any future induction on its own. An admin creates the event, builds and publishes the registration form, runs interviews and publishes results, all from the dashboard.

**Success test for v2:** the club runs its next induction, from creating the event to published results, with no SQL, no Google Form and no developer help.

**Non-goals for v2**

- Other GIKI clubs and societies. The app serves Microsoft Club GIKI only. A multi-club version may be revisited later (see the archived plan).
- Interview scheduling or slots.
- Student accounts or sign-in.
- Video uploads. Students submit a Google Drive link instead.
- Conditional logic, quizzes and scoring, response editing, multiple images per field, form themes.
- Email notifications.

## What changed from the multi-club plan

| Part of the 31 Oct / 8 Nov plan | Now |
| --- | --- |
| `organizations`, `memberships` and `organization_id` on every table; per-club RLS | Removed. Roles stay global (`profiles.role`) and policies keep using `has_role(...)`. |
| Platform admin, club invites, club sign-up and club branding | Removed. The club's name and logo are part of the app. |
| Staff invites | Removed. Admins keep creating accounts on the Admin page, as today. |
| Migrating MLSA into the database as club #1, in steps | Removed. Existing rows stay as they are; new columns are added beside them. |
| Limit of 2 events per club per tenure | Removed. It protected a shared platform; one club needs no limit. |
| Open decisions on staff logins, tenure counting, platform-admin access and club recovery | Closed. They only applied to several clubs. |
| Events, lifecycle, conclude and reopen, audit log | Kept, for one club. One event is current at a time. |
| Form builder, public form, responses dashboard | Kept, with one stable `/apply` link. |

## Decisions

Agreed on 31 Oct 2026 and re-scoped to Microsoft Club GIKI on 25 Nov 2026.

| Topic | Decision |
| --- | --- |
| Who uses it | Microsoft Club GIKI only. |
| Staff accounts | Admins create usernames and passwords on the Admin page, as today. The owner account (`adminmlsa`) stays protected. |
| Student identity | No student accounts or sign-in; the form is a public link. Students type their GIKI email, which must match the GIKI student pattern (see Form builder). Whether the student owns that email is not verified (see open decision 5). |
| Interview flow | Unchanged: queue, panels, projector display, evaluations, results. |
| Events | Admins create events from the dashboard. One event is current at a time, and the staff screens work on the current event. |
| Event dates | The admin sets the registration open and close dates, in Pakistan time (Asia/Karachi). Inductions can happen at any time of year. |
| Concluding | An event can be concluded. It becomes read-only and is never deleted, nor are its responses, evaluations, chats or images. |
| Reopening | Any admin can reopen a concluded event once it is current again. |
| Form builder | Our own form, no Google Forms dependency. No conditional logic in v2. |
| Image upload | One image per image field, max 5 MB. A form may have several image fields. |

## Open decisions

Each needs an answer before the phase shown.

| # | Decision | Options | Recommendation | Needed by |
| --- | --- | --- | --- | --- |
| 1 | Team size, and the backend and frontend leads | | | Phase 0 |
| 2 | Which induction is the first to run fully on v2, and its date | Depends on 1 | | Phase 0 |
| 3 | How a new event gets its teams and scoring criteria | (a) copied from the previous event; changing them still needs SQL; (b) copied from the previous event and editable on the Admin page | (b). Teams change between inductions, and the form's team-preference question needs the same list. | Phase 1 |
| 4 | Where form images are stored | (a) Cloudflare R2, through the existing photo handler; (b) a private Supabase Storage bucket | (a). Candidate photos already live in R2, and the local stack (`db:start`) excludes `storage-api`, so (b) also means changing the local and CI setup. | Phase 2 |
| 5 | Whether to verify that a student owns the email they typed | (a) accept unverified email and make an ID-card check at the interview a rule; (b) send a one-time confirmation link to the GIKI address | Team call. (b) closes the impersonation gap but adds email sending and a step that can fail. (a) costs nothing to build. | Phase 2 |
| 6 | Retention of student personal data | No owner or policy yet. Because nothing is deleted, a student cannot have their data removed. | Name an owner in the club and agree a policy. | Before the first registration through the app's own form |

## Alternatives considered

| Option | Chosen | Trade-off |
| --- | --- | --- |
| Build the multi-club platform now | Not now | Other clubs could use it, but most of that work (per-club data, invites, isolation tests, migrating our own data) serves clubs that are not users yet. Revisit after v2. |
| Keep Google Forms with the `form-sync` Apps Script | No | No builder to write, but every induction needs the sheet and script set up again, and changing a question means changing `formLayout.ts`. |
| Our own form builder, kept small in v2 | Yes | The largest piece of work. The field list is cut to what inductions need. |
| One stable `/apply` link that always serves the current event's form | Yes | Posters and social posts can reuse the same link. Registration for the next event cannot open while another event is current, which one club does not need. |
| Student sign-in or email confirmation | Not in v2 | Proves the student owns the email, but adds email sending and an extra step (open decision 5). |
| Store each event's registration phase and move it on a schedule | No | Needs a scheduled job and can drift from the dates. The phase is computed from the dates instead (see Event lifecycle). |

## Terms

- **Event**: one induction, e.g. Fall 2026. Today's `inductions` table.
- **Current event**: the one event the queue, panel, projector, photos and admin screens work on. Today's `is_active` flag.
- **Teams**: the club's teams that candidates choose between (e.g. Dev, Marketing). Each event has its own list; today these are the event's `team_fit` scoring criteria.
- **Queue**: the board where a queue manager sees waiting candidates and sends each one to a free panel.
- **Panel**: a group of panelists who interview one candidate at a time. They read the application, chat with each other and submit evaluations.
- **Projector display**: the `/display` screen. It needs no login, opens with a secret link, and shows which candidate is going to which panel.
- **Results**: the admin's results screen, plus the public `/selected` page that lists the selected candidates once results are published.
- **`has_role(...)`**: the database function every RLS policy uses to check the signed-in user's role.

## Roles and permissions

Roles stay global, as today: each account has one role.

| Role | Can do |
| --- | --- |
| Admin | Manage accounts, panels and settings, as today. Create events, make one current, set its dates, start interviews, conclude and reopen it. Edit teams and criteria (open decision 3). Build and publish forms. See responses, results and past events. |
| Queue manager | Run the queue for the current event: send candidates to panels, reorder, mark arrivals |
| Photographer | Take candidate photos on a phone |
| Panelist | Join a panel, read applications, chat with the panel, submit evaluations |
| Student | Fill the published form at `/apply`; no account and no sign-in |

## Proposed architecture

Three flows are new. Everything else reuses the current Cloudflare Pages app, the Supabase database and functions, and the R2 photo handler.

**1. Creating and switching events** ([#43](https://github.com/Microsoft-Club/inductions-mlsa/issues/43))

1. An admin creates an event on the Admin page. It starts as a draft, not current, with its panels, teams and criteria copied from the current event (open decision 3).
2. When it is ready, the admin makes it current and types its name to confirm. This is refused while anyone in the current event is waiting or in an interview.
3. Making an event current clears every staff member's panel, refreshes every screen, and changes the projector link, because each event has its own `display_key`. CSV imports, and Google Form syncs until Phase 2, go into the new current event.
4. Each action is written to `event_audit`.

**2. Public form submission**

This is the only way anonymous users can write to the database.

1. The student opens `/apply`. The page loads the current event's form through a read-only function, which returns it only while registration is open.
2. The student submits once. The answers and the image files go in a single request to a submit function. If open decision 4 picks R2, this is a Cloudflare Pages Function next to the photo handler.
3. The submit function checks, in order: the event's registration phase, the honeypot field, the rate limit, the GIKI email pattern, and every answer against its field's rules. It never fetches a submitted link.
4. If every check passes, it stores the images, writes the `form_responses` row, and creates or updates the candidate (see Form builder). If any check fails, nothing is stored.

The files and the answers arrive together, so no upload exists without a response and there are no orphan files to clean up. The rate-limit numbers belong in the submit function's design note.

**3. Event phase**

1. One database function returns an event's phase. It works from the registration open and close dates, whether the form is published, whether interviews have started, and whether the event is concluded. Dates are in Pakistan time (Asia/Karachi).
2. The submit function, the RLS policies and the screens all ask this one function, so they cannot disagree, and no scheduled job is needed.

## Data model changes

One Supabase project and one database, as today. There is no `organization_id`; policies keep using `has_role(...)`.

**New tables**

| Table | Holds | Notes |
| --- | --- | --- |
| `forms` | The registration form of one event | Field definitions as JSON. Editable until the first response arrives, then locked. |
| `form_responses` | One student's answers to one event's form | Answers keyed by field id; reg no. and batch stored per response; every submission kept |
| `event_audit` | History of event actions and date changes | Who, when, action, before and after |

**Changed tables and functions**

- `inductions` gains `registration_opens_at`, `registration_closes_at`, `interviews_started_at` and `concluded_at`. `is_active` stays and marks the current event.
- `create_induction()` is split in two, so creating an event and making it current are separate admin actions: `admin_create_event` and `admin_activate_event` (see #43).
- `evaluation_criteria` becomes editable by admins, per event (open decision 3). An event's `team_fit` criteria are its teams.
- `candidates` links to the `form_responses` row it came from. CSV import stays as a fallback and creates candidates without a response.
- Deleting an event is blocked in the database. Today, deleting an `inductions` row removes its candidates, panels and the rest through `on delete cascade`.
- New tables ship with RLS policies built on `has_role(...)`, like the existing ones.

**Storage**

- Candidate photos are stored in Cloudflare R2 today, through `functions/api/photos` and `server/photos/handler.ts`. Form images follow open decision 4 and are stored under their event.
- Today's "delete all photos" action deletes every file in the bucket, which would include past events' photos and breaks the never-deleted rule. Phase 1 removes it; any clean-up follows open decision 6.

**Existing data**

No existing rows are migrated. The new columns are nullable, Fall 2026 stays the current event until an admin makes another one current, and it can be concluded from the dashboard once Phase 1 ships.

## Event lifecycle

The first three phases are computed from the event's dates and whether its form is published. Only "interviews started" and "concluded" are stored.

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Draft
    Draft --> RegistrationOpen: form published and open date reached
    RegistrationOpen --> RegistrationClosed: close date reached, or admin closes early
    RegistrationClosed --> RegistrationOpen: admin extends the close date
    RegistrationClosed --> Interviews: admin starts interviews
    Draft --> Interviews: admin starts interviews (CSV import event)
    Interviews --> Concluded: admin concludes
    Concluded --> Interviews: admin reopens
    note right of Concluded: read-only, never deleted
```

The admin's actions are: make the event current, publish the form, change the dates (including closing registration now), start interviews, conclude and reopen. Each one is written to `event_audit`.

**Rules**

- **One current event.** Only the current event can open registration, start interviews, be concluded or be reopened. To reopen a past event, make it current first.
- **Concluded = read-only.** No new responses, evaluations, chat messages or queue changes. Results, applications, chats and images stay viewable, and responses and results can be exported as CSV.
- **Nothing is deleted.** There is no delete path for events, responses, candidates, evaluations or images, and this is enforced in the database, not just hidden in the UI. The one exception is an event that has never been current, which holds no data.
- **Reopen.** Reopening returns the event to *Interviews*.
- **Past events.** An admin can pick any past event on the Results and Admin screens to view it read-only and export it as CSV.

## Form builder v2 scope

v2 has the field types below and no conditional logic. A submitted response becomes a candidate directly, and Google Form sync is removed.

**Fixed fields on every form**

- **Name.**
- **GIKI email.** It must be `u`, then 7 digits, then `@giki.edu.pk` (e.g. `u2023123@giki.edu.pk`). The 7 digits are the reg no., and the first four are the admission year. Batch = admission year − 1990, so 2023 is batch 33; check this against one more batch before building. The pattern and the batch rule live in one shared function used by the form, the submit function and the dashboard.
- **Phone and department.** The queue and panel screens show these today.
- **Team preferences.** A ranked choice of the event's teams, up to 4, as on today's form. The options come from the event's teams.

**Field types**

Every rule below is checked by the submit function as well as in the browser.

| Type | Validation |
| --- | --- |
| Section heading | None. Groups the fields after it (e.g. General, Dev, Marketing). |
| Short text | Required, max length |
| Long text | Required, max length |
| Single choice (radio) | One option |
| Multiple choice (checkbox) | Min / max selections |
| Dropdown | One option |
| Email | Format |
| Phone | Pakistani mobile format |
| Image upload | One image, JPEG, PNG or WebP, max 5 MB |
| Link | URL. Can be restricted to `drive.google.com` by checking the link's host, with a hint to set sharing to "Anyone with the link". The link is not opened. |

**Builder and publishing**

- Add, edit and reorder fields. Each field has a label, a description and a required toggle.
- Preview the form as a student before publishing.
- The form can be edited until its first response arrives. After that it is locked.
- The current event's published form is served at `/apply` while its registration is open (see Event lifecycle). The Microsoft Club logo appears above its title.
- Every submission is kept, and v2 has no editing after submit.

**Duplicates.** Responses pass through the same import rules the CSV import and Google Form sync use today (`import_candidates_core`). That means one candidate per reg no. per event, with the latest response used by default. A duplicate is flagged as a form warning on the queue board, and an admin can switch the candidate to an earlier response.

**Open-form safeguards.** The email pattern check, a hidden honeypot field and a rate limit in the submit function reduce automated and repeated submissions. They do not stop someone submitting under another student's email (see Risks).

**Responses dashboard**

- Table of all responses, with search and filter by field.
- Per-candidate view grouped by the form's sections. It replaces today's fixed application tabs in the panel screen (General, Dev, LogiKal, L&D, Marketing, Brainees: `AnswerSection` in `supabase/functions/_shared/formRows.ts`).
- CSV export.

**Retiring Google Form sync.** Once the first induction has run on the builder, remove the `form-sync` function, `scripts/google-form-sync.gs`, `docs/google-form-sync.md` and the hardcoded `formLayout.ts`.

**Not in v2** (besides the non-goals): Number, Date and Linear scale fields; multi-page forms; editing a form after its first response; HEIC images; checking that a submitted link opens.

## Phased roadmap

```mermaid
flowchart TD
    P0["<b>Phase 0 · Foundations</b><br/>Commit and merge ui-revamp; set up CI and branch protection<br/>Add database type generation (no script exists today); agree the API contract<br/>Settle open decisions 1 and 2"]
    P1["<b>Phase 1 · Events from the dashboard</b><br/>Create, list and make an event current (#43)<br/>Dates, computed phase, start interviews, conclude and reopen, audit log<br/>Teams and criteria per event; past events read-only with CSV export<br/>Block event deletion; remove the bucket-wide photo delete"]
    P2["<b>Phase 2 · Form builder</b><br/>Builder with sections, publishing, /apply with the club logo<br/>Submit function, image and Drive link fields<br/>Responses become candidates; dashboard and CSV export<br/>Retire Google Form sync"]
    P0 --> P1
    P1 -- "gate: an admin creates and runs an event with no SQL" --> P2
    P2 -- "done when the club runs a full induction from its own form" --> V2["v2 complete"]
```

After Phase 1, the club can already run any induction without SQL, using the Google Form sync or CSV import for registration. No dates are set yet; they depend on open decisions 1 and 2.

## Team split and working agreement

The contract between the backend and frontend is the generated database types plus `src/lib/api.ts`. Anything that changes that contract is reviewed by both.

| Area | Owner | Lives in |
| --- | --- | --- |
| Schema, migrations, RLS, database functions (RPCs) | Backend | `supabase/migrations` |
| Supabase edge functions, Cloudflare Pages Functions, storage rules | Backend | `supabase/functions`, `functions/` |
| Database tests | Backend | `supabase/tests` (pgTAP), `tests/integration` |
| Generated TS types | Backend generates (script added in Phase 0), frontend consumes | `src/lib/types.ts` |
| API client | Shared; changes reviewed by both | `src/lib/api.ts` |
| Screens, components, routing | Frontend | `src/` |
| UI tests | Frontend | `tests/unit/web`, `tests/e2e` |

**Working agreement**

- `main` is protected; every change is a PR with one review, and both sides review contract changes.
- CI runs typecheck, unit, integration, pgTAP and e2e tests on every PR.
- A migration never edits an old migration file; it adds a new one.
- Every new table ships with RLS enabled and a pgTAP test showing which roles can read and change it.
- Before the team starts, the `ui-revamp` work is committed and merged (Phase 0).

## Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| The current event is switched at the wrong time | Interviews in progress lose their panels and queue | Switching is refused while anyone is waiting or in an interview; typed confirmation; audit log |
| Someone submits under another student's email | Fake or duplicate applications | Duplicates flagged by reg no.; open decision 5 |
| Anonymous form abuse | Spam responses or large uploads fill the database or file storage | Honeypot, rate limit, and file size and type checks in the submit function; files are stored only with a valid response |
| Many students share one campus IP address | A per-IP rate limit blocks real students near a deadline | Size the limit for a shared campus address, also limit per email, and test with a deadline-sized burst |
| The club loses admin access | Nobody can create events or accounts | Keep at least two admin accounts; the protected owner account can reset other passwords |
| Realtime load on induction day | Queue, panel and projector screens lag | Re-run the existing `stress:day` script after each phase |
| Students share private Drive links | Panelists hit "request access" mid-interview | Hint on the link field |
| The Supabase project pauses between inductions | Free projects pause when idle, and the app is unused for months at a time | Check the project is running before each induction; review the plan tier if this becomes a problem |
| Personal data is kept forever | A student cannot have their data removed | Open decision 6 |
