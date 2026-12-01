# OM Journey ChMS architecture and data model

OM Journey keeps the existing React/Vite operations application and adds a connected ChMS service rather than replacing it. People and Households are the common identity domain. Authentication principals, parish people and parish membership are separate concepts; registering a person never creates a login account.

## Local runtime and persistence

The app remains a plain-local Windows project. Vite serves the existing UI and the new `/api/chms` Node middleware on the same origin. The requested preview is `http://192.168.1.77:5188`. No managed project, cloud synchronization, public deployment or production OM connection is configured.

Original operations remain in the validated `om-journey-demo-v1` IndexedDB repository, including files, exact-money transactions, role memberships, correction history and command receipts. The new service maintains all ChMS collections in one atomic local JSON state at `.data/chms-demo.json`. A serialized queue prevents lost concurrent writes. Each commit writes and syncs a temporary file, then renames it into place with bounded Windows EPERM/EACCES/EBUSY retries that never unlink the committed state; the previous state is kept at `.data/chms-demo.json.backup`. Invalid stored data fails closed and is not automatically reset. Test services supply an isolated `storagePath`, and the browser verification server uses `OM_CHMS_STORAGE_PATH` so tests cannot modify the user's local parish demo.

This is a demonstration persistence strategy, not a relational database or a multi-process production storage architecture. Production needs migrations, database constraints, durable backups and an authorized move from browser-only operational persistence to shared server storage. No such infrastructure migration is performed here.

## Shared record envelope

`src/chms/core.ts` defines schema version 1, tenant `1`, a monotonic revision, named collections, settings, command receipts and audit entries. Every entity has a stable `id`, `tenantId`, `createdAt` and `updatedAt`. Domain services validate their own concrete fields and relation references. Custom profile fields remain extensible rather than pretending an undeployed SQL schema exists.

The demonstration clock is November 4, 2026. Audit entries have an ordered revision identifier and the fixed demonstration timestamp; this is not a production clock or a claim that the events happened in real time.

The seeded identity graph contains people `p001`–`p300` and households `h001`–`h120`. The first 120 people anchor their corresponding household, the next 120 are spouses, and the last 60 are children of the first 60 households. New records receive stable service-generated IDs; IDs are not user-editable. Names and sample contact details are fictional.

## Domain ownership and relationships

People owns `people`, `households`, `relationships`, `memberships`, `corrections` and `transfers`. A household lists members and its anchor person. Family/guardian/extended-family and godparent/sponsor connections refer to person IDs. Status/history, privacy and communication consent remain on the authoritative Journey profile. Duplicate reconciliation is an explicit reviewed workflow, not silent overwriting during import.

Stewardship and financial administration own `contributions`, `givingBatches`, `campaigns`, `pledges`, `funds`, `recurringGifts`, `financialEntries`, `budgets` and `financialRequests`. Gifts refer to person/household IDs or remain anonymous, and may reference a campaign, event or memorial context. A posting has a unique source-contribution reference. Money uses integer cents; accounting reports are management reports and do not claim complete fund accounting or a general ledger.

Ministries owns `ministries`, `volunteers`, `assignments` and `ministryApplications`. Seeded ministry IDs are `m001`–`m012`; volunteers join people and ministries. Assignments join a volunteer/person, ministry and event, with response and attendance state. Availability and recurrence are schedule data, not a separate set of unconnected people.

Events owns `events`, `registrations`, `reservations` and `attendance`. Seeded IDs are `e001`–`e025`. Registrations join people/households to events. Reservations join an event to existing facility/equipment IDs and a time interval. Capacity and waiting lists use persisted registration state. Check-in is linked to a registration, not just a dashboard counter.

Communications owns `messages`, `templates`, `deliveries` and `notifications`. Audiences derive from the common profiles, consent and ministry memberships. Delivery records refer to their source message and intended person. All delivery is explicitly simulated until an approved OM communication provider is configured.

Orthodox administration owns `worshipRequests`, `sacramentalReferences` and `councilMembers`. Requests refer to people and requested scheduling/processing details. `OM Records` references retain an external identifier, type and authorization metadata; Journey is not an official sacramental register. Administrative calendar fixtures are not a jurisdiction-approved authoritative liturgical calculation engine.

Forms owns `forms`, `submissions` and `workflowRuns`. A form declares its schema and audience; submissions keep requester, data, assignment, review state and completion history. Finance/clergy forms do not replace the sensitive approval controls in the corresponding domain service. The parishioner workspace adds no independent sample dataset: it composes permitted records and actions from these domains.

## Existing operations integration

