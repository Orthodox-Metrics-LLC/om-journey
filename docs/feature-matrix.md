# Feature implementation matrix

**OMJ-CHMS-001 / OMJ-CHMS-FOUNDATION · December 1, 2026**

This matrix describes the functional **plain-local fictional-parish implementation**, not a production certification. The original React operations app was expanded, not replaced. See [workflow verification](workflow-verification.md), [domain verification](domain-verification.md), the eight [module contracts](modules/), [Excel adapter](excel-adapter.md) and [production gaps](production-readiness.md) for executable evidence and concrete limitations.

An editable [CSV feature matrix](feature-matrix.csv) provides one row per grouped capability for implementation tracking.

**Status meanings:** Functional means working local controls and validated services; Simulation means working local state with no real external effect; Adapter means a documented interface or explicit handoff, not a connected provider; Preserved means the original capability and its existing limits remain. A passing role preview is not authentication.

## People & Households — functional

Profiles support contact details, local photographs, preferred/civil/ecclesiastical/baptismal names, custom fields and tags. Households, spouse/child/guardian/extended-family/godparent/sponsor relationships, membership history, visitors, catechumens, transfers and deceased status share stable person IDs. A person does not require an account. Search and status/household/tag/privacy filters operate on the permitted projection.

Real UTF-8 CSV and real `.xlsx` worksheet import/export include worksheet choice, column mapping, server-side review, duplicate candidates and an explicit commit. Blank optional mapping means “Not mapped.” Staff-approved merges update documented live references, including event participants and person-scoped message audiences, without rewriting custom-field/free-text values or combining economic transactions. Member correction requests require independent staff review and reject stale edits.

Privacy separates staff records, own-family profiles, opt-in adult directory summaries and minimal treasury donor summaries. Treasury can choose a first-time private adult donor and a household by name/ID without receiving unrelated household addresses, membership lists, private history or raw minor profiles. Legacy `.xls`, arbitrary macro/formula conversion, public unauthenticated registration and production account provisioning are not implemented.

## Stewardship & financial administration — functional with payment simulations

Person, household and anonymous contributions; cash/check batches; designated funds; memorial gifts; campaigns, pledges and progress; local acknowledgments and personal/household annual CSV statements are functional. Online and recurring gifts are explicitly **SIMULATED** and are recorded without charging a provider. Financial posting remains a separate explicit action. Cash/check gifts must reconcile exactly before posting; unique source references and command receipts prevent repeated effects.

Annual monthly budgets, actual comparisons, zero-opening management fund balances, reimbursements, invoice/purchase requests, independent expense review/execution, donor-free council summaries and accounting CSV are functional. Reasoned void/correction workflows retain original posted rows and append exact signed reversals. The original Income & Expenses and Reports panels join actual ChMS postings read-only, using source-prefixed IDs and duplicate-mirror suppression; they never silently repost gifts.

These are cash-style management views, not double-entry GL, bank balances, certified restricted-fund accounting or certified tax statements. Bank settlement/refunds, invoice line items, uploaded finance evidence, procurement fulfillment, broad fund/campaign CRUD and live accounting synchronization remain gaps. Personal and household statements are not additive.

## Ministries & Volunteers — functional

Create ministries and leaders; maintain rosters; apply and review volunteers; record availability; schedule individual/recurring assignments; accept/decline; request substitutes; record attendance; associate events, announcements and permitted document references. Twelve Orthodox sample ministries and sixty volunteer memberships use the shared People graph.

Assignments enforce dates, ownership, leadership and conflicts. A hidden private event cannot leak through an assignment projection or a guessed assignment response. Recurrence is a reviewed local scheduling operation, not an unattended service. Ministry document references are not a new shared file-storage provider, and recorded attendance does not attest real participation.

## Events & Calendar — functional with payment/publication simulations

Public/private and recurring events, liturgical services, individual/family registration, capacity and waitlists, invitations/reminders, volunteer links, check-in and computed event summaries are functional. Facilities, equipment and vendors retain original stable operations IDs. Current synchronized names/status/location govern booking; the immutable seed is used only before any catalog is synchronized. Conflicts and retired/inactive resources are rejected.

Fees are explicit simulated event-payment records, not hidden contribution/ledger postings. Public website export is an adapter payload, not live OM Workshop publication. There is no automatic recurrence/reminder worker or approved real payment provider.

## Communications — functional with simulated transport

