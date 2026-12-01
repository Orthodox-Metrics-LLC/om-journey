# OM Journey ChMS expansion — OMJ-CHMS-001

Authorized December 1, 2026. Change set OMJ-CHMS-FOUNDATION; proposed branch feature/chms-foundation (source is not currently a Git repository). Continue the existing app, plain local on the user's Windows PC. No managed services, code uploads, production deployment, live communications, payments, or infrastructure changes.

## Product scope and preservation

The user's expansion brief supersedes the original demo's seven-module restriction. Preserve Overview, Assets & Inventory, Facilities, Maintenance, Vendors, Income & Expenses, Documents, Reports, exact cents, original correction/evidence rules, the three guided workflows, role preview and IndexedDB data. Add People & Households as the common identity domain, then Stewardship/Financial Administration, Ministries/Volunteers, Events/Calendar, Communications, Orthodox Faith/Worship, parishioner self-service, and reusable requests/forms/workflows. Keep authentication principals separate from people and parish memberships.

Use the existing navy/gold identity, Inter/Georgia fonts and reusable OM components. Add readable dark mode and responsive navigation/forms/tables without redesigning the original operations screens. No fake primary buttons or hardcoded metric totals. New totals, lists and exports are derived from persisted records.

## Local architecture

The existing browser repository remains untouched for original operations and financial history. New ChMS collections share one typed, tenant-scoped local service and fictional parish graph; they do not create disconnected per-page datasets. A Node API is integrated into Vite at /api/chms, with atomic JSON persistence in ignored .data/chms-demo.json. This is an explicitly labeled local demo service: role preview headers simulate upstream identities, not production authentication. API commands enforce capabilities, tenant scope, ownership, required fields, stable references, uniqueness, status transitions, approvals and idempotency. All new mutations return only after commit and emit audit history. Test storage is isolated from the user's runtime file.

Each domain contributes seed records, a command registry and a page. A shared React API provider loads only the authorized projection. Demo roles include priest, administrator, secretary, treasurer, council, ministry leader, operations, maintenance volunteer and parishioner. Ordinary parishioners see only permitted own/household data and public announcements/events; they never obtain operations or finance-admin access by default. Existing six role presets retain their original controls. Cross-product interfaces are explicit adapters, not invented live endpoints.

Payments and communication delivery are simulated and labeled. Donation posting is exact-money, explicit, idempotent and linked to a new ChMS ledger projection. A deliberate adapter queues approved giving postings for the existing ledger; there is no hidden duplicate or auto-posting. Existing Income & Expenses receives a separate, clearly labeled ChMS contribution view without changing its historical fixtures. Fund/budget reports are management reports, not a claim of full general-ledger/fund accounting.

OM Records owns official sacramental records; Journey keeps only authorized reference identifiers and request workflows. Ecclesiastical approvals are restricted to priest/clergy. Keycloak authentication, OM communication services, MyOM/Chat/File Manager/Parish Meetings/Parish Calendar, OMAI entitlements, OM Workshop publishing, OM Cemetery, Pastoral Care and OMBrain are adapters/integration gaps until verified and configured. No live actions are taken.

## Source layout

- Existing src/App.tsx, src/data, src/domain, src/auth, src/components remain the operations application.
- src/chms/core.ts: shared record model, role/capability catalog, validation, exact-money/idempotency/audit helpers.
- src/chms/api.tsx and ui.tsx: typed local API provider and shared list/form/detail patterns.
- src/chms/modules/: one domain service + one page per new domain; independent ownership for parallel implementation.
- server/chms-api.ts: local API, authorized projections and serialized atomic JSON writes; Vite mounts it without changing the preview host/port.
- src/chms/ChmsApp.tsx and chms.css: connected navigation, role dashboards, mobile parishioner workspace and dark mode; original operations are linked and retained.
- validation/chms-*.test.ts: isolated domain/API/workflow regressions; never mutate the user's runtime database.
- docs/: benchmark synthesis, architecture/data model, preservation report, implementation matrix, verified workflows, integration and production-readiness gaps, source handoff.

