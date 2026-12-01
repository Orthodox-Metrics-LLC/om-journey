# Connected domain verification

**Change set:** OMJ-CHMS-FOUNDATION / OMJ-CHMS-001  
**Verified:** December 1, 2026, approximately 10:57 EST  
**Result:** **40 passed, 5 failed, 45 tests total. Integration acceptance remains blocked.**

All eight completed named services were present and read: `peopleModule`, `stewardshipModule`, `ministriesModule`, `eventsModule`, `communicationsModule`, `orthodoxModule`, `portalModule`, and `workflowsModule`. The suite imports those actual services and assembles them with `createState([...])`; it does not substitute fabricated modules. `core.ts`, the authorized plan, and the parent-owned API dispatch/projection source were also inspected.

The twelve requested workflow scenarios pass through direct `applyCommand` calls against separate copies of the shared seeded state. This does **not** mean the entire integration is accepted: additional cross-domain reference, privacy, and seed-coherence tests fail as detailed below. Failed assertions remain ordinary failing tests, not skips or TODOs.

## Reproduction and scope

From the source directory:

```powershell
node node_modules/tsx/dist/cli.mjs --test validation/chms-connected.test.ts
```

Final observed runner result:

```text
tests 45
pass 40
fail 5
cancelled 0
skipped 0
todo 0
exit code 1
```

The connected suite and its real service dependencies also passed this standalone strict TypeScript check with `CONNECTED_TSC_EXIT=0` and no diagnostics:

```powershell
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --skipLibCheck --target ES2022 --module ESNext --moduleResolution bundler --allowImportingTsExtensions --resolveJsonModule --esModuleInterop validation/chms-connected.test.ts
```

Only these two owned artifacts were written:

- `validation/chms-connected.test.ts`
- `docs/domain-verification.md`

All source modules, shared core, API, shell, package files, original operations fixtures, and other test/report files were read-only for this task. No `.data` file or user IndexedDB was opened or mutated. The test suite imports no filesystem, HTTP server, operations repository, or browser storage API. It verifies that the original assembled in-memory fixture remains byte-equivalent after all scenarios. The Events service reads the immutable original operations JSON catalog; this is not a live IndexedDB catalog synchronization test.

“Persistent IDs” here means actual record IDs retained through successive service commands and referenced by subsequent commands within isolated memory. This subtask does **not** claim disk restart persistence, HTTP round-trip acceptance, browser verification, production authentication, live delivery, payment processing, or external OM authorization.

## Verified shared graph

| Collection or invariant | Observed result |
|---|---:|
| People | Exactly 300 |
| Households | Exactly 120 |
| Ministries | Exactly 12 |
| Volunteer memberships | Exactly 60, five per ministry |
| Events | Exactly 25 |
| Ministry assignments | 29, covering all 25 event IDs |
| Contributions | 3,627 |
| Financial entries | 3,639 |
| Giving batches | 24 |
| Monthly fund/category budgets | 72 |
| Recurring plans | 18 |
| Forms | 11 published reusable schemas |
| Owned shared collections | All 33, no competing ownership |
| Registered domain actions | 75, no duplicate action keys |

Contribution activity covers **November 2025 through October 2026**, exactly twelve distinct months. Every seeded contribution has a unique source-linked financial posting with equal integer-cent amount and matching donor/household IDs. Cash/check seed batches reconcile exactly. Linked recurring installments match their plans and financial sources. Deceased donors have no person-attributed seeded gifts after their deceased date; later household-attributed gifts remain distinct.

The seeded graph passes explicit cross-domain identity checks for person/household relationships, ministry/volunteer/assignment/event joins, giving/fund/campaign/batch/recurring/ledger sources, registration/attendance/reservation links, communication delivery/notification sources, and form/submission/run links. Household membership arrays agree exactly with the People graph. All nine fictional role identities join their intended person and household. No authentication account is created by a People registration.

All seeded assignment dates now agree with their actual Events dates in the parish timezone. `e002` already has a Festival committee (`m009`) assignment; the earlier module handoff warning about generic misaligned assignment dates was **not reproduced** against the assembled sources.

The original catalog joins are valid: Divine Liturgy `e001` uses Church `101` and assets `201/203/211`; festival `e002` uses Hall `102`, assets `202/203/210`, and vendor `306`. All seeded reservations reference actual resources, match their event periods, and have no overlapping bookings for a shared resource across events.

