# Forms and workflows — implemented local module

> **Final integration, December 1, 2026:** This domain is registered and routed in the preserved app. Current full-project service/HTTP/workbook/browser/restart evidence is in [domain verification](../domain-verification.md) and [workflow verification](../workflow-verification.md). Earlier owner-only validation sections and parent handoff instructions are historical cutoffs, not current integration blockers. Domain-specific production limits remain valid.

## Delivery and integration

The service is `src/chms/modules/workflows.ts`, named export `workflowsModule: DomainModule`. The React page is `src/chms/modules/WorkflowsPage.tsx`, default export `WorkflowsPage({ path?: string })`. The parent registry already imports the service and the shell imports the page; the intended route is `/forms`, with optional `/forms/<submissionId>` detail paths. The page uses `useChms()` and the existing `ui.tsx`/OM component primitives. No new dependencies are required.

This module owns **only** `forms`, `submissions`, and `workflowRuns`. Its `seed()` and `project()` return only those collections. Workflow commands do not mutate people, giving, finance, ministries, events, clergy, communications, the original seed, or the original operational IndexedDB repository. The shared local API supplies serialized atomic JSON persistence, command receipts and audit records; this module does not introduce another auth or storage subsystem.

The initial module seed contains eleven published schemas and three explicitly fictional intake examples for `p009` / `h009`: a family-registration request, a memorial request, and a reimbursement intake. These examples are not duplicate financial requests, clergy approvals or operational tasks. Metrics are computed from the current authorized projection, not from seed counts.

## Owned record schemas

All records inherit the exact core envelope: `id`, `tenantId`, `createdAt`, and `updatedAt`. The shared injected business clock is November 4, 2026. Rows use `makeRow`, `addRow`, `reference`, `findRow`, `updateRow`, and the shared capability/family validation helpers.

### `forms`

| Field | Contract |
| --- | --- |
| `type` | One of the eleven immutable workflow types below. It also determines sensitivity, possible assignment roles and next domain. |
| `title`, `description` | Required trimmed text; maximum 150 and 700 characters for saved forms. |
| `status` | `draft`, `published`, or `archived`. Draft/archived forms cannot accept submissions. |
| `isPublic` | Explicit boolean. Public means available to a signed-in parish identity, not anonymous Internet publication. |
| `version` | Starts at 1; increments on each schema save. Existing submissions retain their snapshot/version. |
| `sensitivity` | Server-derived `standard`, `finance`, or `clergy`; callers cannot supply or lower it. |
| `assigneeRole` | Default assignment selected from the type’s authorized roles. |
| `fields` | One to thirty validated field definitions. No scripts, arbitrary validators or client-controlled identity fields. |

A field definition consists of a safe unique `key`, required `label`, supported `type`, and explicit boolean `required`. Optional properties are `help`, `options`, `collection`, `maxLength`, `min`, and `max`. The visual builder edits these properties directly, adds/removes fields, previews the schema, saves versions, and explicitly publishes/archives saved forms.

Supported input types are `text`, `textarea`, `email`, `date`, `select`, `integer`, `money`, `reference`, `facility`, `asset`, and `boolean`. Text/email bounds are 1–4000 characters when provided; default answer length is 2000. Select fields need 1–30 unique nonempty choices. Numeric bounds are nonnegative safe integer limits; **money bounds are integer cents**, not dollars. Reference collections are limited to `people`, `ministries`, `events`, `funds`, and `campaigns`; the builder cannot expose a finance/clergy collection through an arbitrary reference field.

Identity/status keys including `personId`, `householdId`, `tenantId`, `actorId`, requester IDs, `status`, `assigneeRole`, `workflowRunId`, `relatedRecordId`, `constructor`, and prototype keys are rejected as schema keys. Unknown field-definition properties and unknown answer keys are rejected.

### `submissions`