`operations-bridge.ts` exposes a permission-controlled catalog synchronization action. It accepts stable facility, asset and vendor identifiers from the existing authorized operations repository, validates tenant and reference scope, and stores only bookable names/status/relationships. It excludes financial values, confidential notes, contact details and document bytes. Event reservation services convert original tenant_id/facility_id fields and use the current synchronized catalog. The immutable original seed is an initial fallback only when no catalog has ever been synchronized; an empty or changed catalog does not silently revive stale resources. The handler checks its own operations.manage capability and foreign parish scope, independently of the API wrapper.

`management-report.ts` builds a read-only monthly view from authorized existing operational transactions and ChMS postings. It does not copy gifts into the original ledger or change the original October/November baselines. Actual posted/date/direction/signed amountCents fields, including negative reversals, determine the joined view. Foreign parish contexts are rejected and BigInt-backed sums retain exact cents. Source-prefixed IDs identify every row; an explicit legacy-posting reference, if configured later, suppresses a duplicate projection. The FinancialBridge panel connects Income & Expenses and Reports to this view. This is a deliberate read integration, not an assertion that two storage systems have become a production general ledger.

## Permissions and service actions

The local API uses `X-OM-Demo-Role` and `X-OM-Tenant` as an explicitly fictional identity adapter. The server maps each of nine demo roles to a canonical actor/person/household. These headers are not authentication credentials: anyone authorized to use the demo may change the role preview. Production must replace this adapter with verified Keycloak/OM identity and entitlement checks. Do not connect this LAN demonstration to real parish data.

API commands are registered per domain. The service rechecks tenant, capability and domain-specific ownership/state rules, commits a clone atomically and returns only the authorized state projection. Unknown/prototype actions are not executable. Command IDs prevent repeated effects and reject conflicting reuse. Receipts are not returned in user projections. Audit projections avoid disclosing another domain's private history merely because a secretary can manage people.

The action catalog at `GET /api/chms/actions` describes capability-eligible actions for the selected fictional role; handlers still apply finer ownership, state, independent-review and priest-only checks to each payload. It is the future OMBrain service boundary. OMBrain must use the same service checks and cannot independently approve financial or ecclesiastical decisions. Clergy decisions and authorized sacramental linking remain priest-controlled, including when a general administrator has broad administrative capabilities. Shared audit hides protected sacramental-reference operation/ID existence from every non-priest role, not just the underlying reference row.

Ordinary parishioners receive only permitted own/family records, opted-in directory summaries, public or authorized events/announcements, own contributions, applications, assignments and requests. Administrative/operational navigation is not granted by default; API and data projections enforce new-domain boundaries independently of hidden controls.

## Product integration boundaries

OrthodoxPlatform remains the discovery/enrollment/sign-in entry. OMAI owns entitlements and subscriptions. Keycloak owns application authentication, and FreeIPA owns system authentication. Workshop owns parish website publication; Cemetery owns burial records; Pastoral Care owns restricted pastoral services. MyOM, Chat, File Manager, Parish Meetings and Parish Calendar are adapter targets whose live contracts still require verification and authorization. Journey does not invent replacement production services or move their infrastructure.

Payments, email, SMS, external-record links and publishing are fictional adapters. No money is charged, no real message is sent, and no sacramental record is submitted or changed by this implementation. Production readiness depends on the separately documented integration and operational gaps.

## Source map

The original `src/App.tsx`, `src/data`, `src/domain`, `src/auth` and `src/components` remain the preserved operations application. `src/chms/core.ts`, `api.tsx`, `ui.tsx`, `registry.ts`, `ChmsApp.tsx` and `chms.css` provide the new shared service/UI layer. Domain services/pages live in `src/chms/modules`. `server/chms-api.ts` provides the local API and isolated test-server factory. Module documents under `docs/modules` describe concrete fields, actions, transitions and demonstrated limitations. Validation results and workflow evidence are recorded separately rather than asserted by this architecture document.

## Workbook and donor-summary boundaries

People uses real bounded CSV and .xlsx document-workbook IO, worksheet choice, explicit optional mapping, server duplicate review and reviewed commit; ExcelJS 4.4.0 is lazy-loaded. Legacy .xls requires conversion. The same file can be uploaded again after a prior commit. Exports use only projected filtered fields, not a private JSON backup. People merge handles Events participantIds and person-kind Communications audienceId, but does not substitute freeform customFields or combine separate business transactions.

Treasury donor selection adds strictly minimal living adult contact summaries for first-time donations and all-household name/ID summaries. Own-family records remain separately permitted; unrelated minor profiles, private household membership/address/history and raw registration fields do not become treasury data. See the People contract and final regression evidence.