Announcements, ministry targeting, email/SMS/direct/group message interfaces, newsletters/bulletins, templates, audience segmentation, preview, consent/preferences, scheduled queue records, simulated delivery history and local notifications are functional. Eligibility and consent are rechecked at send/queue execution rather than copied once into a draft.

Every delivery is labeled **SIMULATED**. Due scheduled messages require an authorized manual processing command against the fixed demo clock. No live OM communication service, SMTP/SMS provider, automatic scheduler, delivery callback or production unsubscribe compliance service was connected.

## Orthodox Faith & Worship — functional administrative workflows and explicit references

Old/New calendar choices, sample feasts/fasts/name days, memorials, house blessings, catechumen administration, marriage/baptism preparation, clergy appointments, certificate-request intake, council terms and jurisdiction settings/reporting are implemented locally. Calendar fixtures are not a jurisdiction-approved liturgical calculation engine.

Ecclesiastical decisions and sacramental-reference linking/revocation remain priest-controlled, including against the administrator wildcard. Family-visible references require explicit authorization; all non-priest shared audit projections suppress protected reference-operation existence. Journey stores only an opaque authorized OM Records identifier and permitted metadata, not a competing register or certificate contents. External authorization is fictional attestation until OM Records ACL/entitlement verification is integrated.

## My Parish — functional mobile self-service

A distinct parishioner workspace composes permitted announcements/calendar, family event registration, correction requests/preferences, simulated giving/history/statement downloads, ministry applications, assignment responses, parish requests and authorized contact paths. It shares the same services and creates no page-specific dataset. Ordinary parishioners and ministry leaders receive no original operations administration by default.

MyOM, Chat, File Manager, Meetings and Calendar remain identified existing-service adapter targets. Office contact uses a clearly labeled Visitor intake handoff; a dedicated live parish-contact service is not implemented.

## Forms & Workflows — functional reusable intake

Eleven versioned schemas cover new member/family, visitor, stewardship, volunteer, baptism/wedding, memorial, Sunday school, facility rental, maintenance, reimbursement and event registration. Submission, staff assignment, review, notes, decisions, notifications, history and completion use persistent linked records and sensitivity-aware projections.

Intake approval never becomes a clergy decision, expense authorization, resource booking or approved roster membership automatically. The volunteer UI provides an explicit real ministry-application handoff and related-record completion. Other owner-domain paths require authorized explicit actions and stable record references; they are not automatic cross-store migrations. Workflow notices are local/module-scoped, not real email or SMS.

## Roles, connected model and OMBrain readiness — functional demo boundaries

Nine dashboards/role projections cover priest, administrator, secretary, treasurer, council, ministry leader, operations, maintenance and parishioner. The API and handlers enforce capabilities, tenant, family/ministry scope, state and sensitive approvals independently of navigation. The action catalog describes capability eligibility, not blanket permission for every payload.

The registry has eight domains plus the operations catalog bridge, 33 collections and 76 registered actions. Serialized atomic local JSON preserves ChMS state across process restart. Demo headers are deliberately selectable identity, not Keycloak authentication. Authentication principals, people and memberships remain separate. OMBrain may eventually call these services but cannot bypass ownership, independent review or clergy controls.

## Original operations, design and dataset — preserved

Assets & Inventory, Facilities, Maintenance, Vendors, Income & Expenses, Documents, Reports, Overview, A/B/C guidance and the original access guide/controls remain. The IndexedDB namespace, original fixtures, exact-money contracts, document integrity and original 77 regression tests are retained. Original bounded/disabled broad CRUD controls are not falsely declared newly implemented. The expanded navigation uses the existing Inter/Georgia, navy/gold OM identity with light/dark, desktop/tablet/mobile layouts.

The clean ChMS seed contains 300 people, 120 households, 12 ministries, 60 volunteer memberships, 25 events and twelve months of giving/finance (November 2025–October 2026). Original facilities/assets/vendors/tasks/documents remain in their original store. Browser workflow fixtures grow independently of the main preview. Source archives exclude live JSON, origin-bound IndexedDB and user-uploaded bytes.

## Not delivered as production services

No production hosting, infrastructure redesign, real parish import, live payment/message, OM Records mutation, cemetery change or pastoral service was authorized or performed. See [production-readiness.md](production-readiness.md) for identity, database/migration, providers, calendar, privacy/security, recovery, accessibility, performance and deployment requirements.