| Field | Contract |
| --- | --- |
| `formId`, `formVersion`, `formTitle`, `formType` | Stable form reference and immutable submission-time metadata. |
| `personId`, `householdId` | Verified target person and their authoritative household at submission time. |
| `requesterPersonId`, `requesterActorId` | Derived from `ChmsContext`, never from the payload or target picker. |
| `data` | Schema-validated normalized scalar answers. Money answers are integer cents; integer answers are numbers; consent answers are booleans; reference answers are stable IDs. |
| `schemaSnapshot` | Original validated field definitions, retained after form edits or archiving. |
| `status` | `submitted`, `assigned`, `in_review`, `approved`, `rejected`, `completed`, or `cancelled`. |
| `assigneeRole` | Persisted staff-role assignment. |
| `workflowRunId` | Unique workflow linkage created with the submission. |
| `reviewDecision`, `reviewReason` | `approve`/`reject` and mandatory requester-visible reason. These are **intake outcomes**, never independent domain authority. |
| `relatedCollection`, `relatedRecordId` | Optional validated link to an existing record in the form’s mapped domain. |
| `completedAt` | Injected business-clock timestamp on explicit completion. |

Form answers are retained when browser validation or service validation fails. Submissions cannot replace requester/tenant/status fields or inject arbitrary answer objects. A target person must be current and living (`deceased`/`transferred` targets are rejected). If the target subsequently changes households, mutations fail closed with a reconciliation message rather than silently transferring family access.

### `workflowRuns`

One run belongs to one submission, matching `submissionId`, `formId`, target `personId`/`householdId`, requester IDs, `status`, and `assigneeRole`.

`history` is append-only through module commands. Each entry has sequential `sequence`, business-clock `at`, `event`, prior/next status (`from`, `to`), actor ID/role, `notes`, and `visibility: requester | staff`. Private staff notes are omitted from requester projections. Completion, assignment, review, withdrawal and notes are recorded in order.

`notifications` holds synchronous **local in-app notices**, not outgoing email/SMS jobs. Each notice contains stable `id`, `at`, `event`, `message`, a recipient person or staff role, and internal `readByActorIds`. Projections return only notices addressed to the current person or an authorized staff role, with a derived `read` boolean. Internal recipient/read-actor fields are omitted. The module deliberately does not write the Communications-owned `notifications` collection.

## Eleven implemented schemas

`form-<type>` is the seeded stable form ID. Each listed field is required unless marked optional.

| Type | Seeded answers and real validation | Default role / next domain |
| --- | --- | --- |
| `new-member` | First/last name, valid contact email, household address, optional valid birth date (not after demo date), affirmative contact consent, optional family notes. | Secretary → People registration/reconciliation. No authentication account is created. |
| `visitor` | First/last name, valid email, calendar visit date, interest (`Visiting`, `Learning about Orthodoxy`, `Membership`), optional help notes. | Secretary → People visitor intake. |
| `stewardship` | Positive exact USD amount, frequency (`One time`, `Monthly`, `Annual`), optional active fund reference, commitment start date, optional note. | Treasurer → existing Giving services; optional link to a matching pledge. No money is collected or posted. |
| `volunteer` | Active ministry reference, availability, optional experience, affirmative contact consent. | Secretary → Ministries application. |
| `baptism-wedding` | Preparation (`Baptism`, `Wedding`), preferred date, ecclesiastical name, optional permitted-family sponsor person reference, preparation notes. | Priest → Orthodox preparation requests. Clergy decision and OM Records authority remain separate. |
| `memorial` | Name of departed (text, not the applicant’s identity), requested date, observance (`Forty days`, `Annual`, `Other`), optional information. | Priest → Orthodox memorial request. |
| `sunday-school` | Active Sunday-school ministry reference (name checked), class level (`Preschool`, `Elementary`, `Middle school`, `High school`), school year (≤20 characters), emergency contact, optional allergies/access needs, affirmative parental/guardian consent. | Secretary → Ministries. This is enrollment interest, not a new classroom-management subsystem. |
| `facility-rental` | Existing synchronized active facility reference, valid start/end dates (end cannot precede start), integer attendance 1–10000, purpose/requested hours, affirmative terms-review consent. | Operations → Events reservations with independent conflict checks. |
| `maintenance` | Existing synchronized active facility, optional active asset belonging to that facility, urgency (`Routine`, `Soon`, `Urgent`), issue/location description. | Operations → preserved original Maintenance repository. |
| `reimbursement` | Positive exact USD amount, expense date not after demo date, category (`Supplies`, `Travel`, `Hospitality`, `Other`), business purpose, receipt/evidence reference. | Treasurer → Financial requests with independent approval/posting. |
| `event-registration` | Open published public event (or staff-authorized event), party size integer 1–20, optional accessibility note, affirmative registration consent. | Secretary → Events registration, where actual eligible-family size, capacity, waitlisting and simulated fees are enforced. |

