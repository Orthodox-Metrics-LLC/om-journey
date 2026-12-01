# Events & parish calendar

> **Final integration, December 1, 2026:** This domain is registered and routed in the preserved app. Current full-project service/HTTP/workbook/browser/restart evidence is in [domain verification](../domain-verification.md) and [workflow verification](../workflow-verification.md). Earlier owner-only validation sections and parent handoff instructions are historical cutoffs, not current integration blockers. Domain-specific production limits remain valid.

Implemented in `src/chms/modules/events.ts` and `EventsPage.tsx`. The service exports `eventsModule: DomainModule`; the default page accepts optional `{ path?: string }`, uses `useChms()`, and composes the existing shared UI primitives. Only `events`, `registrations`, `reservations`, and `attendance` are owned, seeded, mutated and projected here.

This is a **plain-local demonstration**, using the shared November 4, 2026 clock. Persistence, atomic commits, receipt idempotency and audit history are provided by the parent's shared `applyCommand`/local API. No IndexedDB code is imported or executed by this module, and no original operational fixture, repository, package, auth file or shared service file was edited. No additional dependencies are needed.

## Seed and cross-product references

There are exactly **25 initial events, e001–e025**, spanning September–December 2026 and one December 31 gathering that ends January 1, 2027. Historical, in-progress and future events coexist. Subsequent create/recurrence commands legitimately increase that initial count. All page totals and exported counts come from current authorized state, never from the number 25.

`e001` is **Divine Liturgy**, November 8, 2026, 14:00–16:00 UTC, Church `101`, equipment `201` (altar candle stands), `203` (portable sound system), and `211` (communion linen sets). `e002` is **Parish festival**, November 14, 16:00–22:00 UTC, Parish Hall `102`, equipment `202` (folding chairs), `203` (portable sound system), and `210` (kitchen refrigerator), vendor `306` (Sanctuary Audio), capacity 120, and a simulated $15.00 per-attendee fee.

The original catalog is actually `data/seed.json`, not `src/data/seed.json`. IDs and active statuses are read from that file, never guessed. `eventsOperationsCatalog` exports a frozen, read-only label/reference projection containing only facility, asset and vendor IDs, tenant IDs, names, status, and asset facility IDs. New reservations and event creation reject unknown, foreign-tenant or inactive catalog records, including inactive vendor `308`.

The portable sound system may be booked at a different facility than its storage location. Asset reservations lock the **entire inventory record**, not a selected number of its physical units. There are no conflicting cross-event bookings in the initial seed; regression coverage checks every seeded pair.

Private examples are council events `e009`/`e020` (council/priest role scope), festival briefing `e012` (household `h009` plus active festival ministry `m009`), and catechumen class `e015` (named person `p009`). Initial public-event registrations use the shared person/household graph (`p001`–`p004`, with `p121`/`p241` for one family), not separate local identities. Historical registrations have linked attendance rows.

## Record schema

All rows include the shared `id`, `tenantId`, `createdAt`, and `updatedAt` envelope. Rows are created with `makeRow`/`addRow`; mutations update the shared demo timestamp. Fields below are JSON service fields, **not claims of new database columns**.

| Collection | Explicit fields and meanings |
| --- | --- |
| `events` | `title`, `description`; normalized UTC `start`, `end`; original-catalog `facilityId`, `assetIds`, optional `vendorId`; integer `capacity` (1–10,000); `visibility` public/private; `type` liturgical/community; `recurrence: {frequency: none/weekly/monthly, interval: 1–12, until: YYYY-MM-DD or empty}`; `seriesId`; exact integer `feeCents`; `status` draft/published; named `invitedPersonIds`, `invitedHouseholdIds`, `allowedRoles`, `ministryIds`; private `deliveryHistory`, `websiteAdapter`, `createdBy`. |
| `registrations` | `eventId`, primary `personId`, optional `householdId`, saved `participantIds`, integer `count`, FIFO integer `queueOrder`; `status` confirmed/waitlisted/checked_in/cancelled; exact snapshot `feeCents`; `paymentStatus` no_fee/due/deferred/paid_simulated/refunded_simulated/void; optional `paymentReference`, `paymentAt`, `refundReference`, `promotedAt`, `cancelledAt`, `cancellationReason`; internal `audienceRole` used to recheck role-based invitation eligibility during promotion. |
| `reservations` | `eventId`, `facilityId` and/or `assetId`; UTC `start`, `end`; `status: active`; `source: original_operations_catalog`. Primary facility and each equipment record get separate bookings. |
| `attendance` | `eventId`, `registrationId`, primary `personId`, optional `householdId`, actual party `count`; `status: present`; `checkedInAt`, private staff `checkedInBy`. Attendance is linked to a registration, not a free-standing invented total. |

Event projection adds computed `occupied`, `waitlisted` and `checkedIn` counters. Staff also receive computed `finances: {occupied, waitlisted, checkedIn, feeDueCents, paidCents, refundedCents}`. These are not authoritative stored counters. Confirmed **and checked-in** parties occupy capacity; waitlisted and cancelled parties do not.

## Action contracts

