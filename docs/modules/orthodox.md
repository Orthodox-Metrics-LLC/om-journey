# Orthodox Faith & Worship — implemented local module

> **Final integration, December 1, 2026:** This domain is registered and routed in the preserved app. Current full-project service/HTTP/workbook/browser/restart evidence is in [domain verification](../domain-verification.md) and [workflow verification](../workflow-verification.md). Earlier owner-only validation sections and parent handoff instructions are historical cutoffs, not current integration blockers. Domain-specific production limits remain valid.

This module is implemented source, not a proposed feature. `orthodoxModule` is a named `DomainModule` export from `src/chms/modules/orthodox.ts`; `OrthodoxPage` is the default page export and accepts `{ path?: string }`. Register the service in the shared module registry and mount the page at `/orthodox`. The parent-owned API supplies `useChms()` state and commits commands; this module does not create a competing store, touch the original seed, access IndexedDB, install packages or contact external services.

## Ownership and integration

The module seeds and projects exactly three collections: `worshipRequests`, `sacramentalReferences`, and `councilMembers`. It reads `people` and `households` through stable tenant-scoped IDs. `orthodox.saveSettings` updates the already-declared shared `state.settings.calendar` and `jurisdiction` fields plus administrative change metadata. Notifications are intentionally embedded inside owned request/reference rows, not written into the Communications-owned `notifications` collection. The Orthodox page has a working inbox with persisted per-actor read state. The shared notification center can aggregate these projected notices later; there is no automatic cross-module notification publication.

The fictional seed joins the common graph: household `h009` has applicants `p009` and `p129`; requests also join `p010`, `p011`, `p012`, `p017`; council members join `p005`, `p020`, `p021`. Seven fictional requests cover all supported types, including a priest-approved scheduled house blessing. Three fictional reference IDs demonstrate own-family sharing, priest-only restrictions, and an unrelated household. All IDs starting `FICTIONAL-OMR-` are invented, never live OM Records identifiers.

Profile connection uses `personId`. Canonical reference fields are `externalId` and `type`. Compatibility aliases `externalRecordId` and `recordType` carry only the same opaque identifier/type because the existing People profile related-record view reads those fields. The page links profiles via `/people/{personId}`. It never constructs an unverified OM Records URL or pretends to retrieve an external certificate.

## Record schema

Every row uses the shared envelope `id`, `tenantId`, `createdAt`, `updatedAt`. Tenant is the fictional shared parish (`1`). Clock and history timestamps use the shared injected November 4, 2026 demo clock. Dates below are administrative business dates; none are official sacramental dates.

### `worshipRequests`

| Field | Contract |
| --- | --- |
| `type` | `memorial`, `house_blessing`, `catechumen`, `marriage_preparation`, `baptism_preparation`, `clergy_appointment`, `certificate` |
| `personId`, `householdId` | Existing same-tenant applicant and household; household copied from the authoritative person, never accepted from payload |
| `requestedDate` | Valid ISO civil date, no earlier than demo business date; a preference, not a booking |
| `scheduleDate` | Empty initially; only priest approval/scheduling may write a confirmed administrative date |
| `names` | Deduplicated array, at most 50 nonempty strings of at most 120 characters; delimited text input is also accepted; mandatory for memorial |
| `notes` | Applicant administrative text, at most 2,000 characters, visible to family and queue staff |
| `status` | `submitted`, `triaged`, `information_requested`, `approved`, `scheduled`, `completed`, `rejected`, `cancelled` |
| `requestedBy` | Context actor, not payload-controlled |
| `approvedBy`, `approvedAt` | Written only by a priest approval |
| `history` | Append-only events: `at`, `actorId`, `role`, `decision`, `from`, `to`, `notes` |
| `notifications` | Embedded local notices: `id`, `at`, `recipient` (`family`/`queue`/`priest`), `message`, `channel: local_in_app`, `readBy` |

Completion closes an administrative request. It does not attest to a sacrament or create a sacramental register entry. A priest closing a future demo request must acknowledge the exact scheduled date. The family sees the prior date and an early closure notice. The service and any linked visit leave upcoming plans.

### `sacramentalReferences`

| Field | Contract |
| --- | --- |
| `personId` | Existing same-tenant parish identity |
| `recordSystem` | Exactly `OM Records` |
| `externalId` | Opaque 1–120 character identifier matching `[A-Za-z0-9][A-Za-z0-9._:-]*`; URLs and record-content text are rejected |
| `type` | `baptism`, `chrismation`, `marriage`, `burial`, `certificate` |
| `externalRecordId`, `recordType` | Identical compatibility aliases for the existing People related view |
| `authorizationReason` | Required priest-entered text, at most 1,000 characters, priest-only in projection |
| `authorizedBy`, `authorizedRole`, `authorizedAt` | Context actor, literal priest role, and shared authorization timestamp |
| `visibleToFamily` | Explicit Boolean, defaulted to false in the UI; server requires a real Boolean |
| `status` | `linked` or `revoked`; revoked rows retain history and are hidden from family |
| `history`, `notifications` | Same narrow event/local-notification contracts as above |

