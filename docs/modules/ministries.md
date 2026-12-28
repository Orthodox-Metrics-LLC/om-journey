# Ministries & Volunteers — implemented local module

> **Final integration, December 1, 2026:** This domain is registered and routed in the preserved app. Current full-project service/HTTP/workbook/browser/restart evidence is in [domain verification](../domain-verification.md) and [workflow verification](../workflow-verification.md). Earlier owner-only validation sections and parent handoff instructions are historical cutoffs, not current integration blockers. Domain-specific production limits remain valid.

## Source and integration

The module service is `src/chms/modules/ministries.ts`, exporting the named `ministriesModule: DomainModule`. Its page is the default `MinistriesPage({ path?: string })` export in `src/chms/modules/MinistriesPage.tsx`. The parent-owned `src/chms/registry.ts` registers the service; the parent-owned shell renders the page at `/ministries` and passes detail paths such as `/ministries/m001`.

The page obtains the one shared projected parish state from `useChms()`. It does not contain independent people, ministry, event or volunteer datasets. Buttons and forms invoke the existing persistent `/api/chms/command` API via `command()`. Success appears only after the command promise resolves. API errors retain form values. The shared service supplies atomic JSON writes, backup, command receipts, revision increments and audit history; this module does not open, migrate, reset or otherwise touch the existing operational IndexedDB repository.

Only these four collections are owned, seeded and projected: `ministries`, `volunteers`, `assignments`, and `ministryApplications`. No other domain collection is returned or mutated by this module. All new references use shared IDs in `people` and `events`.

No package changes, global installs, Git edits, managed initialization, synchronization, deployment, live sends or payments are required or performed.

## Seed graph

The module seeds exactly 12 ministries, `m001` through `m012`: Choir, Altar servers, Readers, Chanters, Sunday school, Youth, Hospitality, Charitable outreach, Festival committee, Prosphora, Council support, and Grounds. It seeds exactly 60 volunteer membership records, `v001` through `v060`, each linked to the corresponding `p001` through `p060`, with five memberships in each ministry. The five people with inactive/transferred/deceased-style statuses in the shared people graph (`p019`, `p037`, `p038`, `p043`, `p057`) have inactive volunteer membership records; commands always recheck the person's actual current status rather than trusting seed membership status.

The demo ministry leader is `p006`, leading `m001`. The choir roster also contains the parishioner demo `p009`. Five initial assignments at shared Divine Liturgy `e001`, November 8, 2026, cover choir (`p009`), altar server, reader, chanter, and hospitality. A further 24 assignments link each of `e002` through `e025`. The assignment dates align with the inspected shared event seed, including the festival on November 14 and historical September/October events. There are 29 initial assignment records in total. These are assignment fields, not copied calendar objects.

Historical and November 4 assignments are accepted but not yet marked present/absent. This makes attendance actionable in the fictional demo without fabricating attendance. Future assignments begin pending. No sample application or document reference falsely claims a real filing or upload.

New commands may legitimately increase these seed counts. There is no hardcoded dashboard total of 12 or 60.

## Record schemas

Every row has the shared envelope: `id: string`, `tenantId: string`, `createdAt: ISO instant`, `updatedAt: ISO instant`. IDs and tenant identity cannot be supplied or overridden in command payloads. The demo uses tenant `1` and the injected business date `2026-11-04` / instant `2026-11-04T15:00:00Z`.

### `ministries`

| Field | Type and contract |
| --- | --- |
| `name` | Required trimmed string, maximum 120 characters; case-insensitively unique within the tenant. |
| `leaderPersonId` | Eligible shared person reference; the leader has an active membership on this roster. |
| `description` | Required trimmed string, maximum 2,000 characters. |
| `status` | Seed/new ministries are `active`; inactive stored ministries reject new applications and assignments. There is no ministry deletion or archival command. |
| `announcement` | Optional trimmed string, maximum 2,000 characters; local detail announcement, not an outbound communication. |
| `documentReferences` | At most ten `{ label, reference }` entries. Label is required, maximum 100 characters. Reference is required, maximum 160; an identifier, not a remote/executable URL. |

Document metadata and announcements belong to the visible ministry description. They do not include document content, credentials or private staff fields. Nested projection keeps only `label` and `reference` from each document entry.

### `volunteers`

| Field | Type and contract |
| --- | --- |
| `ministryId`, `personId` | Shared ministry/person references; one membership per ministry/person pair. A person may join multiple ministries. |
| `availability` | Standing availability, up to 1,000 characters. Empty when the person joined for a single service and has not shared a regular schedule. |
| `status` | `active` or `inactive`. |
| `roleLabel` | Roster description, e.g. `Team volunteer` or `Ministry leader`. |
| `joinedDate` | Business date of initial membership. |