Facility/asset selectors and command validation use `state.settings.operationsCatalog` populated by the existing `operations.syncCatalog` bridge. Without a synchronized catalog, the page explains the prerequisite and the command rejects invalid/missing references. It never opens or changes operational IndexedDB data. Private invitation-only event enrollment should use Events directly; this intake accepts public events and staff-authorized private events, not all invitation/delegation cases.

Amounts use `moneyCents()`; no floating-point rounding, negative/zero money, three-decimal input or unsafe integers are accepted. Formatting/exports use `usd()` / `decimal()` and CSV escaping uses `safeCsv()`.

## Authorization and projection

The module checks tenant equality, `requireCapability`, actor/person existence and authoritative household match in each command, including direct command-registry calls. Ministry-leader identities also have to match an active ministry’s actual `leaderPersonId`.

Members may target themselves or a permitted household member. `assertOwn()` is verified against actual person/household references; a caller cannot change their family using payload fields. Staff with People management may submit on behalf of another family only when the form’s sensitivity is also within their staff authority. The requester remains the actual staff principal, not the chosen person.

Ordinary users see only submissions they personally requested. A spouse/household member cannot browse or cancel another requester’s submission. The family target picker does not widen requester access. Published public form definitions are available to valid parish identities; staff-only/draft/archived definitions are not exposed to ordinary members.

| Role / capability | Queue and processing behavior |
| --- | --- |
| `forms.read` staff | Standard intake records may be read; reading does not independently authorize assignment/review/completion. |
| `forms.manage` staff | May assign/process standard intake and define permitted forms. |
| Finance staff | Finance form detail requires `forms.read` plus `finance.read`; processing additionally requires `finance.manage` or `finance.approve`. Secretary, Operations and council-summary access do not reveal other families’ finance intakes. |
| Clergy intake staff | Private memorial/preparation form detail and processing require `forms.read` plus `worship.clergy`. Admin wildcard can administer intake, but actual ecclesiastical decisions remain with the priest in Orthodox services. |
| Ministry leader | Only personally requested records plus explicitly role-assigned volunteer/Sunday-school requests matching their authoritative `ministryId`; cannot reassign the queue. |
| Maintenance role | Only personally requested records plus explicitly role-assigned maintenance requests; cannot reassign. |
| Parishioner | Published public forms and their own requester-scoped submissions only; no staff mutation authority. |

Sensitive requests cannot be reviewed by their requester or target person, even when that person holds finance/clergy intake authority. A separate authorized staff principal is required. An approved form is just a review outcome: this module does not approve a Financial Request, pay an expense, authorize a sacrament, create an OM Records reference, confirm a reservation, or reserve event capacity.

Projection is an explicit field allowlist. Unknown persisted submission fields and undeclared answer keys are omitted; invalid snapshot field schemas fail closed. Requester projections omit private notes, history actor IDs/roles, requester actor IDs, notification recipients and internal read-actor arrays. Workflow-run identity links must match the visible submission before history/notices are projected. Projection copies are detached from source state. Guessing `/forms/<id>` never replaces service-layer authorization.

## Persistent action contracts

All payloads below reject unknown keys. The shared command envelope supplies `commandId`; replay semantics, serialization, revision increments and audit insertion come from the core/API. The page calls `command()` and reports success only after commit.