The only date-like fields in a reference are technical creation/update/authorization/history timestamps. No sacramental date, place, celebrant, registry volume/page, certificate content, sacramental outcome or official registry field is accepted. Additional payload fields are rejected, not silently copied. Identifiers are unique across people in the parish, including retained revoked records; a duplicate cannot be silently reassigned or relinked. Changes to real external identity/access require a verified OM Records workflow outside this demo.

### `councilMembers`

`personId`, `position` (`chair`, `vice_chair`, `secretary`, `treasurer`, `member`), `termStart`, `termEnd`, `status` (`active`/`inactive`), `notes` (up to 1,000 characters), and append-only `history`. Active terms require an active adult member with a known valid birth date, checked against the demo date. No overlapping active term is permitted for the same person or an officer position; multiple ordinary members are allowed. A term cannot be reassigned to a different person. Dates are valid ISO civil dates with end on/after start. A historical inactive term remains retained.

Council roster administration does not grant authentication capabilities, certify an election or record canonical appointment authority. Other worship-readable roles see active roster rows as public administrative affiliation, without notes/history. Metrics count active terms whose date interval includes the demo date, rather than merely counting every row with active status.

## Action contracts

All handlers independently recheck tenant and capability; authorization does not depend on navigation or the outer `applyCommand` wrapper. Every action rejects unknown payload keys. The shared command layer supplies atomic cloned-state execution, idempotent command identifiers, revision increments and audit receipts. The API must commit that state before reporting success. Forms wait for `useChms().command()` and retain input on failure.

| Action | Payload | Authorization and effect |
| --- | --- | --- |
| `orthodox.submitRequest` | `{ type, personId, requestedDate, names, notes, expectedHouseholdId?, departedPersonId? }` | The priest, administrator and secretary must supply the reviewed household ID even from My Parish. Other roles require current family membership and omit the ID. Only memorials support a departed person, subject to a separate check. |
| `orthodox.reviewRequest` | `{ id, expectedHistoryLength, decision, notes, question?, scheduleDate?, earlyCloseDate? }` | Office roles may triage or ask for information. Only the priest may approve, reject, schedule or complete. A separate question goes to the family. A future closure requires the exact confirmed date. |
| `orthodox.replyRequest` | `{ id, questionId, message }` | An authorized household answers the currently open question. The reply returns to staff review. |
| `orthodox.connectMemorial` | `{ id, departedPersonId, expectedDate, expectedHistoryLength, reviewKey }` | The office reviews the household, latest request and selected person. The server rechecks the reviewed placement and actor before committing. The link changes no external records. |
| `orthodox.linkReference` | `{ personId, recordSystem, externalId, type, authorizationReason, visibleToFamily, requestId?, householdId? }` | Only the priest can grant a reference. Request-specific grants stay private. Use Remembrance to check burial details for a departed profile. |
| `orthodox.saveSettings` | `{ calendar, jurisdiction, expected? }` | The priest or administrator can choose `new` or `old` and set a label of up to 200 characters. The editor supplies both prior values in `expected` to detect concurrent changes. This leaves event dates and canonical affiliation unchanged. |
| `orthodox.saveCouncilMember` | `{ id?, personId, position, termStart, termEnd, status, notes }` | Priest/administrator/secretary with `people.manage`. Creates or updates validated term and retained history; never changes person/authentication role. |
| `orthodox.cancelRequest` | `{ id, expectedHistoryLength, notes }` | The priest or current household may withdraw an open request. A reason is required. The history stays intact. |
| `orthodox.revokeReference` | `{ id, reason }` | Explicit priest role only. Linked references only; disables family visibility, retains external identifier/history, does not mutate external OM Records. |
| `orthodox.readNotification` | `{ collection, id, notificationId }` | Collection only `worshipRequests`/`sacramentalReferences`. Rechecks record and notice projection. Adds context actor to persistent read state; another actor’s read state is not exposed. |

### Request transitions

- `submitted` / `triaged` / `information_requested` → administrative `triage` or `request_information`; approval remains undecided.
- Undecided request → priest `approve` → `approved`; optional valid `scheduleDate` atomically makes it `scheduled`.
- Undecided request → priest `reject` → `rejected`.
- `approved` plus persisted priest approval → priest `schedule` with required date → `scheduled`.
- `scheduled` plus persisted priest approval → priest `complete` → `completed`.
- Any nonterminal state → priest or household withdrawal → `cancelled`.
- `completed`, `rejected`, `cancelled` are terminal. Duplicate/reversed transitions fail with conflict.

Only approval/schedule may accept a nonempty confirmed date. Review checks the request household still matches its referenced person, preventing quiet reassignment after a profile household move. Changed-household reconciliation is not implemented; staff must resolve that condition outside this module before continuing.

## Projection and privacy

The projector returns only owned keys and copies explicitly permitted top-level fields, history fields and notification fields. Cross-tenant rows are excluded. A role with no `worship.read` gets three empty arrays, not a shared API failure.