### Demo household lifecycle matters

`h009` contains active `p009`, deceased spouse `p129` (deceased date `2026-08-12`), and active child `p249`. Three initial workflow test assumptions incorrectly treated all three as eligible attendees or living applicants/donors. Those inputs were corrected rather than treating valid domain denials as defects. The final festival test registers the two eligible people, and the Sunday batch uses a personal gift plus a household-attributed gift. Separate negative assertions confirm that Events, Giving, and Orthodox request creation reject the deceased applicant/donor where appropriate.

The separate seeded Orthodox inconsistency involving `p129` remains a real failure, not a fixture assumption; see F5.

## Twelve requested workflows

Every row below is a **passing service-command scenario** against a separate seeded state copy. Qualifications constrain the claim to what was exercised.

| # | Requested workflow | Verified command behavior | Qualification |
|---|---|---|---|
| 01 | Register family | Secretary registers parent, spouse and child atomically; household/member/relationship/history IDs agree; retry retains the same IDs and revision; no account created. | Staff-mediated local registration, not account provisioning. |
| 02 | Import/reconcile directory | Parse mapped CSV, review without creating people, commit a clean batch, identify/reject duplicate import, approve a merge, rewrite giving/ledger person references without changing posted amounts, and export permitted people. | CSV only. General connected merge safety fails for Events and Communications, F1–F2. Excel parsing is not established by this test. |
| 03 | Create ministry/assign volunteers | Create ministry with leader roster entry; submit and approve actual volunteer application; assign actual `e016` duty; member accepts; forged leader scope denied. | Local roster/scheduling workflow. |
| 04 | Schedule Divine Liturgy team | Add and accept actual choir, altar-server, reader, chanter and hospitality assignments for `e001` on November 8; wrong event dates and whole-day volunteer conflicts denied. | Scheduling does not attest future attendance or create liturgical authority. |
| 05 | Organize festival | Create/publish November 28 event with actual hall/equipment/vendor references; assign festival committee volunteer; register two eligible `h009` members; save exact $30 simulated fee; deduplicate payment; simulate invitation; produce public export; reject conflicting resource booking atomically. | No real payment, invitation or website publication. Event fee simulation creates no hidden contribution or financial posting. |
| 06 | Record/reconcile Sunday contributions | Open November 1 Sunday cash batch linked to `e011`; record $0.10 personal plus $0.20 household gifts; retain discrepancy at $0.31; block posting until exactly $0.30 reconciles; explicitly post once per source; preserve batch/event/receipt references. | Explicit local cash counting and management posting, not a bank deposit or general ledger. |
| 07 | Annual statements | Generate actual personal and household CSV acknowledgments; totals match permitted current non-void source gifts; unrelated family and council donor access denied; portal statement reuses owner export. | Personal and household acknowledgments are not additive. Recorded and posted non-void gifts are acknowledged; CSV is not tax/PDF certification. |
| 08 | Memorial request | Submit names through living `p009`; secretary triages; all non-priest roles denied ecclesiastical approval; priest approves/schedules; ordered history and family notices persist with review notes redacted. | Administrative scheduling only; no service delivery or sacramental attestation. |
| 09 | Targeted announcement | Ministry audience follows actual roster additions; preview sees current consent; delivery rechecks revoked email consent; retries do not duplicate delivery; wrong ministry-leader audience denied; local member inbox/read marking works with audience fields redacted. | Every delivery is explicitly SIMULATED. No background scheduler or live transport verified. |
| 10 | Monthly council report | October report reconciles exact posted income/expense/net, retains fund/budget comparisons, excludes donor source fields; council projection uses donor-free aggregates; member report access denied. | Management report, not certified fund accounting. Audit existence privacy still fails independently, F4. |
| 11 | Approved profile correction | Member requests family phone correction without changing profile; self-review/unauthorized review denied; independent secretary approval applies change; intervening edit makes later approval stale and fails closed. | Fictional local actor separation, not production identity assurance. |
| 12 | Authorized OM Records reference | All non-priest roles, including administrator wildcard, denied authorization; priest links opaque ID; explicit family visibility and aliases work; other family excluded; duplicate ID denied; revocation removes family access. | External authorization is fictional attestation. Restricted reference operation existence leaks through administrator audit, F4. |