Availability is private roster information, not a public directory field. No emergency contact, staff note or other arbitrary extension field is projected.

### `ministryApplications`

| Field | Type and contract |
| --- | --- |
| `ministryId`, `personId` | Tenant-scoped references. |
| `availability` or `serviceNote` | A regular application carries availability. An offer with an `openingId` carries a note for that service only. Each accepts up to 1,000 characters. |
| `status` | `pending` → `approved` or `declined`, with no re-review of a final application. |
| `submittedDate`, `reviewedDate` | Demo business dates; reviewed date is empty while pending. |
| `decision` | Empty while pending, then `approve` or `decline`. |
| `submittedBy`, `reviewedBy` | Internal actor identifiers; excluded from every row projection and returned command record. |

A person may have one pending general application per ministry and a separate offer for each opening. A dated approval creates a pending assignment, with separate confirmation, and never copies its note into regular availability. A pending general application can still fill a blank schedule if the dated offer was approved first. It cannot overwrite a later roster edit.

### `assignments`

| Field | Type and contract |
| --- | --- |
| `ministryId`, `personId`, `volunteerId` | Consistent ministry, shared person and active roster membership. |
| `eventId` | Shared calendar reference. |
| `date` | Valid business date of this actual assignment occurrence. |
| `roleLabel` | Required trimmed service role, maximum 100 characters. |
| `recurrence` | `none`, `weekly`, `biweekly`, or `monthly`. |
| `endDate` | The inclusive end bound; equals date for a single assignment. |
| `seriesId` | The first created assignment's ID for command-created series. Seed single records have an empty series ID. |
| `status` | `pending`, `accepted`, `declined`, `substitute_requested`, `substituted`, `completed`, or `cancelled`. |
| `response` | Last canonical response value, or empty initially. |
| `substitutePersonId` | Optional suggested/approved nominee. |
| `replacementAssignmentId`, `replacesAssignmentId` | Reciprocal original/replacement references when a substitute is approved. |
| `present` | `null` until attendance is recorded; then an actual boolean. |
| `attendanceRecordedAt` | Injected demo instant when attendance is recorded. |
| `assignedBy`, `respondedBy`, `attendanceRecordedBy`, `priorStatus` | Internal actor/transition fields; never projected or returned in command records. |

A recurrence is materialized into individual records, atomically. Weekly is seven days, biweekly fourteen. Monthly preserves the original day and clamps to the last day of short months (January 31 → February 28 → March 31). The end bound must be no more than 366 days after the first occurrence; at most 53 occurrences are accepted. A new series cannot start before the demo business date. The first assignment must match the selected event date, derived from the event's actual `start` instant in the configured parish timezone (or legacy `date`/`startDate`).

Conflict checking is deliberately conservative: a volunteer cannot have two noncancelled/nondeclined/nonsubstituted assignments on the same business date, including different ministries or events. All dates are validated before the first row is inserted. A declined assignment releases the date; reacceptance checks the date again.

## Authorization and projections

Every command independently checks `context.tenantId === state.tenantId` and invokes `requireCapability`, including when its `run()` is called directly rather than through the shared command wrapper. `reference`, `findRow` and tenant-filtered `rows` validate all joined records. Unknown payload keys are rejected, so caller-supplied identity, tenant, status and private actor fields cannot be injected.

- Administrator and priest have parish-wide ministry management and private roster/application access.
- The demo ministry leader has access only to `m001`, and only while both `context.ministryId === 'm001'` and the actual ministry's `leaderPersonId === context.personId`. Spoofing a different ministry ID does not expand access. Creating ministries or changing leaders is denied to this role. Every related command resolves the record's ministry and enforces the same scope.
- All other roles, including parishioner, secretary, treasurer, council, operations and maintenance, receive the active ministry catalog but only their own volunteer records, applications and assignments. This is intentionally more restrictive than granting every `ministries.read` role the full private roster.
- Self-service means the exact `personId`, not anyone in the same household. `assertOwn` is used with an explicit exact-person check, preventing its broad staff/household exceptions from becoming volunteer impersonation.
- A private event selected by a leader must be within the ministry/invitation scope: linked ministry, invited person, verified household or permitted role. Public event access does not expand ministry scope. Private event/person contents that another module does not project are rendered as protected identities rather than copied into ministry data.

