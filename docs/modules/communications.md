# Communications module — working local implementation

> **Final integration, December 1, 2026:** This domain is registered and routed in the preserved app. Current full-project service/HTTP/workbook/browser/restart evidence is in [domain verification](../domain-verification.md) and [workflow verification](../workflow-verification.md). Earlier owner-only validation sections and parent handoff instructions are historical cutoffs, not current integration blockers. Domain-specific production limits remain valid.

Implemented December 1, 2026 in the existing plain-local React/TypeScript project. This module owns only `messages`, `templates`, `deliveries`, and `notifications`. It exports `communicationsModule: DomainModule`; `CommunicationsPage` is the default page export and accepts optional `{ path?: string }`.

All delivery is **SIMULATED**. The implementation does not call a network transport, send email/SMS, invent an OM endpoint, take payment, deploy, initialize another project, or touch original operational IndexedDB data. Persistence, audit history, command receipts, and atomic commits are provided by the parent-owned shared local API and core, not by a second page-specific repository.

## Shared graph and transport semantics

Audiences resolve server-side from the tenant's shared `people`, `households`, `ministries`, and active `volunteers` records. `people.emailConsent` and `people.smsConsent` are the authoritative transport consents. The page saves consent through the existing `people.preferences` command, preserving the current directory setting; this module never writes the people collection itself.

Only people whose current membership status is `active`, `visitor`, or `catechumen` can receive a new delivery. `inactive`, `transferred`, and `deceased` people are excluded. A single-person audience targeting an ineligible status is rejected. For email/newsletter, email consent must be the boolean `true` and the email must be present and valid. For SMS, SMS consent must be the boolean `true` and a usable phone must be present. Neither a missing value nor a truthy string grants consent. Recipient selection and consent are recomputed at send/queue execution, not frozen by a preview or draft.

| Channel | Implemented destination / consent |
| --- | --- |
| `announcement` | In-app announcement; does not use email/SMS transport |
| `ministry_announcement` | In-app notice to a ministry roster; requires ministry audience |
| `email` | SIMULATED email; requires email consent |
| `sms` | SIMULATED SMS; requires SMS consent |
| `direct` | In-app addressed message; requires one permitted person reference |
| `group` | In-app addressed segment/group message |
| `newsletter` | SIMULATED newsletter email; requires email consent |
| `bulletin` | In-app bulletin |

Email/SMS opt-out never results in delivery on those transports. In-app announcements are a distinct channel, not an email/SMS fallback; this implementation has no separate in-app opt-out field. All recipient notifications and delivery histories are fictional local records.

`omCommunicationServiceAdapter` is the clearly named OM integration boundary. It is currently frozen with `connected: false`, `mode: 'SIMULATED'`, and a local `simulateDelivery()` implementation. It records `adapter: 'om-communications-disconnected'`, never an external provider's success. No OM service is currently configured. Wiring an actual configured OM provider requires separately authorized integration work; no endpoint or provider credentials were invented here.

## Record schema

Every row uses the core envelope `id`, `tenantId`, `createdAt`, and `updatedAt`. IDs are core-generated stable collection IDs; tenant is the shared fictional tenant `1`. Timestamps use the injected core clock `2026-11-04T15:00:00Z`, not the user's wall clock. Projection uses explicit field allowlists and cloned values; arbitrary custom/private extensions are not passed through.

| Collection | Fields and invariants |
| --- | --- |
| `messages` | `title` (required, max 180), `body` (required plain text, max 12,000), `channel` (enum above), `audienceKind`, `audienceId`, `sendAt` (UTC ISO timestamp or empty), `sentAt` (empty until sent), `status` (`draft`, `scheduled`, `sent`, `cancelled`), `ownerActorId`, `ownerRole`, `ministryId` (ministry association or empty), `mode: 'SIMULATED'`; successful send adds `recipientCount`, `excludedCount`, and disconnected `adapter`. Drafts/scheduled rows do not claim delivery totals before execution. |
| `templates` | `name` (required, max 120), default `title`, plain-text `body`, supported `channel`, `scope` (`parish` or `ministry`), `ministryId`, `ownerActorId`, `status: 'active'`. Editing changes template text/channel, not historical messages. |
| `deliveries` | `messageId` (source message), `personId` (shared tenant person), `channel`, `status: 'simulated'`, `mode: 'SIMULATED'`, `adapter`, `deliveredAt`, `readAt` (empty until marked). Unique execution identity is `(tenantId, messageId, personId, channel)`. Contact addresses are deliberately not copied into delivery rows. |
| `notifications` | `personId`, optional/empty `messageId` and `deliveryId`, `title`, `body`, `kind: 'communication'` for this module's generated records, `status` (`unread` or `read`), `readAt`, `mode: 'SIMULATED'`. A public announcement's first read can create one own notification read-marker without generating a transport delivery. Other modules can supply own-recipient notifications without a communications message ID; this projection still strips unlisted fields. |