The October 2026 council report is derived from the shared seed: income **2,566,793 cents**, expense **705,000 cents**, net **1,861,793 cents**. No donor identifiers or source-linked contribution records appear in the council report result.

## Additional passing security, money and workflow controls

Foreign tenant context is rejected before **every registered domain action**, and every combined role projection rejects foreign parish scope. The API-shared `applyCommand` capability boundary rejects all **282 ungranted role/action combinations** across the nine demo roles before payload handling. Unknown/prototype action names are rejected. These are direct shared-command-boundary tests, not HTTP middleware execution.

Combined projections work for all nine roles, strip command receipts, return detached records, and preserve tenant scope. Parishioner giving is limited to the authoritative family, financial-admin entries and budgets are absent, assignment ownership and notification ownership are enforced, and permitted OM references omit private authorization reasons. Forged household contexts fail across People, Giving, Events, Orthodox, Workflows, and inbox commands.

Posted contribution and expense financial entries remain unchanged through reasoned void/correction commands. Voids append exact negative reversals and retain original sources. Contribution replacements remain recorded until a separate explicit posting. Expense execution requires independent approval and deduplicates source requests. Command receipt replay creates no extra revision/audit, changed payload/actor replay fails, stable simulation keys prevent duplicate gifts, and recurring period deduplication is independent of command IDs. Invalid sub-cent and overflow amounts are rejected. Financial calculations in test expectations use exact BigInt accumulation.

All **eleven reusable forms** pass isolated submit/assign/start-review/private-note/approve/complete tests with actual linked submission/run IDs, ordered history, notices, requester-visible projection, and private-note redaction: new-member, visitor, stewardship, volunteer, baptism-wedding, memorial, Sunday-school, facility-rental, maintenance, reimbursement, and event-registration. Form processing does not mutate owner domain collections. One additional handoff test approves volunteer intake, separately invokes the real `ministries.apply`, then completes intake with that actual application ID.

Facility/maintenance form tests supply explicitly labeled, in-memory catalog adapter fixtures derived from the original read-only catalog, including its `tenant_id` convention. They do not assert that `operations.syncCatalog`, runtime catalog refresh, or maintenance task persistence works.

## Concrete unresolved failures

### F1 — Person merge leaves an orphaned Events participant identity

**Failing test:** `integration requirement: approved person merge rewrites Events participantIds`.

Reproduction: add duplicate person `p0301` to `h009`; register that person for `e001`; approve `people.merge` from `p0301` into `p009`. The registration's scalar `personId` becomes `p009`, but its `participantIds` remains **`['p0301']`**, although `p0301` has been removed from People. Expected: `['p009']`.

The People reference rewrite at `src/chms/modules/people.ts` lines 163–178 handles arrays named `memberIds` or ending in `personIds`; Events stores actual attendees in `participantIds` at `events.ts` lines 196–203. Thus a successful approved merge can violate the previously valid connected graph and leave downstream attendee eligibility/capacity/check-in references inconsistent.

**Parent-owned repair:** use an explicit typed reference contract that includes attendee arrays, then revalidate participant uniqueness, party counts and business duplicates. Do not perform blind string substitution or silently change financial amounts. Keep this regression failing until the actual source repair passes it.

### F2 — Person merge leaves a stale Communications person audience

**Failing test:** `integration requirement: approved person merge rewrites Communications person audienceId`.

Reproduction: add duplicate `p0301`; compose a `direct` draft with `audienceKind: 'person'` and `audienceId: 'p0301'`; approve merge into `p009`. The message retains **`audienceId: 'p0301'`**. Expected: `p009`.

`audienceId` is a polymorphic reference, not a scalar ending `personId`, so the generic People rewrite misses it. Communications resolves person audiences through People in `communications.ts` lines 67–77. The final failing assertion occurs before the subsequent send step; a successful post-merge send is therefore **not** claimed. Source inspection shows that the stale audience would resolve to an unavailable person.

**Parent-owned repair:** rewrite only person-scoped audience references under an explicit schema-aware merge contract, preserving tag/ministry/household/external identifiers and consent. Add post-merge delivery and projection coverage.

### F3 — Ministries leaks a hidden private event ID through an assignment