Every command checks tenant and capability again in its `run` implementation, even if invoked without the central registry wrapper. References use the core tenant-aware `reference`/`findRow` functions. Dates use `businessDate` plus strict timestamp validation; exact fees use `moneyCents`, `decimal` and `usd`.

| Command | Payload and capability | Validation/result |
| --- | --- | --- |
| `events.create` | `{title,start,end,facilityId,assetIds,vendorId,capacity,visibility,type,recurrence,fee}`; optional `description`; `events.manage` | Required title ≤160 chars, real calendar dates, explicit UTC offset, end after start, duration ≤31 days, whole capacity, exact nonnegative USD fee, allowed types/visibility/recurrence, real active operations references, no duplicate equipment IDs. Creates a **draft** and conflict-checked facility/equipment reservations atomically. |
| `events.register` | `{eventId,personId,householdId,count}`; `portal.self` | Published, not-ended event; active/visitor/catechumen attendee, active matching household, whole-party size within eligible family size, invitation scope for **every selected participant**, no existing overlapping attendee registration. Non-event-managers are restricted to canonical own-family identities. Individual registration requires count 1. Returns confirmed or waitlisted registration with fee snapshot. |
| `events.checkIn` | `{registrationId}`; `events.manage` | Published event, confirmed registration, valid eligible attendee references; available from two hours before start through one day after end. Creates one attendance row, marks registration checked_in. Repeated check-in does not create another attendance row or increase occupancy. |
| `events.cancelRegistration` | `{id}`; `portal.self` | Event manager or verified own-family registration; cannot cancel checked-in or ended-event registrations. Repeated cancellation is harmless. Frees occupied seats, records any simulated refund, then promotes eligible waiting parties. Parishioner command responses do not expose other parties' registration IDs. |
| `events.reserve` | `{eventId,facilityId,assetId,start,end}`; `events.manage` | Open draft/published occurrence; at least one real active resource; booking contained within event; no cross-event temporal overlap. A combined facility/equipment request reserves both. An exact repeated booking returns the existing row. |
| `events.publish` | `{id}`; `events.manage` | Open draft/published event; rechecks resource bookings, opens local registration, builds a whitelisted simulated public website adapter payload. Private events are marked private_not_exported and have no public adapter payload. |
| `events.payRegistration` | `{registrationId,amount?}`; `portal.self` | Event manager or verified own-family record; confirmed/checked-in, published event, positive linked fee due. If supplied, amount must exactly equal the whole registration fee. Stable `SIM-<registrationId>` reference; repeated payment is harmless. No real charge, contribution or ledger posting. |
| `events.invite` | `{eventId,personIds?,householdIds?,channel?}`; `events.manage` | Open event, at least one valid same-tenant person/family. Adds named invitation scope and persists adapter delivery simulations. Channels: in_app/email/sms. Unknown IDs fail atomically. |
| `events.setScope` | `{eventId,allowedRoles?,ministryIds?}`; `events.manage` | Open private event; only declared parish roles and same-tenant active ministries. Replaces role/ministry scope arrays; named person/family invitations remain. Empty arrays remove those audience grants. |
| `events.remind` | `{eventId,channel?}`; `events.manage` | Published, not-ended event. Recipients are saved participants from confirmed/checked-in registrations, not waitlisted or cancelled parties. Persists consent-aware adapter simulations, never sends. |
| `events.scheduleNext` | `{id}`; `events.manage` | Published weekly/monthly source; computes one next occurrence, checks end date, prevents duplicate series/start, checks original catalog and conflicts. Saves independent draft ID/bookings with the same seriesId; does not copy registrations/attendance. Monthly rollover to a nonexistent day is rejected for manual review. |

### Family registration and waitlist policy

A family registration saves the primary attendee first, then eligible family members ordered by stable person ID. The UI explicitly explains this selection policy and shows the saved attendee names/IDs. This is an implemented deterministic partial-family selector, **not an assertion that a multi-select attendee picker exists**. Eligible statuses are active, visitor and catechumen. The count cannot include people outside the selected household, or deceased, transferred or inactive members.

The queue is strict FIFO by `queueOrder`. Waiting families are never split, and a later smaller party cannot bypass an earlier eligible family that cannot fit. New registrations also join the queue if anyone is already waiting, even if a small party would fit. Cancellation triggers promotion; cancelling a blocking waitlisted party can unblock later parties. At promotion, missing/ineligible attendees, inactive/mismatched households or revoked private invitations cause that waiting registration to be cancelled/voided with a stored reason before continuing. Promoted fee-bearing registrations become due; no payment is collected for waitlisted parties. A cancellation of a paid registration is a **simulated full refund only**.

## Projection and authorization

`project()` returns **only the four owned collections**, and explicitly allowlists fields even for staff. It does not spread arbitrary persisted row fields, private unknown custom fields or unrelated domain collections. Tenant filtering applies both to records and aggregate counters.

Event managers (administrator, priest, secretary, operations under the current core grants) may administer all parish events and rosters. Other roles receive only published public events or published private events whose named invitation, household, role or active-ministry scope matches their identity. A ministry scope requires both an active volunteer and an active ministry, and does not grant event-management powers.

