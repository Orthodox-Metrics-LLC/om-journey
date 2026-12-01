# Integration requirements and production-readiness gaps

The delivered application is a functional, isolated fictional-parish demonstration. It is not approved for real parish records or production service. No production deployment, infrastructure move, live payment, live message or external sacramental operation was performed.

## Identity, entitlements and parish separation

Replace the explicitly fictional `X-OM-Demo-Role` header adapter with verified Keycloak application identity. Bind the authenticated principal to authorized Journey person, household, membership and parish roles without treating people as login accounts. Integrate OrthodoxPlatform discovery/enrollment and OMAI entitlements using approved contracts. FreeIPA remains system identity, not an alternative parish-user login service. The demo supports fixed tenant `1`; its rejection of foreign tenant headers is not production multi-tenant provisioning.

The current handlers and projections enforce role, household, ministry and record scopes, including priest-only sacramental authorization and independent financial review. A production implementation still needs server-derived identities, session expiry/revocation, CSRF protection, rate limiting, least-privilege service credentials, security review and cross-tenant adversarial testing. The fictional role picker deliberately permits exploring roles and must not be mistaken for access security against other LAN users.

## Storage and operations preservation

Use a relational server database with transactional constraints, schema migrations, backups, restore exercises and concurrency controls before shared parish use. Current atomic JSON is a single-writer local demonstration. Original operations and their file bytes remain in the existing origin-bound IndexedDB repository; no migration or replacement was authorized. Unifying those stores requires an approved migration, data mapping, deduplication and recovery plan.

The complete source handoff includes bundled fictional sample assets. It excludes live JSON, browser IndexedDB and user-uploaded blobs. Their backup processes remain separate. Posted-source, correction, audit and file-digest invariants must survive any future migration. Original October and November seed totals are regression baselines, not values to force over user edits.

## Giving, accounting and approvals

The ChMS management ledger uses explicit source-linked contribution/expense posting, integer cents and reasoned immutable reversals. Cash/check reconciliation, personal/household acknowledgments, campaign progress, budgets and donor-free council reports function locally. Joining authorized original operations and ChMS postings is read-only; it does not repost gifts into the original ledger.

Online payments, recurring charges, deposit processing, refunds and bank reconciliation need an approved provider, verified webhook signatures, provider idempotency, settlement mapping and reconciliation. Current simulations transfer no money. Accounting CSV is an interface boundary, not a completed external accounting connector. Zero-opening-balance cash-style management reporting does not provide double-entry GL, accruals, bank balances, certified restricted-fund accounting or tax-compliant statement certification. Valuation of goods/services, refunds and legal statement wording need parish/accounting review.

## Communications and scheduling

The same profile consent and ministry-roster graph drives segmentation, preview and simulated delivery. The server rechecks eligibility and consent at execution. Email, SMS, newsletters, direct/group messages, notifications and bulletins are stored locally; no live transport is configured. Production requires verified OM communication contracts/provider credentials, sender-domain configuration, unsubscribe/preference compliance, bounce and delivery callbacks, audit retention and appropriate consent policy.

Scheduled campaigns use the fixed November 4, 2026 demo clock and an explicit manual queue-processing command. No unattended scheduler was configured. Persistent automatic execution and real-time clocks require an authorized operational environment and monitoring. Recurring event occurrences are created explicitly after review; recurring volunteer assignments do not independently create calendar events or confirm real liturgical service schedules.

## Orthodox records, calendar and pastoral boundaries

Journey's opaque sacramental references require an explicit priest action; ordinary administration does not inherit clergy authority. Production linking must verify the actual OM Records authorization and entitlement contract before displaying or requesting any record. No register dates, celebrants, pages or certificate contents are duplicated here. A certificate request is administrative intake, not issuance.

Old/New calendar controls switch clearly labeled sample feast/fast/name-day fixtures. A jurisdiction-approved authoritative calendar, movable feasts, fasting-rule exceptions, civil/timezone mapping and name-day sources remain an integration requirement. Memorials, house blessings, catechumen/preparation and clergy appointment requests are administrative scheduling records, not proof that a service occurred or an ecclesiastical decision is canonically valid. Parish council terms are administrative roster entries, not election certification or authentication grants.

Keep confession and restricted pastoral case content in OM Pastoral Care. Burial/grave records remain OM Cemetery. No cross-product pastoral or cemetery database changes were made.

## Parishioner workspace and reusable intake

The mobile workspace composes the same permitted announcements, events, family profiles, giving, ministries, assignments and requests. It creates no independent dataset and grants no ordinary operations/admin access by default. MyOM, Chat, Files, Meetings and Calendar entrypoints remain explicit adapter targets pending approved contracts; they are not new live services.

Eleven reusable versioned forms implement local submission, assignment, review, notes, history, notifications and completion. Intake approval does not bypass the owner domain's financial, resource, capacity or clergy controls. Handoffs require an explicit owner-domain action and related-record completion. Office contact currently uses a clearly labeled Visitor intake adapter; a dedicated production contact service/form is not implemented.

## OMBrain and production operations

Registered capability-gated service commands provide the future OMBrain interface. Handlers still apply finer ownership, state, independent-review and clergy checks; a catalog entry is not a blanket authorization for every payload. OMBrain must run with the caller's verified authority and cannot independently approve sensitive financial or ecclesiastical actions.

Production work also needs accessibility review, real devices/browsers, load testing, dependency/security auditing, hostile-document isolation for uploads, retention/privacy rules, audit tamper resistance, monitoring, recovery procedures and a release/deployment plan. Excel import is bounded `.xlsx`, not legacy `.xls` or arbitrary macro/formula conversion. The pinned worksheet library has deprecated transitive dependencies and is not claimed to be security-certified.

These gaps are documented rather than hidden behind decorative provider buttons. They do not negate the functioning local domains, but they prevent an honest production-ready claim. Any live connection, production hosting or infrastructure redesign requires separate explicit authorization.

## Build performance boundary

Final build succeeds with a nonfatal 500 kB chunk-size warning: approximately 659.92 kB main JavaScript and 929.91 kB lazy ExcelJS workbook JavaScript before gzip (182.55/256.40 kB gzip). The workbook library is lazy-loaded, but no optimized production bundle, load-test or real-device performance claim is made. Further route/code splitting and dependency review remain release work; the warning was not hidden by raising its threshold.
