# Native induction forms MVP design

- **Status** · Proposed for review
- **Repository baseline** · `ecffeaa`
- **Next development checkpoint** · PR 1 only

## Goal and scope

Give Microsoft Club GIKI admins a native registration form they can build, preview and publish without code changes. Applicants use `/apply` without an account. This design proposes the changes for [Issue #44](https://github.com/Microsoft-Club/inductions-mlsa/issues/44). The existing system takes applications through Google Forms sync and CSV import. Both paths stay available until later migration and retirement work.

Use the existing React, TypeScript, Tailwind, Supabase and Cloudflare Pages stack. Each induction can have one form. Resolve the current induction through `inductions.is_active` and the existing database helpers. Admins use `/admin/form` and share the single public path `/apply`. Issue #44 can proceed independently of event-management work.

The broader [V2 plan](v2-plan.md) includes multi-club tenancy, event lifecycle changes and immutable form versions. Those are deferred. This increment also defers sections, ranked team preferences, image uploads, Google Drive fields, registration dates, conditional logic, quizzes, themes, multi-page forms, response editing and email notifications. Student accounts and email ownership verification are outside the issue.

## Architecture

~~~mermaid
flowchart LR
    Admin["Admin · /admin/form"] --> Builder["Form builder"]
    Builder -->|"Draft preview"| View["Shared FormView"]
    Builder -->|"Admin RPCs"| Forms["Supabase · forms"]
    Applicant["Applicant · /apply"] --> Page["ApplyPage"]
    Forms -->|"public_form()"| Page
    Page -->|"Render public form"| View
    View -->|"Public submit only"| API["Cloudflare Pages · POST /api/apply"]
    API -->|"Check open state and schema"| Forms
    API -->|"Restricted write RPC"| Responses["Supabase · form_responses"]
    Responses -->|"PR 5 · count, table, CSV"| Builder
    Responses -->|"PR 6 · map into intake"| Intake["Existing candidate intake"]
~~~

The proposed frontend files are `src/forms/FormBuilderPage.tsx`, `src/forms/QuestionCard.tsx`, `src/forms/FormView.tsx` and `src/forms/ApplyPage.tsx`. Register the routes in the existing router and extend `src/lib/api.ts` and `src/lib/types.ts` as their calls and result shapes are introduced.

## Shared field model and validation

Define the field model and runtime validator in `supabase/functions/_shared/formSchema.ts`. Keep the module usable from the browser and the Pages Function, following the repository's runtime-independent shared code convention.

~~~ts
type Field = {
  id: string;
  type: 'short_text' | 'paragraph' | 'radio' | 'checkbox' | 'dropdown';
  title: string;
  description: string;
  required: boolean;
  options?: string[];
  fixed?: 'full_name' | 'giki_email' | 'phone' | 'department';
};
~~~

- Keep field IDs stable across edits and reordering. A duplicate custom question receives a fresh ID. Store answers as a JSON object keyed by field ID. Choice values are option strings, with no separate option IDs or section mappings.
- Every form includes one required protected field for each of Full name, GIKI email, Phone and Department. Preserve their IDs and fixed meanings when editing. Admins can change their labels and descriptions before questions lock. Use the `fixed` marker for identity and intake mapping.
- `validateAnswers(form, answers)` takes the form schema and an untrusted answer payload and returns either validated answers or validation errors keyed by field ID, with a form-level error for invalid payload shape. Enforce required values, value types and option membership. Text, radio and dropdown answers are strings. Checkbox answers are arrays of option strings. Reject unknown field IDs and choices outside the configured options. Validate the protected Phone field against the Pakistani mobile-number format.
- Preview and the applicant page use these same rules for feedback. The server runs the validator against the authoritative schema. Validate the GIKI email format in the V2 plan, for example `u2023123@gik.edu.pk`. Derive the registration number and batch from that email for candidate intake, following the plan's example of entry year 2023 mapping to batch 33. A format check establishes no claim of ownership.

## Database and authorization

The proposed migration adds only these two tables.

| Table | Columns and constraints |
| --- | --- |
| `forms` | Primary key `id`. Required, unique `induction_id` references `inductions.id`. Store `title`, `description` and the ordered `fields` JSON array, plus nullable `published_at`, `accepting_responses` (default false), `updated_by` referencing `profiles.id`, and `updated_at`. An accepting form must be published. |
| `form_responses` | Primary key `id`. Required `form_id` references `forms.id`, with many responses per form. Store required `answers` as a JSON object and set `submitted_at` in the database. Index `form_id` for response reads and lock checks. Preserve individual accepted responses, including repeated registrations. |

Enable RLS on both tables using `has_role('admin')` for private reads. Active admins can read forms and responses. Mutations follow the repository's RPC-only convention, with `require_role('admin')` on admin functions and narrowly scoped grants for each entry point. Anonymous users and other staff roles have no direct access to either table. Follow the existing `SECURITY DEFINER`, empty `search_path` and explicit execute-grant conventions.

| Entry point | Access and behavior |
| --- | --- |
| `admin_save_form(...)` | Active admin. Create or save the active event's form. Validate the field definition, including unique IDs and preservation of protected fields. The database rejects changes to `fields` after the first accepted response. The overall title and description remain editable. |
| `admin_publish_form()` | Active admin. Publish the active event's saved form after confirmation in the builder and open it for responses. |
| `admin_set_accepting(bool)` | Active admin. Close or reopen the active event's published form. Closing or reopening leaves question locking in force. |
| `public_form()` | Callable by `anon`. Return only the active event's applicant-facing definition while it is published and accepting. Exclude drafts, audit fields and responses. |
| Response write RPC | Service role only. Recheck active event, open state and the schema used for validation before inserting. Serialize with form edits so a write cannot race the first-response lock. |

## Admin and applicant workflows

**Admin.** Open the Form page from `/admin`. Start a draft with the four protected fields when the active event has no form. Add, edit, duplicate, delete and move custom questions up or down. Edit required status and add, rename, remove or reorder choices. Save the draft, try it in `FormView` preview mode, and confirm publication. Preview exercises validation without making a submission request. Copy `/apply`, close or reopen registration, and, from PR 5, see the response count, table and CSV export. Once a response is accepted, the builder reflects the database lock on all question changes.

**Applicant.** Open `/apply` without signing in. Show the Microsoft Club logo above the form title and render the public definition through `FormView`. Show registration as closed when no open form is available. Validate while the applicant fills the form, submit to `POST /api/apply` and show confirmation after a successful write.

The Pages Function at `functions/api/apply.ts` performs these checks in order.

1. Resolve the current event's published form and check that it is accepting responses.
2. Check that the hidden honeypot is empty.
3. Enforce per-IP rate limiting.
4. Run `validateAnswers` with the authoritative form schema.

Only passing requests reach the restricted write RPC. Keep `SUPABASE_SERVICE_ROLE_KEY` in the server-side Pages environment, out of frontend code, browser bundles and source control.

## Six-PR roadmap

Each PR leaves `main` working. Follow the V2 working agreement for PR review and joint review of shared contracts. Use an append-only migration and test privileges alongside behavior.

| PR | Deliverable | Acceptance criterion |
| --- | --- | --- |
| 1 | Shared field model and validation, two tables, RLS, database functions and tests | Vitest covers required answers, types, allowed options, the GIKI email format and the Pakistani mobile-number format. pgTAP proves one form per event, protected fields, RPC grants, private drafts, publish and close state, and database question locking while allowing title and description edits. |
| 2 | Admin form builder | An active admin reaches `/admin/form` from Admin, sees the protected fields and can add, edit, duplicate, delete and reorder custom questions, manage options and required status, and reload a saved draft. |
| 3 | Shared renderer and preview | `FormView` renders all five types and reports validation errors in preview without persisting answers. |
| 4 | Publishing, public `/apply` and secure submission | An admin confirms publication, copies the link, and can close and reopen registration. An anonymous applicant can submit an open form and see confirmation. Closed, stale, honeypot and invalid requests, or requests that exceed the per-IP rate limit, store no response. Required-field and invalid-choice failures are rejected even with browser checks bypassed. |
| 5 | Response count, table and CSV export | Admins can count, inspect and export accepted responses, including repeats. Playwright passes the build, preview, publish, submit and view-response workflow. |
| 6 | Candidate intake integration | Each accepted native response is processed through the existing candidate intake using `import_candidates_core` where compatible. Repeated registrations are flagged under the existing policy, original responses are preserved, and Google Forms sync and CSV import keep working. |

## Implementation considerations

- **Draft visibility after publication.** Saving a draft must keep its unpublished changes private. Issue #44 also allows question edits up to the first accepted response. A single public definition read directly from the editable row would expose those edits as they are saved. Before PR 1 fixes the schema and RPC contract, confirm how saved edits become public and how the two-table design will retain the last published definition if needed.
- **Concurrent edits and first submission.** A response-existence check alone leaves a race. Proposed approach: use a common transaction lock on the form for definition changes, publication, acceptance toggles and response insertion. After taking it, recheck the relevant state. If the insert wins, question edits must fail. If the public schema changes first, the submitter must refresh. Confirm the lock and recheck design in PR 1 and exercise both orderings in database tests.
- **Stale applicants.** Answers can still look valid after a question changes or the active event switches. Consider an opaque marker tied to the form ID and the public question definition, returned by `public_form()` and submitted with the answers. Compare it to the validated schema and again at insert time. Confirm which changes invalidate the marker and how `/apply` prompts applicants to reload. This requires no version history.
- **Candidate mapping in PR 6.** Use the response's form to identify the induction and the fixed markers to read identity data. Reuse `import_candidates_core` where compatible. The current intake matches normalized registration numbers, flags repeats and can refresh application details while preserving candidate number, status, queue position and decision. Keep original native response rows. Confirm how custom answers appear in the existing section-based views, how deferred preference slots are represented, and how repeats are surfaced across the native and legacy paths. These decisions belong to PR 6.

## Repository references

- [V2 plan](v2-plan.md) for locked identity decisions, broader form-builder scope and the working agreement. [Architecture](architecture.md) for current access, routing, intake and testing conventions.
- [Core schema](../supabase/migrations/20260925000100_core_schema.sql) and [snapshot RPCs](../supabase/migrations/20260925000200_snapshots_realtime.sql) for `is_active`, role checks and public RPC grants. [Results RPCs](../supabase/migrations/20260925000800_admin_results.sql) for `published_results()`.
- [Routes](../src/app/routes.tsx), [API client](../src/lib/api.ts), [API types](../src/lib/types.ts) and the [Pages photo handler](../functions/api/photos/%5B%5Bpath%5D%5D.ts) for frontend and hosting integration.
- [Shared form layout](../supabase/functions/_shared/formLayout.ts), [row mapping](../supabase/functions/_shared/formRows.ts), [CSV parser](../src/csv/parseFormExport.ts), [intake RPCs](../supabase/migrations/20260929000300_google_form_sync.sql), [Google Form sync](google-form-sync.md) and [application tabs](../src/panel/ApplicationTabs.tsx) for legacy compatibility.
- [Security tests](../supabase/tests/090_security.test.sql), [form sync tests](../supabase/tests/160_form_sync.test.sql), [Vitest configuration](../vitest.config.ts) and [Playwright configuration](../playwright.config.ts) for existing test patterns.
