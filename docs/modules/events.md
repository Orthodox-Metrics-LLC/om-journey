# Events & parish calendar

The calendar uses the fictional parish and the shared November 4, 2026 clock. See [domain verification](../domain-verification.md) and [workflow verification](../workflow-verification.md) for earlier integration checks.

The event service in `src/chms/modules/events.ts` owns events, registrations, reservations and attendance. `EventsPage.tsx` routes to the calendar, planning, registration and attendance components. The local API handles storage, atomic writes, receipt replay and audit history.

Email, text messages, website publication, charges and refunds are simulated. Saving attendance, reservations and registrations changes the local demo state.

## Seed and cross-product references

There are exactly **25 initial events, e001–e025**, spanning September–December 2026 and one December 31 gathering that ends January 1, 2027. Historical, in-progress and future events coexist. Subsequent create/recurrence commands legitimately increase that initial count. All page totals and exported counts come from current authorized state, never from the number 25.

`e001` is **Divine Liturgy**, November 8, 2026, 14:00–16:00 UTC, Church `101`, equipment `201` (altar candle stands), `203` (portable sound system), and `211` (communion linen sets). `e002` is **Parish festival**, November 14, 16:00–22:00 UTC, Parish Hall `102`, equipment `202` (folding chairs), `203` (portable sound system), and `210` (kitchen refrigerator), vendor `306` (Sanctuary Audio), capacity 120, and a simulated $15.00 per-attendee fee.

The calendar reads the synchronized operations catalog, falling back to the frozen records from `data/seed.json` before synchronization. Both booking and calendar export use parish-scoped facility names. New bookings reject unknown, foreign or inactive records, including vendor `308`.

The portable sound system may be booked at a different facility than its storage location. Asset reservations lock the **entire inventory record**, not a selected number of its physical units. There are no conflicting cross-event bookings in the initial seed; regression coverage checks every seeded pair.

Private examples are council events `e009`/`e020` (council/priest role scope), festival briefing `e012` (household `h009` plus active festival ministry `m009`), and catechumen class `e015` (named person `p009`). Initial public-event registrations use the shared person/household graph (`p001`–`p004`, with `p121`/`p241` for one family), not separate local identities. Historical registrations have linked attendance rows.

## Record schema

All rows include the shared `id`, `tenantId`, `createdAt`, and `updatedAt` envelope. Rows are created with `makeRow`/`addRow`; mutations update the shared demo timestamp. Fields below are JSON service fields, **not claims of new database columns**.

| Collection | Explicit fields and meanings |
| --- | --- |
| `events` | `title`, `description`; normalized UTC `start`, `end`; original-catalog `facilityId`, `assetIds`, optional `vendorId`; integer `capacity` (1–10,000); `visibility` public/private; `type` liturgical/community; `recurrence: {frequency: none/weekly/monthly, interval: 1–12, until: YYYY-MM-DD or empty}`; `seriesId`; exact integer `feeCents`; `status` draft/published; named `invitedPersonIds`, `invitedHouseholdIds`, `allowedRoles`, `ministryIds`; private `deliveryHistory`, `websiteAdapter`, `createdBy`. |
| `registrations` | `eventId`, primary `personId`, optional `householdId`, saved `participantIds`, integer `count`, FIFO integer `queueOrder`; `status` confirmed/waitlisted/checked_in/cancelled; exact snapshot `feeCents`; `paymentStatus` no_fee/due/deferred/paid_simulated/refunded_simulated/void; optional `paymentReference`, `paymentAt`, `refundReference`, `promotedAt`, `cancelledAt`, `cancellationReason`; internal `audienceRole` used to recheck role-based invitation eligibility during promotion. |
| `reservations` | `eventId`, `facilityId` and/or `assetId`; UTC `start`, `end`; `status: active`; `source: original_operations_catalog`. Primary facility and each equipment record get separate bookings. |
| `attendance` | `eventId`, `registrationId`, primary `personId`, optional `householdId`, party `count`, `status` (present or reversed), `checkedInAt`, private staff `checkedInBy` and optional internal `reversedAt`. Only present arrivals count towards attendance. |

Event projection adds computed `occupied`, `waitlisted` and `checkedIn` counters. Staff also receive computed `finances: {occupied, waitlisted, checkedIn, feeDueCents, paidCents, refundedCents}`. These are not authoritative stored counters. Confirmed **and checked-in** parties occupy capacity; waitlisted and cancelled parties do not.

## Action contracts