Supported audiences:

* `all`: every tenant person is a candidate, then eligibility and consent filter; `audienceId` must be empty.
* `person`: `audienceId` must resolve to one tenant person. `direct` requires this kind.
* `household`: active shared household reference; candidates are people whose current `householdId` matches, not a copied member-name list.
* `tag`: an existing exact shared directory tag; candidates are people having that tag.
* `status`: only `active`, `visitor`, or `catechumen` is permitted.
* `ministry`: an active shared ministry reference; candidates are current active volunteers whose `ministryId` matches and whose `personId` resolves in the tenant.

The seed contains one public sent announcement (zero transport deliveries), one direct message/delivery/notification for shared person `p009`, one already-due fictional newsletter, one future bulletin, and three reusable templates. Seed calls return independent rows. The module creates no duplicate parishioner/household/ministry seed graph.

## Action contracts

Use the parent API's `command(action, payload, commandId?)`. Core command IDs provide receipt idempotency, fingerprint/actor checks, audit entries, and atomic state cloning. The command layer also rechecks scope/capabilities itself, including when a definition is called directly. Unknown caller-supplied ownership/status/recipient fields are not copied into new records.

| Action | Payload | Result and validation |
| --- | --- | --- |
| `communications.compose` | `{ title, body, channel, audienceKind, audienceId, sendAt }` | Validates text, enum, tenant references, status, ministry ownership, and schedule. Empty `sendAt` saves a draft. An explicit-timezone ISO schedule at or after the demo clock saves `scheduled`. Past schedules, invalid calendar dates/times, or missing timezone are rejected. No deliveries are created. Returns safe `record`. |
| `communications.preview` | `{ channel, audienceKind, audienceId }` | Returns computed `eligibleCount`, `candidateCount`, `excludedCount`, and authorized recipient `{ personId, name }` summaries; never contact addresses. Preview does not mutate domain collections, but the shared command infrastructure commits its receipt/audit/revision. It is a snapshot and is invalidated in the page after a later revision or audience change. |
| `communications.send` | `{ id }` | Requires a manageable draft or due scheduled source message. Future scheduled, cancelled, or invalid-status messages are rejected. Rechecks live shared consent/roster; rejects zero eligible recipients. Records one SIMULATED delivery and unread notification per eligible recipient, then marks message `sent`. A sent message returns an explicit already-sent result without any duplicate delivery, even with a new command ID. |
| `communications.deliverDue` | `{}` | Explicitly processes manageable scheduled items with `sendAt <= DEMO_NOW`. Returns processed message `ids`, new `deliveredCount`, and `failures: [{ id, reason }]`. A blocked item's state remains scheduled; other valid due items can commit. Future items remain queued. Unauthorized campaigns are not processed or disclosed. Repeated processing cannot resend sent records. |
| `communications.markRead` | `{ id }` | Accepts an own notification ID, own delivery ID, or an accessible sent message ID. Requires a valid current own-person/family identity. Marks only the actor's own associated notifications/deliveries read; even administrators cannot mark another recipient's history read. For a public all-parish announcement/bulletin, creates at most one own read marker if needed. Drafts and other people's addressed messages are rejected. |
| `communications.cancel` | `{ id }` | Cancels a manageable draft/scheduled campaign. Already-cancelled is idempotent. A sent message cannot be cancelled/recalled. |
| `communications.saveTemplate` | `{ id?, name, title, body, channel }` | Creates a scoped active template or edits a permitted active template. Ministry-leader templates are automatically scoped to own `m001`, which must exist and be active. Editing never sends anything or changes existing messages. |

Example targeted fictional ministry workflow:

```ts
const draft = await command('communications.compose', {
  title: 'Choir rehearsal update',
  body: 'Fictional rehearsal starts at 6 pm. All delivery is SIMULATED.',
  channel: 'ministry_announcement',
  audienceKind: 'ministry',
  audienceId: 'm001',
  sendAt: '',
})
await command('communications.send', { id: draft.record.id })
```

## Command and projection access control