| Action | Payload | Preconditions / effect |
| --- | --- | --- |
| `workflows.submit` | `{ formId, personId, data, expectedHouseholdId? }` | A published form requires authorized access to the applicant and every typed response. People managers acting for others must supply the reviewed household. The built-in preparation form restricts the sponsor choice to the applicant’s currently eligible household members. |
| `workflows.assign` | `{ id, assigneeRole }` | Authorized manager for the form type (not an assignment-only role). Status must be submitted/assigned/in-review; assignee must be allowed for the type. Sets `assigned`, records history and staff-role notice. |
| `workflows.startReview` | `{ id }` | Authorized type/assignment manager; submitted or assigned only. Sets `in_review`. |
| `workflows.review` | `{ id, decision: 'approve' | 'reject', reason }` | Authorized type/assignment manager; submitted/assigned/in-review only; nonempty ≤2000-character reason. Sensitive self-review rejected. Sets intake `approved` or `rejected`, adds requester-visible history/notices. |
| `workflows.complete` | `{ id, notes, relatedRecordId?: string }` | Approved intake only; authorized manager; mandatory notes. Optional record is resolved only in the mapped domain and requires that domain capability plus matching person/family/type/amount/event/ministry/facility/date checks. Closes intake without performing that domain’s decision. An empty reference explicitly means intake-only closure. |
| `workflows.note` | `{ id, notes, visibility?: 'requester' | 'staff' }` | Original requester or authorized manager; closed requests reject notes. Staff-only visibility requires management authority. Default is requester-visible. |
| `workflows.cancel` | `{ id, reason }` | Original context requester only; submitted/assigned/in-review only. Sets final `cancelled` with required reason. |
| `workflows.acknowledge` | `{ id, notificationId }` | Notice must be addressed to the current person or their authorized staff role. Persists the current actor’s read marker. No external send. |
| `workflows.saveForm` | `{ id?, type, title, description, fields, isPublic, assigneeRole }` | `forms.manage` plus form-sensitivity access. New forms start as draft/version 1; edits increment version. Type is immutable. Existing submission snapshots are preserved. |
| `workflows.setFormStatus` | `{ id, status: 'draft' | 'published' | 'archived' }` | `forms.manage` plus sensitivity access; supported schema required; redundant status returns conflict. Retains all historical requests. |

Allowed standard staff assignment roles are Administrator, Secretary, Operations and Priest. Volunteer/Sunday-school also allow Ministry leader; maintenance also allows Maintenance. Finance forms allow Administrator/Priest/Treasurer. Clergy forms allow Administrator/Priest. A role assignment is not an extra auth grant.

### Lifecycle

```text
submitted → assigned → in_review → approved → completed
    │           │           │        (intake only)
    └───────────┴───────────┼→ rejected
                            └→ cancelled (original requester)
```

Managers may review directly from submitted or assigned states, so review-start is optional. An open request may be reassigned. Rejected/completed/cancelled requests are terminal and cannot receive notes, a second review or reassignment. Approved requests require explicit completion; they cannot be silently reopened or cancelled by a member.

## Domain references and functional next actions

The approved detail page describes the actual authority boundary and links to the existing authorized domain workspace. All links are real routes, not placeholder mutation buttons.

For approved volunteer intake, an authorized Ministries manager can explicitly call **`ministries.apply({ ministryId, personId, availability })`** from the detail page. For approved event-registration intake, Events staff can explicitly call **`events.register({ eventId, personId, householdId, count })`**. These are the actual existing services; they enforce their own eligibility, duplicate, family, capacity and waitlist rules. The returned persistent record ID is presented in the completion picker. Creating a domain record and closing the intake are two explicit commits; a failure in the second does not erase the successful domain record. Existing matching records are offered after reload rather than inventing another record.

Other domain operations remain in their dedicated screens: People registration/reconciliation; stewardship/pledge creation; Sunday-school ministry review; clergy preparation/memorial decisions; facility reservations; and requester-originated finance reimbursement submission with independent approval. In particular, Financial Requests derive the requester from their own context, so the workflow page deliberately does **not** let a treasurer silently create a different person’s finance request.

Optional completion links are constrained as follows:

- New-member/visitor → `people`, exact reconciled target person ID.
- Stewardship → `pledges`, matching person or household and exact amount; requires `giving.manage`.
- Volunteer/Sunday-school → `ministryApplications`, matching target person and ministry; requires `ministries.manage`.
- Baptism/wedding/memorial → `worshipRequests`, matching person/family and actual request type; requires `worship.clergy`. A linked submitted request is not a sacramental approval.
- Facility rental → `reservations`, matching facility and requested start/end dates; requires `events.manage`.
- Reimbursement → `financialRequests`, exact target person, reimbursement type and integer-cent amount; requires `finance.manage`. A linked submitted request remains submitted until the separate finance decision.
- Event registration → `registrations`, matching person/family/event and party size; requires `events.manage`.
- Maintenance → separate existing operations repository. No invented ChMS task collection is added; record the actual stable operations task ID in completion notes. Its identity is not asserted to have been validated by this module.