`ministriesProjection()` returns only the four owned keys and uses explicit field allowlists, including nested document-reference filtering. Arbitrary private extension fields and internal actor/history fields are removed. It returns copies, not mutable references to source records. The page hides unauthorized controls for clarity, but command/projection checks remain the actual access control.

## Action catalog

All payloads below are JSON objects. The shared API command envelope is `{ action, payload, commandId }`. Shared receipts make an identical replay idempotent; reusing an identifier with a different payload/action/actor produces a conflict.

### Mandatory actions

| Action | Payload | Required capability and behavior |
| --- | --- | --- |
| `ministries.create` | `{ name, leaderPersonId, description }` | `ministries.manage`; additionally denies ministry leaders. Creates a real ministry and its active leader roster membership. Validates duplicate name and eligible shared leader. |
| `ministries.apply` | `{ ministryId, personId, availability, openingId? }` | `ministries.read` for the applicant or a scoped manager. The same input field supplies the service note for a dated offer. Rechecks current ministry, person and opening eligibility. |
| `ministries.reviewApplication` | `{ id, decision: 'approve' \| 'decline' }` | `ministries.manage`, own ministry for leader. Pending only. Approval rechecks eligibility and uses a single roster entry. Dated offers require an eligible open position. Decline adds no volunteer. |
| `ministries.assign` | `{ ministryId, personId, eventId, date, roleLabel, recurrence: 'none' \| 'weekly' \| 'biweekly' \| 'monthly', endDate }` | `ministries.manage`, ministry scoped. Person must be eligible and active on that roster. Shared event must be `published` (legacy fixture `scheduled` also accepted); drafts/cancelled/unknown statuses rejected. Recurrence validates dates and checks conflicts atomically. `endDate` may be empty/omitted only for `none`. |
| `ministries.respond` | `{ id, response, substitutePersonId?, ...assignmentReview(row) }` | `ministries.read`; own assignee or scoped manager. `response` is one of the values described below. Manager-only branches independently require `ministries.manage`. |
| `ministries.attendance` | `{ assignmentId, present: boolean, ...assignmentReview(row) }` | `ministries.manage`, ministry scoped. Accepted assignments on/before the demo business date only. Unavailable/cancelled events rejected. Attendance is final and changes status to `completed`. |

The review includes `expectedPersonId`, `expectedStatus` and `expectedResponseVersion` for this duty. Responses and attendance require the same review. A stale review returns 409 and the user can check the latest decision before choosing again.

`ministries.respond` supports:

1. `accept`: pending or declined → accepted; check current eligibility, event status and date conflicts. An already accepted response conflicts rather than silently resaving.
2. `decline`: pending or accepted → declined. Also allows a pending assignment at a now-cancelled event to be declined. A substitute nomination cannot accompany accept/decline.
3. `substitute`: pending or accepted → substitute_requested. Nomination is optional; if supplied, it must be a different active same-ministry volunteer with no date conflict. Ordinary self-service may request a leader-chosen replacement without receiving anyone else's roster. Past assignments cannot request substitutes.
4. `approve_substitute`: manager-only, pending substitute request only. Uses the supplied or previously nominated person, validates roster and conflict again, retains the original as `substituted`, and creates a linked **pending** replacement assignment. Approval does not falsely claim the substitute has accepted.
5. `reject_substitute`: manager-only. Restores the original pending/accepted status and clears the nomination.
6. `cancel`: manager-only. Retains the original record as cancelled and releases its date slot.

Completed, cancelled and substituted records cannot be reopened. A pending substitute request must be reviewed before ordinary accept/decline. Cancel remains a management escape path for unresolved assignments. There is no silent reassignment or destructive record deletion.

### Additional functional actions

| Action | Payload | Contract |
| --- | --- | --- |
| `ministries.update` | `{ id, name?, leaderPersonId?, description?, announcement?, documentReferences? }` | `ministries.manage`; at least one change. Same ministry scope and string/duplicate validation. Only administrator/priest can change leaders; ensures new leader has active roster membership. |
| `ministries.availability` | `{ id: volunteerId, availability }` | `ministries.read`; exact own person or scoped manager. Saves private availability. |
| `ministries.roster` | `{ id: volunteerId, status: 'active' \| 'inactive' }` | `ministries.manage`; same ministry scope. Reactivation rechecks person eligibility. Inactivation rejects current leader and outstanding pending/accepted/substitute-requested assignments, which must be resolved first. |

Results contain a truthful message, an allowlisted record, and relevant changed IDs. The shared command wrapper commits/revisions/audits the command; rejected commands do not mutate the source state.

## Page features and exports