Every command checks tenant and capability again in its `run` implementation, even if invoked without the central registry wrapper. References use the core tenant-aware `reference`/`findRow` functions. Dates use `businessDate` plus strict timestamp validation; exact fees use `moneyCents`, `decimal` and `usd`.

| Command | Payload and capability | Validation/result |
| --- | --- | --- |
| `events.create` | `{title,start,end,facilityId,assetIds,vendorId,capacity,visibility,type,recurrence,fee}`; optional `description`; `events.manage` | Required title ≤160 chars, real calendar dates, explicit UTC offset, end after start, duration ≤31 days, whole capacity, exact nonnegative USD fee, allowed types/visibility/recurrence, real active operations references, no duplicate equipment IDs. Creates a **draft** and conflict-checked facility/equipment reservations atomically. |
| `events.register` | `{eventId, personId, householdId, count, participantIds?}` with `portal.self` | Published event accepting registrations. Checks the household, eligible attendees, invitation scope for every person and duplicate seats. Staff can register eligible parties. Other users can register only their verified family. Each registration stores its fee and confirmation or waitlist status. |
| `events.checkIn` | `{registrationId}`; `events.manage` | Published event, confirmed registration, valid eligible attendee references; available from two hours before start through one day after end. Creates one attendance row, marks registration checked_in. Repeated check-in does not create another attendance row or increase occupancy. |
| `events.undoCheckIn` | `{attendanceId}` with `events.manage` | Only the staff member who recorded the current arrival can reverse it during the open window. The registration returns to confirmed. The arrival and audit trail remain available. A later check-in gets a new attendance ID, so an old undo request cannot reverse a new arrival. |
| `events.cancelRegistration` | `{id}`; `portal.self` | Event manager or verified own-family registration; cannot cancel checked-in or ended-event registrations. Repeated cancellation is harmless. Frees occupied seats, records any simulated refund, then promotes eligible waiting parties. Parishioner command responses do not expose other parties' registration IDs. |
| `events.reserve` | `{eventId,facilityId,assetId,start,end}`; `events.manage` | Open draft/published occurrence; at least one real active resource; booking contained within event; no cross-event temporal overlap. A combined facility/equipment request reserves both. An exact repeated booking returns the existing row. |
| `events.publish` | `{id}`; `events.manage` | Open draft/published event; rechecks resource bookings, opens local registration, builds a whitelisted simulated public website adapter payload. Private events are marked private_not_exported and have no public adapter payload. |
| `events.payRegistration` | `{registrationId,amount?}`; `portal.self` | Event manager or verified own-family record; confirmed/checked-in, published event, positive linked fee due. If supplied, amount must exactly equal the whole registration fee. Stable `SIM-<registrationId>` reference; repeated payment is harmless. No real charge, contribution or ledger posting. |
| `events.invite` | `{eventId,personIds?,householdIds?,channel?}`; `events.manage` | Open event, at least one valid same-tenant person/family. Adds named invitation scope and persists adapter delivery simulations. Channels: in_app/email/sms. Unknown IDs fail atomically. |
| `events.setScope` | `{eventId,allowedRoles?,ministryIds?}`; `events.manage` | Open private event; only declared parish roles and same-tenant active ministries. Replaces role/ministry scope arrays; named person/family invitations remain. Empty arrays remove those audience grants. |
| `events.remind` | `{eventId,channel?}`; `events.manage` | Published, not-ended event. Recipients are saved participants from confirmed/checked-in registrations, not waitlisted or cancelled parties. Persists consent-aware adapter simulations, never sends. |
| `events.scheduleNext` | `{id}`; `events.manage` | Published weekly/monthly source; computes one next occurrence, checks end date, prevents duplicate series/start, checks original catalog and conflicts. Saves independent draft ID/bookings with the same seriesId; does not copy registrations/attendance. Monthly rollover to a nonexistent day is rejected for manual review. |

### Family registration and waitlist policy

Select the primary attendee and check the names of any additional household members. The calendar sends the exact ordered `participantIds`, starting with the primary attendee. The service requires distinct IDs, matching count, eligibility and private access for the entire party. Older clients that send only a count keep the primary-first order followed by eligible family members sorted by stable person ID.

The queue is strict FIFO by `queueOrder`. Waiting families are never split, and a later smaller party cannot bypass an earlier eligible family that cannot fit. New registrations also join the queue if anyone is already waiting, even if a small party would fit. Cancellation triggers promotion; cancelling a blocking waitlisted party can unblock later parties. At promotion, missing/ineligible attendees, inactive/mismatched households or revoked private invitations cause that waiting registration to be cancelled/voided with a stored reason before continuing. Promoted fee-bearing registrations become due; no payment is collected for waitlisted parties. A cancellation of a paid registration is a **simulated full refund only**.