Administrator, priest, and secretary have parish communications management through core capabilities. The fictional ministry leader must have `context.ministryId === 'm001'` **and** match the actual ministry's `leaderPersonId`. The leader can compose only to that ministry or one person on its current active roster. Household/all/tag/status broadening is rejected for leaders. Leaders can send/cancel only their own actor-owned, still-permitted campaigns, and can edit only their own ministry templates. Parish templates may be reused but not edited by leaders. Merely concealing a button is not the enforcement mechanism.

All other core roles are read-only for communications management. All roles can mark their own permitted inbox records read. Parishioners and other non-managers receive only sent public all-parish announcements/bulletins or messages with a delivery addressed to their own person ID. Targeted announcements are not made public simply by their channel name. Members receive only their own delivery/notification history, no templates, no audience identifiers, no campaign owner metadata, no recipient counts/lists, and no private custom fields. Household delegation is not used for private inbox history.

Leader projections include only manageable own ministry campaigns plus public/own addressed messages. Campaign history for leaders is additionally restricted to current own-roster person references (and their own personal deliveries). Staff projections still whitelist fields rather than blindly serializing arbitrary row extensions. Notifications always show only the current actor's own records, including for staff.

## Page behavior and exports

The page uses `useChms()` and the shared `ui.tsx` primitives for panels, fields, tables, notices, badges, metrics, buttons, forms, and downloads. Views include inbox, compose, campaigns/queue, templates, history, and consent/preferences. Optional path suffixes select these views; `scheduled`/`queue` map to campaigns and `notifications` maps to inbox. The parent owns actual shell routing.

Compose supports template reuse, real shared-reference selection, preview, draft save, timezone-explicit scheduling, and review/confirmation of a **SIMULATED** send. Ministry direct-recipient choices come from projected roster IDs even if the person's directory name is private; protected IDs are labeled rather than leaking unavailable profiles. Campaign list supports search/status filtering, source-message review, cancellation, and explicit due processing with blocked-item explanations. Template creation and edit persist through commands. Notification/read buttons persist their changes. Consent saves through `people.preferences`. Errors keep entered fields and report the actual rejection.

All four metric cards are computed from the current authorized projection, not fixture totals. Delivery export is computed from the currently visible, filtered projected delivery rows via `communicationsHistoryCsv()` and the core `safeCsv()` function. CSV preserves source message IDs, includes SIMULATED mode, and neutralizes spreadsheet formula injection. It cannot include recipients absent from the authorized projection.

## Verification

Executed on local Node `v24.20.0` without installations:

```text
node node_modules/tsx/dist/cli.mjs --test validation/chms-communications.test.ts
24 tests passed, 0 failed (December 1, 2026)

node node_modules/typescript/bin/tsc --noEmit --pretty false
Passed with no diagnostics after concurrent shared-module integration completed.
```

The isolated fixture suite covers fresh seeds, required fields, transport-specific consent, missing contacts, membership eligibility, all six audience kinds, tenant/reference validation, direct-handler authorization, ministry ownership/roster changes, future/invalid schedules, blocked due items, atomic source preservation, audit receipts, repeated-send deduplication, template edits, cancellation, own-only mark-read, member/leader projection privacy, targeted announcement privacy, and CSV formula safety. Tests never read/write the user's runtime JSON or original IndexedDB.

## Truthful limits / integration work remaining

No OM provider is connected, and simulated delivery is not proof of external send/receipt/open. There is no live SMS/email, real push, provider webhook, unsubscribe link service, automatic background scheduler, conversation/chat protocol, website publishing, rich HTML editor, attachment delivery, print/PDF bulletin rendering, template interpolation, per-category in-app opt-out, or campaign approval workflow. Newsletter delivery is simulated email; bulletin is readable plain-text in-app. Draft editing/rescheduling is currently cancel-and-recompose, not an in-place update action. Recipient selection uses the listed segments rather than arbitrary pasted contact addresses.

Members cannot initiate direct/group messages because the shared core grants `communications.manage` only to staff/ministry leaders. They can read addressed messages and public announcements, update existing own transport preferences, and mark their own inbox records read. Any change to that policy belongs to the parent-owned capability contract.

The page's browser rendering/persistence integration remains part of parent shell/API acceptance testing; this subtask verified domain commands/projections and TypeScript rather than claiming a completed browser workflow. Final integration registers communicationsModule once and routes the page; targeted UI sending, consent-aware service regressions and local persistence are verified in the current reports. No local dependency or package change is required. Production authentication/identity, retention, sensitive pastoral communications policy, service configuration, rate limits, consent provenance, and real delivery infrastructure need separate approved implementation. Existing operational data and all unowned files remain untouched by this subtask.