## Fictional graph

St. Mark Parish remains tenant 1, with existing operational facilities/assets/vendors referenced by their stable original IDs. Exactly 300 fictional parishioners, 120 households, 12 ministries, 60 volunteers and 25 seeded historical/upcoming events. Generate 12 months of contribution activity, catechumens/visitors, council members, memorial requests and sample authorized OM Records references. Keep original seven-month operations fixtures and October/November totals intact. Each domain joins the same person/household IDs and uses the injected November 4, 2026 demo clock unless the user later changes it.

## Implementation order

1. Preserve source/data and inspect existing contracts. Benchmark exactly the seven specified products using authoritative sources; synthesize reusable workflow concepts rather than imitate branding.
2. Establish shared model/API/UI contracts and People & Households first.
3. Implement connected domain services/pages in parallel with distinct ownership; integrate shell and bridges centrally.
4. Execute existing tests and all twelve requested ChMS workflows against isolated API/service data; inspect browser functionality for the changed app, dark mode and compact layouts.
5. Repair concrete failures, document actual feature scope and production gaps, and deliver the working local app plus source handoff. Continue implementation rather than stopping at a design proposal.

## Required functional criteria

People: profiles/photos/contact data; 120 household families with spouse/child/guardian/extended-family and godparent/sponsor relationships; ecclesiastical/baptismal names; membership history, visitors/catechumens, transfers/deceased records; searchable directory, custom fields/tags/filters; CSV/Excel import/export with mapping, duplicate detection and approved merges; correction requests and directory/communication privacy. A person never requires an authentication account. Profile related views are permission-controlled.

Giving: donors and person/household/anonymous contributions; cash/check batches, simulated online/recurring donations, campaigns, pledges, funds, memorial gifts, receipts/statements/progress/reconciliation; 12 months of activity. Explicit, unique exact-money posting. Financial administration: annual budgets, actual comparisons, management fund balances, expense approvals/reimbursements/invoices/purchase requests/council reports/accounting export; preserve original immutable posted entries and correction history.

Ministries: create/lead/roster; applications, availability, recurring assignments, acceptance/decline/substitutes, attendance, announcements and links to docs/events. Include choir, altar servers, readers, chanters, Sunday school, youth, hospitality, charitable outreach and festival committees.

Events: public/private and recurring liturgical services; individual/family registration, capacity/waitlists, simulated payment, volunteers, facility/equipment reservations/conflicts, invitations/reminders, attendance/check-in, finances and website publishing adapter.

Communications: announcements, email/SMS/direct/group interfaces, newsletters/bulletins, scheduled campaigns/templates/segments, consent/preferences, simulated delivery history and notification center; reuse configured OM services rather than inventing replacements.

Orthodox: calendar configurations, feasts/fasts/name days, memorials/house blessings/catechumens, marriage/baptism preparation, clergy appointments/certificates/council/jurisdiction settings. Authorized OM Records references only; clergy approves ecclesiastical matters.

Parishioner: mobile workspace for announcements/calendar/event registration/family correction/preferences/simulated giving/personal statements/ministry joining/assignments/parish requests/authorized contacts. No administrative/operations grants by default.

Forms/workflows: reusable submissions, assignments, transitions, review/approval/notifications/history for family/visitor/stewardship/volunteer/sacramental/memorial/Sunday school/facility rental/maintenance/reimbursement/event forms.

Twelve connected workflows: register family; import/reconcile directory; create ministry/assign volunteers; schedule Divine Liturgy team; organize festival; record/reconcile Sunday contributions; annual statements; memorial request; targeted announcement; monthly council report; approved profile correction; authorized OM Records reference. Verify persistent IDs and controls, not only the appearance of screens.