## Projection and authorization

`project()` returns **only the four owned collections**, and explicitly allowlists fields even for staff. It does not spread arbitrary persisted row fields, private unknown custom fields or unrelated domain collections. Tenant filtering applies both to records and aggregate counters.

Event managers (administrator, priest, secretary, operations under the current core grants) may administer all parish events and rosters. Other roles receive only published public events or published private events whose named invitation, household, role or active-ministry scope matches their identity. A ministry scope requires both an active volunteer and an active ministry, and does not grant event-management powers.

Non-event-managers receive only their own/verified-family registrations and related attendance, even if they know another record ID. They receive no reservation roster, vendor ID, other people's invitation arrays, recipient history, website-adapter internals, creator identity, staff check-in actor or event-wide financial totals. Public capacity and attendance counters are safe aggregate projections for authorized events. Role switching updates the provider projection; the detail page reports an unavailable record rather than relying on hidden navigation as access control.

## UI and computed exports

The calendar opens on the current parish week, Monday through Sunday. Select a day, jump to a month, search across all dates or narrow the list by time period and type. The filtered CSV follows these choices. A multi-day event appears once in the agenda and marks each occupied day in the calendar.

- **Create event** previews conflicting rooms and equipment as the time changes. The server checks availability again before saving a draft. A draft reserves resources immediately. Only published events accept registrations.
- **Preparation** groups volunteer replies, date mismatches, vendors and room or equipment reservations for the event.
- **Invitations** supports name-based people and household searches, plus role and ministry selection for private events.
- **Welcome desk** opens from the agenda or `/events/:id/check-in` during the permitted window. On the demo clock use `/events/e010/check-in`. Search any visible attendee, household name or registration number. Confirm the entire party is present before checking them in. Undo is offered for the last arrival on the current screen. The desk omits payment and cancellation controls.

Draft and reservation date inputs use the parish timezone even when staff are away. Times that occur twice or do not exist during a clock change require a different choice. Recurring drafts preserve the local start time and elapsed duration across changes in daylight saving. Stored timestamps use UTC.

Export functions are `eventsCsv(projectedEvents)`, `eventsIcs(projectedEvents)`, and `publicWebsiteExport(projectedEvents)`. CSV uses the core formula-safe escaping. ICS uses actual saved published occurrences, UTC times, PRIVATE/PUBLIC classification, escaped content, CRLF and Unicode-safe 75-octet folding. It deliberately emits **no RRULE**: unsaved recurrences are not silently advertised as reserved events. Website JSON contains only published public event fields and a simulation label, never invitees, vendor details, payments or household data.

Connected assignments are read from the authorized `assignments` projection by `eventId`. Duties use Ministries' `roleLabel`; the page displays the assignment date and a mismatch warning if it differs from the event date. Assignment mutations remain exclusively in the Ministries module.

## Verification

From the repository root, run the event service tests and the focused Chromium scenario. The browser check uses Chrome by default. Set `CHMS_CHROMIUM_PATH` to select an installed Chromium executable.

```sh
node --import tsx --test validation/chms-events.test.ts
node validation/events-browser.mjs
node node_modules/typescript/bin/tsc --noEmit --pretty false
```

The service tests use isolated in-memory fixtures. The focused browser check starts a temporary local API, runs with a different browser timezone, verifies a mobile check-in, undo and reload, then checks booking conflicts and restricted views. Workflow 05 in `validation/chms-browser.mjs` also covers the full festival registration and simulated payment path.

## Current limits

- Equipment reservations cover the entire inventory item for one occurrence. The module does not allocate quantities, detect conflicts with maintenance tasks, release reservations or edit and cancel events. Drafts hold their reserved resources.
- Weekly and monthly recurrence creates one draft at a time. If the next month lacks the original date or the local time crosses an ambiguous or missing hour, staff must choose a new time manually.
- Named invitations can be added. The audience editor replaces role and ministry grants. It cannot remove a named invitation. Revoking an audience grant can hide a private registration from the attendee while staff retain access.
- Check-in records the full registered party at once. A staff member can undo their own latest check-in from the welcome desk. The command validates the staff identity, time window and attendance ID again before changing the registration.
- Fee simulations never post to Giving or financial ledgers. The event’s delivery history stays separate from Communications and records local simulations only.