The page implements searchable catalog selection, per-ministry descriptions/leaders, local announcements, document-reference editing, creation, private rosters, availability editing, active/inactive roster controls, application submission and approval/decline, individual/recurring scheduling, status filtering, assignment acceptance/decline/cancellation, nominee request/approval/denial, and present/absent attendance controls. It uses the existing UI primitives and parent CSS, not a new visual system. Only authorized options are taken from shared projected people/events/rosters; absent identities are explicitly protected, and the API remains authoritative on eligibility.

Metrics are calculated from the received projection. Nonmanager counts are explicitly labeled as own memberships/assignments, not parish-wide volunteers. Leaders see own ministry counts only. Attendance statistics distinguish present records from unrecorded attendance.

`ministriesCsv(state, context, ministryId?)` derives volunteer, application and assignment records from a fresh authorized projection. Exports contain stable shared IDs, dates, roles, status, regular availability, a separate Service note column and actual attendance booleans. The `safeCsv` helper quotes cells and neutralizes spreadsheet formulas. The page provides both whole-scope and selected-ministry exports. Exporting an unauthorized ministry produces only the header, never another ministry's records.

## Validation

Run the requested installed local runner from the source directory:

```powershell
node node_modules/tsx/dist/cli.mjs --test validation/chms-ministries.test.ts
```

The suite uses isolated in-memory person/event fixtures; its persistence regression uses a new temporary directory and removes it afterward. It never operates against `.data/chms-demo.json` or operational IndexedDB. Coverage includes seed counts and joins, private-field filtering, all demo roles, tenant/capability guards, forged leader scope, creation/idempotency/audit, application approvals/declines/duplicates, exact-person availability ownership, recurrence/month-end/bounds, atomic date conflicts, private event invitations, real parish-local event timestamps, response transitions, substitution linkage, final attendance, document-reference validation, roster restrictions, computed safe exports, and an actual local service restart/replay.

Strict source/page/test typechecking was also run using the installed TypeScript binary. Full-project checks may report other concurrently implemented modules; those files are outside this module's ownership. Do not treat this module's isolated passing tests as a claim that the entire application is production-ready or browser-verified.

## Deliberate gaps and limits

- This is a fictional local demo. Production identity must come from verified Keycloak/OM integration, not the role-preview headers. Production tenancy, backups, authentication hardening and schema migrations belong to the shared service architecture.
- Document references are metadata only. There is no OM File Manager connection, upload, download or invented reference-resolution URL. References must be supplied by a human; their remote existence is not verified.
- Ministry announcements are local detail text. There is no automatic email/SMS delivery; the separate communications domain owns communications and its consent/delivery rules.
- Recurrence materializes planned roster assignments linked to the selected shared event/template; it does not create or verify calendar occurrences, apply a full iCalendar RRULE, shift event dates, or keep two series synchronized. The first assignment is anchored to the selected event's start date. Editing/moving/deleting a calendar event does not silently rewrite already committed ministry assignments.
- Conflict checking is at whole-day granularity, not overlapping shift times, qualifications, safeguarding checks, clergy blessings, skill matching or maximum-hours planning. Availability is human-readable text, not a machine-enforced availability calendar.
- There are no ministry archival/delete, bulk roster import, application withdrawal, assignment series reschedule, or attendance correction commands. Attendance is intentionally final; a real correction workflow would require new auditable records rather than overwriting it.
- Seeded private event assignments may display a protected event identity for a participant not independently invited by the calendar domain. A ministry assignment does not silently override the calendar domain's invitation privacy. A manager must configure event invitations there.
- The fixed demo leader is intentionally only `m001`; reassigning its actual leader removes `p006`'s demo leader access rather than granting them another ministry.
- This module does not add a notification queue for substitute requests; leaders review the persistent request in the ministry assignment list. It does not promise a live notification.
- All source actions are functional, but browser/mobile/dark-mode visual acceptance and final all-domain build/HTTP regressions remain the parent integration task.

### Verified December 1, 2026

The final requested ministry test run passed **27/27**, including real-service temporary-file persistence, restart and idempotent replay. The full configured project command `node node_modules/typescript/bin/tsc --noEmit --pretty false` passed with no diagnostics at 10:38 local time. The strict CLI source/page/test check passed before the service-import regression was added; with that added dependency it reports only the parent-owned `server/chms-api.ts(57,111): TS18048: 'result.record' is possibly 'undefined'`. There are no diagnostics in the ministry source, page or test file. That server narrowing issue is reported for parent repair rather than editing a shared file outside this module's ownership.