Non-event-managers receive only their own/verified-family registrations and related attendance, even if they know another record ID. They receive no reservation roster, vendor ID, other people's invitation arrays, recipient history, website-adapter internals, creator identity, staff check-in actor or event-wide financial totals. Public capacity and attendance counters are safe aggregate projections for authorized events. Role switching updates the provider projection; the detail page reports an unavailable record rather than relying on hidden navigation as access control.

## UI and computed exports

The page includes search and past/upcoming filters, a chronological list and a month-based **calendar agenda**, event details, real seat/waitlist/attendance metrics, family registration, authorized CSV roster export, staff check-in/cancellation, fee simulation, facility/equipment booking, private-audience editing, invite/reminder simulations and linked ministry assignments. Every action button invokes a persistent shared API command; view controls are genuine local UI controls. Cancellation asks for confirmation. Forms preserve entered values and show actual command errors/outcomes.

Dates display in the configured parish timezone; `datetime-local` inputs are explicitly labelled as the browser's timezone and converted to offset-bearing UTC instants before submission. This distinction is deliberate.

Export functions are `eventsCsv(projectedEvents)`, `eventsIcs(projectedEvents)`, and `publicWebsiteExport(projectedEvents)`. CSV uses the core formula-safe escaping. ICS uses actual saved published occurrences, UTC times, PRIVATE/PUBLIC classification, escaped content, CRLF and Unicode-safe 75-octet folding. It deliberately emits **no RRULE**: unsaved recurrences are not silently advertised as reserved events. Website JSON contains only published public event fields and a simulation label, never invitees, vendor details, payments or household data.

Connected assignments are read from the authorized `assignments` projection by `eventId`. Duties use Ministries' `roleLabel`; the page displays the assignment date and a mismatch warning if it differs from the event date. Assignment mutations remain exclusively in the Ministries module.

## Verification

Run from the source directory:

```powershell
node node_modules/tsx/dist/cli.mjs --test validation/chms-events.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false
```

The regression suite uses isolated in-memory identities and event fixtures; it does not import the production People seed or touch `.data/chms-demo.json`, IndexedDB, original operations state, or fixture files. It covers seed counts/references/conflict pairs, role and tenant denial, date and money validation, capacity/FIFO promotion, duplicate participants, own-family protection, simulation/idempotency/refunds, check-in windows, private invitation and ministry/role scopes, field projection, consent, independent recurring occurrences, and computed CSV/ICS/website output. Final test/typecheck results are reported in the task handoff.

## Truthful limitations and parent integration notes

- Delivery history is an **event-owned simulated adapter log**, not the Communications module's message/delivery collections. No email, SMS, push, public website, payment processor or OM service is contacted. The parent can wire the exported read-only catalog and whitelisted website adapter to an authorized future integration.
- Operations references are validated against the immutable original catalog, not a live mirror of operational IndexedDB edits. New/renamed/retired runtime assets need a future explicitly authorized catalog adapter. This module deliberately does not alter original operational state.
- Reservations are whole-resource, single-occurrence bookings. There is no equipment-quantity allocation, maintenance-task conflict detection, event edit/delete/cancellation, reservation-release UI or automatic recurrence expansion in this module. Drafts also hold their booked resources.
- Weekly/monthly next-occurrence generation preserves UTC clock time, not a timezone-aware wall-clock series across daylight-saving changes. The UI explicitly requires review before publishing the next draft. Monthly missing-day recurrence is rejected, not silently clamped.
- Check-in uses the injected November 4 clock. The seeded Wednesday gathering `e010` is check-in eligible; future `e001`/`e002` intentionally are not check-in eligible yet. A claimed completed future attendance workflow would be false.
- Fee payments/refunds are simulation statuses linked to registration fees. They do not post to Giving, Financial Administration or the original ledger, and are not accounting receipts or processor reconciliation.
- Family selection is primary-first deterministic ordering, not explicit attendee checkboxes. Invitations can be added and role/ministry arrays replaced; there is no named-invite removal UI. Existing private registrations can become hidden when their audience scope is revoked; managers remain able to administer them.
- The concurrently implemented Ministries seed currently computes generic assignment dates for `e002`–`e025` independently of the event dates. The page flags these mismatches rather than fabricating alignment. Parent/Ministries ownership must align those seed dates; notably festival `e002` is November 14 and should connect festival committee `m009`. This module has not edited Ministries or its fixtures.
- Parent owns module registration in the shared server/shell and any state migration for an already-existing ChMS runtime file. This module must be included in the shared registry; do not reset the user's original operational IndexedDB to install it. No browser visual/interactive smoke test is claimed by this module-only handoff.

### Final observed validation

On December 1, 2026, the exact requested Node/tsx command completed with **24 tests passed, 0 failed** (about 568 ms test-runner duration). `node node_modules/typescript/bin/tsc --noEmit --pretty false` also completed successfully with **no diagnostics** against the then-current integrated project. Earlier recurrence typing errors in this module and one independent-series test fixture were fixed before this final run. No local dependency installation was necessary.