**Failing test:** `privacy requirement: assignment projection does not expose hidden private event identity`.

Seeded assignment **`as013`** belongs to **`p055`**, ministry `m011`, and private Council planning retreat **`e009`**. A valid isolated parishioner context for `p055/h055` receives no `e009` in the Events projection, because the event permits council/priest and has no person/household/ministry invitation for that volunteer. Nevertheless, the Ministries projection returns `as013` with `eventId: 'e009'`, date and duty.

This is a cross-domain existence/reference leak, not exposure of the complete event record. The reproduction uses an isolated per-person parishioner context, not one of the browser's nine fixed role-preview identities. Ministries projection (`ministries.ts` lines 320–331) does not reconcile assignment access with Events invitation visibility.

**Parent-owned repair:** establish a coherent event-assignment visibility contract. Either deliberately authorize the assigned person/ministry under the private event's policy or omit/redact the protected reference and assignment information when calendar scope denies it. Do not broaden unrelated private event access just to make a join visible.

### F4 — Administrator audit reveals clergy-only reference operation existence

**Failing test:** `privacy requirement: administrator audit must not reveal existence of clergy-only reference operations`.

Reproduction: priest links a reference for `p010` with `visibleToFamily: false`. The administrator projection correctly excludes the restricted sacramental reference row, but includes the audit entry containing **`orthodox.linkReference`** and the returned local reference ID.

`core.ts` lines 84–88 permit administrator-wide audit access independent of the Orthodox priest-only row projection. The test establishes action/local-ID existence disclosure; it does **not** establish disclosure of the external identifier or authorization reason in the audit summary.

**Parent-owned repair:** apply sensitivity-aware audit projection for priest-only reference operations, including action/record-ID existence, rather than only filtering domain rows. Administrator wildcard must not bypass explicitly clergy-restricted confidentiality. Decide any required administrative audit exception explicitly and document it instead of implicitly claiming strict existence privacy.

### F5 — Seeded scheduled house blessing targets a deceased applicant

**Failing test:** `seed coherence requirement: open Orthodox requests have living parish-connected applicants`.

Shared People marks **`p129` deceased on August 12, 2026**. Orthodox seed retains **`wr-demo-002`**, type **`house_blessing`**, status **`scheduled`**, applicant **`p129/h009`**, scheduled for November 12, 2026.

Both IDs resolve, so a simple foreign-key check passes; lifecycle coherence does not. The actual Orthodox submit command rejects deceased applicants, and priest approval/rescheduling rechecks the applicant lifecycle, but the seed bypasses those creation/approval guards. The existing row appears as a current scheduled request for a person who cannot create the equivalent request.

**Parent-owned repair:** reconcile this fictional seed with a living authorized applicant in the intended household, or retain it as a properly cancelled/historical request with explanation. Respect People deceased finality; do not revive `p129` to satisfy the demonstration. This subtask did not change any seed.

## Remaining integration and production gaps

The parent must repair F1–F5 in its owned integration/source work, rerun this suite and the owner suites, and perform final HTTP/persistence/build/browser acceptance. This connected suite did not run the browser, inspect mobile/dark screenshots, write or migrate runtime JSON, exercise actual API middleware, or run original operations/IndexedDB preservation regressions. No full-project build/typecheck claim is made from the standalone connected test check.

CSV directory import/export is exercised; a vetted XLSX/XLS parser is still a reported owner integration gap and Excel worksheet workflows are not verified here. Financial reports remain zero-opening-balance cash-style management views rather than a double-entry or certified fund-accounting system. Statements are fictional acknowledgments, and financial evidence references are not uploaded attachments. Payments, recurring installments, invitations and communications are local simulations; due communications require explicit processing rather than an automatic scheduler.

Keycloak/OM production identity, OM Records ACL/external authorization checks, official sacramental data, authoritative Orthodox calendar calculation, live communication/payment providers, MyOM/Chat/File Manager/meetings/calendar connectors, and website publishing remain unverified or disconnected adapters. Passing simulated role checks does not establish production authentication or clergy provenance. Requests/forms remain intake and explicit handoffs, not automatic financial or ecclesiastical authorization.

**Final disposition:** the assembled graph is present and its primary twelve command workflows are executable in isolation, but it is **not ready for an unqualified integration acceptance claim** while five ordinary regressions remain failing.