- **Priest:** parish request queue and all retained reference metadata/authorizations, including revoked rows; restricted review notes. Notification visibility still respects family/queue/priest audiences.
- **Administrator/secretary:** parish request queue, applicant notes, administrative triage history notes and roster administration. Clergy review text is removed. No parish-wide sacramental references, even for administrator wildcard.
- **All other worship-readable roles:** own/household requests only, explicitly family-visible linked references only, active public council roster without internal notes/history.
- **Every non-priest, including staff:** references require same authoritative own-family person, `visibleToFamily === true`, linked status and existing priest authorization metadata. Authorization reason/actor and reference history remain restricted. Authorization role/time may accompany the family identifier.
- **Family identity:** actor’s current person record must match context household before household expansion; forged household IDs cannot unlock another family. The actor’s own valid person remains their own scope.
- **Notifications:** family notices only for family; queue notices only for queue staff; priest notices only for priest. `readBy` is never projected; only the requesting actor’s `read` Boolean is returned.

`projectState` in parent-owned `core.ts` also returns an audit stream. Its current administrator-wide audit filter may reveal the existence/action/local ID of priest-only reference operations to administrators, although this module emits only generic audit summaries and never includes authorization text/external IDs in those summaries. Parent-level audit filtering must be reviewed for strict record-existence confidentiality; this module cannot alter the shared audit policy.

## Calendar, page and exports

The page provides working request submission, queue search/type/status filters, request detail/history, priest processing, household/priest withdrawal, reference authorization/revocation, shared settings, council creation/editing/history and local read-notice actions. Profile links use already-projected identity data. Direct unsupported roles get an access notice; each action also enforces its server rule. There are no placeholder live send/payment/fetch buttons.

Church dates uses five hand-authored samples. Two feasts, one fast period and two name days illustrate each convention. A preview lists public events overlapping those dates in parish time. It neither establishes a liturgical association nor infers anyone’s name day. The sample does not calculate movable feasts or fasting rules.

CSV exports are computed from current permitted records and filters. Request export contains IDs/type/applicant/requested/confirmed date/status/names, deliberately excluding applicant/review notes and notifications. Council export contains permitted term identity/position/dates/status, excluding internal notes/history. Sample calendar export includes convention and non-authority notice. Shared `safeCsv` escapes quotes and spreadsheet formula prefixes. No sacramental registry export exists.

## Verification and actual gaps

Run locally:

```powershell
node node_modules/tsx/dist/cli.mjs --test validation/chms-orthodox.test.ts
node node_modules/typescript/bin/tsc --noEmit
```

Tests use only independent in-memory people/household fixtures plus the module’s fictional seed. They validate collection ownership, all seven request types, persistent IDs/history/notices, command replay, own-family scope and spoof prevention, tenant/reference validation, explicit priest checks against every other role, triage without clergy authority, memorial approval/schedule/completion, terminal/invalid transitions, strict projections, reference authorization/revocation, settings, council conflicts/history, per-actor notification reads and formula-safe permitted CSV exports. They do not invoke the real persistence file or original IndexedDB.

Remaining truthful limits:

1. This is a local fictional demonstration. Role preview headers are not production authentication. Real clergy identity, OMBrain delegation restrictions and role provenance must be verified upstream; no automated assistant independently approves anything here.
2. OM Records authorization is a local priest-entered demonstration attestation, not a verified external ACL check, lookup, synchronization or registry integration. No live OM endpoint was researched or invented.
3. `information_requested` has no dedicated household reply/update command; a household can cancel and submit a replacement request or coordinate outside the app. No silent automatic approval follows triage.
4. Notifications are persisted local notices in this module, not external email/SMS/push and not automatically aggregated into the shared Communications inbox.
5. Council is term/roster administration, not election voting, minutes, attachments, meeting scheduling or canonical appointment approval.
6. Calendar/fast/name-day samples are incomplete, explicitly unverified administrative fixtures; no authoritative liturgical engine or fasting advice is provided.
7. The shared parent-owned API/module registry, page routing, shell CSS and audit filtering are outside this module’s ownership. Browser-level integration verification belongs to the parent task; this module’s isolated tests do not claim end-to-end file persistence or browser visual validation.
8. No additional local dependency is required for this module. Existing React, TypeScript and tsx are sufficient.

### Recorded local verification — December 1, 2026

The final Orthodox runner completed **25 tests, 25 passed, zero failed** using the requested `node node_modules/tsx/dist/cli.mjs --test validation/chms-orthodox.test.ts` command. A strict scoped TypeScript check of the service, page and tests (ES2022, bundler module resolution, React JSX, existing dependency types) completed successfully with no diagnostics. The shared project `tsc --noEmit` run at 10:32 local time reported only unrelated in-progress integration errors: `events.ts` lines 45–47 accessed recurrence properties on `object`, and `PortalPage.tsx` line 121 passed a statement object to a string/Blob download function. Neither Orthodox source file produced a project typecheck diagnostic. Those other files were not edited by this module task, and this record does not assert their eventual parent-task status.