Unavailable/rejected/cancelled/void/voided/declined/archived domain records cannot be linked. Links do not mutate the related row. No official sacramental record contents are copied.

## Page behavior and exports

The page provides a real request queue, typed status/form-type/search filters, direct record detail buttons, schema-driven submission forms, versioned builder, staff assignment, review-start, approve/reject, completion, public/private notes, withdrawal, and recipient-scoped notification acknowledgement. All state-changing controls call persistent commands. Builder/type visibility and action visibility are UX aids, not the security boundary.

Open-request, reviewed-awaiting-follow-up, available-form and unread-notice metrics come entirely from `useChms().state` after service projection. CSV export contains the **currently filtered projected queue**; money is exact decimal USD, unknown/private fields and internal requester identities are omitted, and formula-leading CSV cells are neutralized. No hardcoded metric totals or fake exports are used.

Shared form/grid/table CSS handles responsive layout and dark mode. This module introduces no CSS or component-library overrides. Parent integration owns shell-wide browser/compact/dark-mode validation.

## Verification

Run from the existing source directory on Node 24:

```powershell
node node_modules/tsx/dist/cli.mjs --test validation/chms-workflows.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false
```

The test file uses isolated in-memory reference fixtures, never the production module graph for setup. Its persistence test gives the shared API a temporary OS-directory JSON path and explicit fixture modules; it verifies restart behavior and removes that directory afterwards. It never writes `.data/chms-demo.json`, original seed data, or operational IndexedDB.

The suite covers all eleven schemas; required answers and strict dates/money/enum/consent; reference status/tenant/privacy checks; authoritative family/requester/ministry scope; assigned-role controls; all lifecycle outcomes; private-note/field/run-link projection; notification acknowledgement; versioned custom form publication/archive; idempotency; exact CSV export; shared API restart persistence; and preservation of collections owned by other modules. Initial test failures were repaired rather than waived. Project typecheck was clear after the workflow/page files were complete; no dependency installation was needed.

## Truthful remaining boundaries

This is working plain-local demonstration source, not production identity, ministry/clergy delegation, a public Internet form host, or a finance/clergy decision engine. Shared fictional role-preview headers must be replaced by verified upstream identity in a separately authorized production effort.

The builder does not implement conditional branching, arbitrary cross-field formulas, reusable custom workflow graphs, signatures, spam protection, anonymous submissions, rich attachment uploads, or delegated guardian verification. Receipt/evidence fields are existing document identifiers/free-text references, not uploaded/verified files. Outside-family sponsor selection is staff-mediated; ordinary members can select a family sponsor or describe another sponsor in the notes. Sunday-school is schema-driven registration interest with a ministry handoff, not classroom/medical-record management.

Workflow notices are local and module-scoped. No email/SMS provider, scheduler, payment provider, OMAI, OM Records fetch, or external communications service is contacted. The central Communications notification-center adapter has not been expanded by this module; parent integration may aggregate projected workflow notices if desired.

Only volunteer and event-registration handoffs have an inline domain-create action. Other next actions use the functional dedicated domain screens to avoid inventing or bypassing authority. Cross-domain creation/completion is deliberately not an atomic composite transaction. A linked Financial Request or clergy request can still be awaiting its actual independent domain approval when the intake is closed; the page and history explicitly say intake-only.

Facility and maintenance intake depend on the synchronized existing operations catalog. Maintenance task existence remains in the preserved operations repository and is not falsely validated as a ChMS reference. A target moving households causes stale requests to fail closed; no automatic migration or household-reconciliation command is implemented here.

No automated browser run is claimed for this module in isolation. Source/service tests and TypeScript checks were run; parent owns end-to-end shell, browser, compact layout and dark-mode verification. No managed initialization, code upload, deployment, Git change, global install, live payment/send, or environment switch was performed.
