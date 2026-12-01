# OM Journey preservation report

**Inspection:** December 1, 2026, approximately 10:05–10:08 EST.  
**Project:** `C:\Users\npars\OneDrive\Documents\manus-latest\.work\om-journey\source`  
**Authority:** latest `plan.md`, OMJ-CHMS-001 / OMJ-CHMS-FOUNDATION.  
**Method:** read application source, focused guidelines, data contracts, validation scripts and historical evidence; inspect the supplied ZIP; compare selected file hashes; derive seed totals with BigInt cents; verify the 12 original bundled files against their manifest. No application source, Git state, runtime data, browser storage, infrastructure or running services were changed. This report is the only project file written by this inspection.

## 1. Scope and interpretation

This is the existing React/Vite plain-local Windows application, not a managed webdev project. `AGENTS.md` describes the inherited Figma Make scaffold, and the older guidelines describe the original seven business modules plus Overview. Their historical limits on people, budgets, approvals, recurring activity and accounting expansion are **superseded by the authorized December 1 `plan.md`**. Their established money, evidence, lifecycle, identity, access, component and persistence contracts remain preservation requirements unless explicitly replaced by an approved adapter.

The original application is a useful working operations demo, not broad CRUD or a complete ChMS. Original routes, role preview and bounded A/B/C workflows must remain available while the new shell/API is integrated. New domain modules were being developed concurrently during this inspection; statements about their absence below describe this inspection cutoff, not their eventual implementation status. The parent integration must update implementation and verification documents after final tests.

The report distinguishes **implemented source behavior**, **partial foundations or planned contracts**, and **missing/integration-gap capabilities**. A capability in a role catalog, a disabled button, a declarative workflow, a historical evidence file, or a successful old build does not establish current functional completion.

## 2. Backup and preservation checkpoint

The specified archive exists at:

`C:\Users\npars\OneDrive\Documents\manus-latest\.work\om-journey\backups\before-chms-20261201-0956.zip`

Its observed size is **1,035,852 bytes**, last-write time **December 1, 2026, 09:57:04 local**, with **98 ZIP entries**. SHA-256:

`30120b5130e00a91e5427e588b21cd40d313b9f975f64bcfa83c592c0a48fc63`

At approximately 10:07, these 15 preservation-critical current files matched their archive bytes: `src/App.tsx`; `src/data/repository.ts`; `src/domain/types.ts`, `money.ts`, `rules.ts`, `selectors.ts`, `financial-report.ts`; `src/auth/access.ts`, `role-policy.ts`, `demo-access.seed.ts`; `src/data/browser-crypto.ts`; `src/components/omj.tsx`; `data/seed.json`, `document-files.json`, `database-field-map.json`. This is a selected byte-comparison checkpoint, not a claim that every file has been compared or that later integration edits remain identical.

**Recovery limitation:** the ZIP contains original `src/`, `data/`, focused `guidelines/`, workflow content, design contracts/tokens, validation/evidence files, project package/lock/configuration and implementation status. It does **not** contain `public/`, `index.html`, `AGENTS.md`, the latest `plan.md`, dependencies, build output, or the new ChMS files. The embedded `data/document-bytes.json` preserves the original 12 sample files, but the runtime reads manifest `public_url` paths and cannot directly run from that embedded file. The two Pass 2 PDF assets under `public/pass2/` are also omitted from the ZIP. Do not treat this archive alone as a complete runnable-project restore. Preserve the current `public/` assets and entrypoint in the final source handoff or an additional authorized complete archive; do not regenerate evidence casually.

The ZIP is a **source checkpoint**, not an export of the user's live IndexedDB changes/uploaded blobs or the forthcoming `.data/chms-demo.json`. Those have separate persistence and recovery requirements. No restore, reset or live-data export was performed here.

## 3. Actual original capability inventory

| Area | Implemented/reusable now | Partial or missing relative to broad product scope |
| --- | --- | --- |
| Shell and navigation | Eight primary routes: `/overview`, `/assets`, `/income-expenses`, `/facilities`, `/maintenance`, `/vendors`, `/reports`, `/documents`; detail routes; `/reports/print`; access settings/explanations and A/B/C guide routes. Root redirects to Overview. History indices, scroll restoration, Back/Forward handling and `omj:before-route` / `omj:route-pushed` events support draft-aware navigation. Compact sidebar drawer and persona dialog have keyboard/focus behavior. | The inspected entrypoint still mounts original `App`; expanded ChMS navigation and dark-mode integration were not present at the cutoff. Broad query-string routing is not a generic router contract; report drilldown currently persists filters before navigating. |
| Overview | Role-specific operational/financial summaries derived from the projected records and selectors; assigned-work view for maintenance; selected-month financial totals; attention links. | Not a ChMS dashboard, people/giving dashboard, pastoral dashboard or portal. |
| Assets & Inventory | Active register, metrics, linked details/files/facility, `createAsset`, `updateAssetCondition`, warranty storage and linked repair-task creation. General creation input is typed/validated; the UI is intentionally projector-prefilled and the condition/task affordances are bounded to the guide asset. | No broad asset-edit form, move, retire/dispose, bulk import/export or inventory management workflow. Policy grants for these actions are not implementations. |
| Facilities | Five connected facility cards/details; derived asset, open-work, document counts; active assets and authorized financial activity; file preview. | Add facility is disabled; no create/edit/deactivate commands in `JourneyRepository`, reservation engine, rental workflow or general facility tabs. The dependency validator exists for future commands. |
| Maintenance | Register/derived metrics and operational detail links; bounded task-501 completion; projector task creation/assignment; assigned-only progress/note/completion command; draft/route/person/generation guards. | New task is disabled outside the projector flow. No general task create/edit/reassign/reopen/cancel UI or command suite. `taskExpenses` is reusable domain logic, but the current task detail is not a generalized related-expense totals/history panel. |
| Vendors | Active/history counts, list/detail, task/evidence links, authorized financial activity; inactive history retained. | Add vendor is disabled; no create/edit/deactivate service commands or generalized vendor exports. |
| Income & Expenses | Exact-money posted-entry creation, selected month, search/type/category/status filters, details/evidence links, reasoned void confirmation and retained void history. Scenario B explicitly posts one paid expense from its saved invoice. | No complete replacement/correction-chain registry, retained-byte copy workflow, generic invoice posting, budget/fund administration, reimbursements, purchase approvals, payment processing or donor statements. These new ChMS functions must not rewrite historical fixtures. |
| Documents | Real supported-file upload; actual Blob storage; metadata, SHA-256 and unique opaque storage keys; reviewed audience sidecar; authorized lists/downloads/previews; atomic metadata/file persistence and guarded retrieval. | No general metadata editing, replacement/versioning, classification changes or removal UI/commands. Policy validators for update/remove are infrastructure, not completed document CRUD. Generic document detail currently uses finance-specific wording even for operational files. Public sample URLs are not confidential storage. |
| Reports | Current financial query model, expense category table/chart, ledger drilldown, live 11-column CSV, printable HTML, export/print receipts; financial read-only Leadership access. Operations/Viewer receive operational links rather than misleading zero-dollar finance reports. | Operational reports are links to existing registers, not a full operational export engine. No accounting integration, complete fund accounting, council budget report or generalized reporting engine in the original app. |
| Access | Six fictional presets, per-tab principal preview, My access/Compare roles, administrator Team & access, role impact review, optimistic authorization revision, last-active-administrator gate and access-change audit events. Commands recheck current authority inside serialized commits; durable reset/membership broadcasts invalidate views. | No production login, real invitation delivery, external Keycloak identity mapping or person/household directory. Original preset display profiles are not a parishioner domain and must not become its canonical identity records. |
| Guidance | Concrete A/B/C guide pages, persisted created-ID bindings and report receipts; separate role-access exploration guide. | Not the full 23-step declarative engine: some rendered-navigation steps remain `done: false` or inferred from saved IDs; some handoff/review steps reuse existence checks. Full flow-instance/pause/restart/evidence reconciliation remains a planned contract. |

`src/main.tsx`, `src/App.tsx`, `JourneyRepository` and the rendered routes establish this inventory; it is not inferred solely from the old implementation-status wording.

## 4. Reusable domain, money and time contracts

`src/domain/types.ts` declares eight readonly original collections: tenants, facilities, assets, vendors, financial categories, maintenance tasks, transactions and documents. At inspection the seed contains **1 tenant, 5 facilities, 12 assets, 8 vendors, 9 categories, 12 tasks, 31 transactions and 12 documents**. There are 30 posted transactions and one void history entry. Original seven-month activity covers May–November 2026; May–September are explicitly labeled illustrative aggregate rows, not individual contribution history.

IDs and foreign keys are **strings**, including IDs beyond the safe JavaScript Number range. Repository numeric allocation uses BigInt and returns decimal strings. Tenant context is fixed to fictional St. Mark Parish, tenant `"1"`, external key `demo-st-mark`; forms do not choose tenant ownership. Do not coerce original IDs to numeric ChMS IDs or replace stable facility/asset/vendor IDs with copied names.

Money records store positive unsigned decimal-string magnitudes, with direction separate. `decimalToCents` accepts at most two fractional digits and rejects signs, exponent notation, rounding and overflow. `sumCents` accumulates via BigInt and rejects aggregate overflow; `centsToDecimal` and `formatUsdCents` preserve exact cents, including negative derived net totals. `financialTotals` enforces same-currency posted totals; void rows remain inspectable but never contribute. Net activity is **income minus expenses**, not a bank balance or proof of full general-ledger accounting. Asset acquisition values do not auto-create expenses; quantity is a separate nonnegative decimal string with units.

The following were **recomputed from the current seed using BigInt cents**, not read from hardcoded display totals:

| Month | Posted rows | Income cents | Expense cents | Net cents |
| --- | ---: | ---: | ---: | ---: |
| 2026-05 | 2 | 2,050,000 | 1,420,000 | 630,000 |
| 2026-06 | 2 | 2,420,000 | 1,560,000 | 860,000 |
| 2026-07 | 2 | 2,210,000 | 1,470,000 | 740,000 |
| 2026-08 | 2 | 2,630,000 | 1,810,000 | 820,000 |
| 2026-09 | 2 | 2,860,000 | 1,620,000 | 1,240,000 |
| 2026-10 | 18 | **3,241,000** | **1,873,500** | **1,367,500** |
| 2026-11 | 2 | **320,000** | **20,000** | **300,000** |

Baseline October is therefore $32,410.00 income / $18,735.00 expenses / $13,675.00 net; November before B is $3,200.00 / $200.00 / $3,000.00. These are clean-seed assertions, not totals to force after user edits.

Lifecycle enums remain distinct: facility/vendor active/inactive; asset active/retired/disposed and good/fair/poor/needs_repair; task open/in_progress/completed/cancelled; transaction posted/void; document nullable deletion timestamp. Overdue and needs-attention are derived, not stored statuses. Validators check tenant-owned references, uniqueness of inventory codes, active new associations and task/facility consistency. Completed history can retain original locations; reopening must reconcile current dependencies.

Business dates are `YYYY-MM-DD`, months `YYYY-MM`, timestamps explicit UTC. Reuse `src/domain/dates.ts` rather than local-Date conversions. The injected original clock is `2026-11-04T15:00:00Z`, business date November 4, 2026, `America/New_York`; operational week is November 2–8. The financial month starts at October and is shared, while register/report filters are per principal.

## 5. Posted corrections and evidence integrity

The exposed original financial mutations are **add posted entry** and **void existing entry**, not arbitrary PATCH. `validateTransaction(previous)` protects the original monetary/date/direction/category/currency/facility/vendor core fields. Voiding requires a reason and UTC timestamp, retains the entry and associations, and cannot be reversed into posted state; original void metadata cannot be overwritten. A future adapter must also preserve original audit and other posted fields, rather than treating every field not explicitly enumerated by that validator as editable.

The prescribed correction approach in `guidelines/domain.md` is void plus explicit replacement, retained-byte copy using a new globally unique storage key, and an idempotent replacement registry keyed by the voided transaction. **That complete correction registry/chain command is not implemented in the inspected repository.** Do not represent an add/void demonstration as a tested full correction workflow. New financial administration can reuse the invariants, but must explicitly implement and test any replacement or posting adapter.

Transactions deliberately have **no `task_id` or `asset_id`**. Documents bridge task/asset context to a transaction. `taskExpenses` deduplicates linked transaction IDs and includes soft-deleted evidence when retaining historical relationships; only posted expenses contribute. Deleting evidence must not undo or hide a real expense. Once a document has a transaction link, its transaction/task binding, storage key, digest and byte size are protected against replacement through the validator.

Original uploads support PDF, PNG, JPEG, TXT and CSV up to 5 MB. `storeDocument` computes the digest before committing, then validates authority, links, metadata and effective audience against fresh state. Durable writes put metadata, classification, bindings and actual bytes in one IndexedDB transaction; failures do not create a false saved document. `getDocumentFile` authorizes the request, checks byte count and actual SHA-256, then reloads/rechecks authority and storage/digest identity after hashing before returning bytes.

`src/data/browser-crypto.ts` preserves integrity on plain HTTP LAN origins: native SHA-256 when available, bundled `@noble/hashes` otherwise; native failures propagate. UUIDs use native UUID or secure `getRandomValues`, never `Math.random`.

**Executed inspection check:** all **12/12 original `public/documents/` file byte counts and SHA-256 values matched `data/document-files.json`**. This does not verify user-uploaded live blobs or execute upload/retrieval workflows. The A warranty and B invoice constants and tests were inspected: warranty **64,937 bytes**, SHA-256 `28d3b2e077a064e13c4d420c77227b021b1fcbc75a72f666b13d72dfc1982eb5`; November invoice **65,059 bytes**, SHA-256 `56086455a1e94d78c25ee1f55db4fd4343f1f7ab3766f1949df5351e7840228f`.

## 6. Repository and projection boundaries

Preserve database name `om-journey-demo-v1`, IndexedDB version 1, `state`/`files` stores, state key `current`, current application state schema 3 and legacy schema migration behavior. The repository clones snapshots, reloads current committed state before mutation, allocates IDs inside the same commit and updates the rendering cache only after commit. Initialization rechecks storage so delayed seeding cannot overwrite a concurrent write. Invalid/newer stored state raises a recoverable error rather than destructive reseeding. No automatic reset is appropriate during ChMS integration.

Durable reset first validates replacement fixture bytes, atomically replaces only this demo namespace, emits a new generation and leaves unrelated origin storage intact. Session fallback is explicitly nonpersistent and uses serialized in-memory state/files; it must not claim reload survival or cross-tab durability. The original reset does not reset the separate new ChMS JSON store: any combined reset must be an explicit, clearly scoped product decision.

The six original memberships are:

| Principal | Fictional profile | Preserved preset |
| --- | --- | --- |
| `9001` | Alex Morgan | Parish Administrator |
| `9002` | Jordan Ellis | Operations Coordinator |
| `9003` | Sam Rivera | Maintenance Team |
| `demo:leadership` | Fr. Nicholas Petrou | Parish Leadership |
| `demo:treasurer` | Maria Georgiou | Treasurer |
| `demo:viewer` | Elena Davis | Read-only Viewer |

`src/auth/role-policy.ts` is the original single capability catalog (`omj-rbac-1`). Unknown actions, invalid versions/revisions, suspended tenant, unknown/revoked/duplicate memberships and tenant mismatches fail closed. Capability availability is not record authorization. Assigned maintenance can act only on its tasks and direct linked context; arbitrary work payload fields are rejected. Membership changes protect the last active administrator and compare the editor's expected authorization revision inside the serialized commit.

`projectRecords` constructs explicit allowlisted field projections. Nonfinancial roles receive no ledger/category rows or finance totals. Viewer/Maintenance omit acquisition values; Operations retains asset valuation but not ledger access. Reviewed operational narratives remove known payment-history text for nonfinance readers; unreviewed changed narrative bases stay hidden while separately committed work notes remain usable. Document storage locators and digests are not sent in normal record projections.

Document audiences are `parish_operations`, `operations_management`, `finance`, `administrators`, hash-bound to a reviewed sidecar classification. Missing, unknown or duplicate classification denies read. Transaction-backed files are finance-scoped regardless of a broader submitted label. Every populated parent must be readable, including assigned-task alignment for Maintenance. Preserve neutral unavailable-record responses without leaking hidden names, filenames, amounts or relationship counts.

**Limits:** this is client-side fictional role preview, not production authentication. Original `projectRecords` assumes the repository's validated single-tenant graph; it must not be used unchanged on an unrestricted multi-tenant dataset. The React demo context still retains raw repository/authorization access for the preview/settings machinery. Public fixture URLs remain public. Any new API must provide its own trusted tenant/ownership checks and safe response projection; a role header alone is not an upstream principal.

Some original workflow retry shortcuts (`createAsset`, `createMaintenanceTask`, `addProjectorWarranty`) can return an existing bound object before their normal authorization gate. Normal UI controls constrain access, but a trusted adapter must not expose those shortcuts without a fresh capability/record check. This is a preservation/integration risk to test, not a production-security claim.

## 7. Preserve the concrete A/B/C workflows

### A — Register a parish asset

Jordan creates `Parish Hall projector`, `ELE-020`, Electronics, facility `102`, quantity `1.00 each`, good/active; receives the persisted asset ID; stores the genuine warranty against that same asset; finds it through Parish Hall; explicitly marks `needs_repair`; creates a task linked to its asset/facility and assigns Sam `9003`. Sam uses narrow assigned-work updates; Elena reviews without management access. A creates **no transaction** and completing repair does **not** automatically change asset condition back to good. Bindings are `view.guide.operations: { assetId?, warrantyId?, taskId? }`.

Historical clean-seed evidence records asset `213`, warranty `713`, task `513`; those are illustrative returned IDs, not constants to force in a new run. Resume must use recorded IDs and reject/resume duplicate inventory code rather than manufacture another projector.

### B — Complete maintenance and record a paid expense

Preserve November task `501`, facility `102`, asset `206`, vendor `301`. Completing task 501 uses the demo clock and creates no ledger entry. Maria then explicitly attaches a new finance-only invoice with `transaction_id: null`; an invoice is not a payment. After explicit already-paid confirmation, `postInvoiceExpense` atomically adds one `650.00` November expense, category `407`, reference `GS-HVAC-1104`, and links the same document to the returned transaction and `maintenanceExpense` receipt. An already-linked posted invoice resolves its same transaction; retry/concurrent submissions must not duplicate money or evidence, and a voided linked expense cannot be silently reposted.

Clean-seed expected post-B November is **320,000 income cents / 85,000 expense cents / 235,000 net cents**, three posted rows. Historical isolated runs returned invoice `713`, expense `632`, retry `632`; A then B can return different document IDs. October must remain unchanged. In particular preserve October document **706**, task **509**, transaction **617**, `650.00` on **2026-10-22**, reference **GS-HVAC-1022**. Leadership can review financial evidence; Jordan/Sam/Elena remain denied finance details. Bindings are `view.guide.maintenanceExpense: { invoiceId?, expenseId? }`.

### C — Review monthly parish activity

Maria selects October, reviews full totals, drills Maintenance to entries **617/614/613** totaling **625,000 cents**, follows entry 617 → invoice 706 → completed task 509, restores the full query, exports current CSV and opens the matching printable summary. Leadership can browse/filter/export/print but cannot write finances. Operations/Viewer have operational-only reports; Sam has no global Reports route.

`buildFinancialReport` and `financialReportCsv` share normalized filters, same-tenant rows, exact cents and deterministic descending date/lossless numeric-ID ordering. The live export is 11 columns (ID, date, direction, category, description, facility, vendor, reference, amount, currency, status), safely quoted and formula-neutralized. The static bundled October CSV has nine expense rows and is **not** the required full live 18-row activity export. Void-only history contains no posted totals.

CSV/print receipts preserve actor, selected IDs/count, period, filters, exact totals and revision; CSV additionally records real byte length and filename. These are sidecar preferences/evidence, not ninth domain tables. A generated Blob/download initiation is not proof of OS save, and rendered printable HTML/window.print invocation is not proof that a PDF was saved. The original guide checks some receipt existence rather than every declarative condition, so preserve useful output without claiming a complete generic walkthrough engine.

## 8. ChMS foundation and missing expansion capabilities at the cutoff

The inspected new `src/chms/core.ts`, `api.tsx`, `ui.tsx`, and newly appearing `server/chms-api.ts` are **in-progress expansion foundations**, not part of the byte-matched original backup. They define 33 extensible collection envelopes, nine new demo roles, tenant/context helpers, cloned command execution, actor/action/payload-bound idempotency receipts, audit entries, domain-module seed/command/projection interfaces, a React `/api/chms/state` and `/api/chms/command` provider, shared OM UI wrappers, and a local JSON service implementation with serialized writes, temporary-file rename and previous-state backup.

At approximately 10:08 the original entrypoint still mounted `App`; `src/chms/ChmsApp.tsx`, `src/chms/chms.css` and `src/chms/modules/` were not present, and the inspected Vite configuration did not yet mount the ChMS plugin. The new server imports a registry which was not part of the inspected initial file inventory. Therefore the existence of provider/service code does not establish a connected, running expanded application or persisted parish graph.

Relative to `plan.md`, the following were **not demonstrated as connected functional capabilities by this inspection**: 300 people / 120 households with relationships and membership history; mapped CSV/Excel import, duplicate reconciliation and approved merges; 12-month donor giving, batches, campaigns, pledges, statements and recurring simulation; financial administration/budgets/fund management; ministry rosters/applications/availability/substitutes/attendance; events/registration/waitlists/reservations/conflicts; consent-aware targeted communications/delivery history; Orthodox requests/clergy approvals/authorized OM Records references; parishioner family/self-service workspace; reusable forms and workflow transitions; the twelve new connected workflows; dark-mode and compact-layout verification. This is an integration checkpoint, not an assertion that parallel implementation will leave them missing.

Foundation review points for the integrator: module fields currently use extensible `any` envelopes and require explicit per-domain validation/projection; new role-to-person/household context is synthetic and must resolve the common graph, not invent disconnected identities; command-return extras need the same privacy scrutiny as state projections. The new administrator wildcard is not itself a clergy-only restriction—ecclesiastical commands must explicitly enforce priest/clergy even when action discovery hides them. New money display/CSV helpers are weaker duplicates of mature original helpers; retain exact cents/overflow handling and spreadsheet text protection at each export boundary. Local JSON serialization is per service instance, not a demonstrated multiprocess locking/backup system; use isolated test paths and do not initialize/reset the user's runtime file for testing.

Per the authorized plan, ordinary parishioners receive no original administrative/operations/finance-admin grant by default. Keep people, authentication principals and parish memberships distinct; preserve the original six memberships via deliberate adapter mapping, not automatic role-name equivalence. Keep OM Records authoritative for sacramental records; Journey stores only authorized identifiers/requests. Keycloak and OM communication services, MyOM/Chat/File Manager/Parish Meetings/Parish Calendar, OMAI, Workshop, Cemetery, Pastoral Care and OMBrain remain verified/configured-adapter gaps, not invented live endpoints. Payments and message delivery are labeled simulations. Contribution posting requires a deliberate approved/idempotent bridge or separate labeled projection; no hidden duplicate posting into original history. Management fund/budget summaries are not full GL/fund-accounting claims.

## 9. Existing validation scripts and evidence discipline

`package.json` currently lists `pnpm run typecheck` (`tsc --noEmit`), `pnpm run build` (`vite build`), `pnpm test`, and `pnpm run validate:data` (`python3 validation/validate_seed.py --require-files`). Its inspected test command explicitly lists the **nine original suites**, not all future ChMS tests:

| Existing suite | Inspected contract coverage |
| --- | --- |
| `domain.test.ts` | Exact money/overflow, seed filters and voids, dates/timezones, task transitions, duplicate/deleted evidence, inventory/lifecycle/tenant checks. |
| `repository.test.ts` | Concurrent lossless IDs, fresh-state merging, delayed seeding, synchronous/asynchronous rollback, reset preparation and unrelated-database preservation, session bytes, malformed state and stale authorization during hashing. |
| `role-policy.test.ts` | Six presets, fail-closed metadata/memberships, tenant and assigned-parent scopes, document classification/history/mutations, narrow work payload and last-administrator rules. |
| `access-integration.test.ts` | Safe projections, hidden-field omission, original role-change independence from records/totals, assigned work, access races, reviewed narratives and actor-bound Maria guide credit. |
| `rbac-release-regressions.test.ts` | Same-length blob tampering, missing current-schema authorization, effective finance audience and payment-history redaction. |
| `pass2-operations.test.ts` | A linked returned records/real warranty/no finance, unauthorized direct management and bad-byte rollback. |
| `scenario-b-operations.test.ts` | B exact invoice/posting/totals, concurrent retry, finance denial, byte/transaction rollback, stale membership and A+B composition. |
| `scenario-c-reports.test.ts` | Exact October/Maintenance/void models, lossless sorting, CSV quoting/formula handling, authorized export/print receipts without business mutation. |
| `browser-crypto.test.ts` | Native/fallback SHA-256 vectors/failures, secure UUIDs, HTTP-compatible durable documents and same-length fixture/stored-byte tampering. |

The seed validator checks original exact counts, links, date/money/lifecycle semantics, mapping, real/embedded document bytes and static CSV, plus bounded regression scenarios. It intentionally enforces the original eight collections and original fixture counts. Preserve this unchanged baseline; do not add the new ChMS graph to `data/seed.json` or relax its assertions merely to pass expansion testing.

Additional original scripts include the independent B evidence verifier, C downloaded-CSV verifier, B capture/recapture harnesses and B/C browser runners. Browser scripts assume `/usr/bin/chromium` and particular isolated local origins; they are not directly portable Windows end-to-end runners. Capture/recapture scripts write evidence outputs and must use intentional isolated storage/profiles. Any new API tests must pass a temporary storage path/modules rather than mutate `.data/chms-demo.json`.

Historical `implementation-status.json` records original local December 1 verification of **77 tests / 0 failures**, **2,433 seed checks / 0 failures / 12 verified files**, typecheck/build and repaired HTTP-LAN startup. Earlier records include A/B/C local Chromium/independent verifier results and unresolved hosted-Make checks. These are **inherited recorded evidence, not tests re-executed by this inspection**; their differing older counts/statuses are historical checkpoints, not a unified current expansion gate.

**Executed here:** read-only source/archive inventory, the selected 15-file backup comparison, exact seed-count/month-total calculation and 12-file manifest byte/hash comparison. **Not executed here:** typecheck, build, unit/repository suites, full seed validator, browser workflows, ChMS API tests, persistence restarts, dark-mode/390px review, or any of the twelve expansion workflows. No future expansion test is marked passed.

## 10. Integration acceptance and remaining risks

The parent should preserve the original repository namespace/fixtures and component identity; connect the new shell to original routes without losing draft guards, Back/Forward, per-tab role preview, selected month or file-byte retrieval. Keep the new typed tenant service and graph separate from original immutable history, with explicit stable-ID bridges and safe own/household projections. Reuse the mature money/date/report/evidence contracts rather than copied page-local arithmetic or datasets.

Final acceptance must exercise the unchanged original suites and A/B/C preservation together with isolated new API/domain tests and the twelve connected workflows; verify actual committed IDs, retries, tenant/role/ownership denial, clergy-only transitions, financial correction history, document integrity, service restart persistence, current-query exports, dark mode and compact layouts. Extend test discovery or invoke new suites explicitly: the original `pnpm test` list alone cannot prove ChMS acceptance.

Priority risks are incomplete runnable backup coverage; accidentally resetting/migrating live original storage; duplicate contribution/expense posting; alias/ID/currency coercion; treating policy grants as completed features; insufficient projections or role adapters; early retry authorization; guide-completion overclaims; unsupported production integration claims; and attributing inherited tests to newly integrated code. Resolve and document concrete results rather than turning those gaps into nominal passes.

## Source index

Primary evidence: `AGENTS.md`; latest `plan.md`; `src/main.tsx`; `src/App.tsx`; `src/data/repository.ts`, `browser-crypto.ts`; `src/domain/types.ts`, `money.ts`, `rules.ts`, `selectors.ts`, `financial-report.ts`; `src/auth/access.ts`, `role-policy.ts`, `demo-access.seed.ts`; `src/components/omj.tsx`; focused `guidelines/Guidelines.md`, `setup.md`, `domain.md`, `access.md`, `components.md`, `styles.md`, `workflows.md`, `acceptance.md`; `content/guided-workflows.json`; `data/seed.json`, `document-files.json`, `database-field-map.json`; `package.json`; existing validation suite/script sources; `implementation-status.json`; in-progress `src/chms/core.ts`, `api.tsx`, `ui.tsx` and `server/chms-api.ts`; supplied ZIP entry/hash inspection.

## 11. Post-integration preservation evidence — December 1, 2026

The earlier sections remain an explicitly dated inspection record. Final integration keeps the original App/repository/auth/domain/component implementation, IndexedDB namespace/version/schema, original data/seed.json and public sample assets; it adds ChMS routing, safe catalog/read-finance bridges and responsive/theme styles without replacing operations. All original eight primary routes and four guide routes are covered by current browser navigation acceptance, alongside the new workspaces. This route coverage is not a new broad-CRUD implementation claim.

The final complete test command includes all nine original suites and 77 original regression tests within 337 total passing tests, including original A/B/C exact totals, real warranty/invoice integrity, retry/rollback, access and receipt contracts. The unchanged Python fixture validator passes 2,433 checks and all twelve real sample-file byte/hash checks. Original October and clean-November baselines remain as recorded above; the connected finance panel is a read-only joined projection, not a reposting adapter.

Real .xlsx, cross-domain merge references, hidden-event assignment scope, non-priest sacramental audit privacy, living house-blessing applicant, treasury donor-summary bounds, API persistence and twelve actual browser workflows are verified separately in current reports. Test mutation uses isolated temporary JSON and a fresh loopback browser origin; the user's main LAN runtime and IndexedDB were not reset or migrated. Light/dark desktop/tablet/mobile layouts and nine roles remain part of that separate browser evidence.

The final complete source handoff includes public/, index.html, AGENTS.md, plan.md, hidden .figma metadata, lockfile, all original/new source, server, fixtures, docs and validation. It closes the early checkpoint's missing-source packaging gap, not the separate live-data backup gap. Dependencies, build output, runtime JSON, user IndexedDB/uploads and stale failed browser captures are excluded. Package integrity is verified against a SHA-256 payload manifest and CRCs. Original complete input archive and the early checkpoint remain retained; no broad source or runtime restore was performed.

Production identity/shared database/private files, broad original disabled CRUD, old hosted-Make verification and the declared OM/provider/calendar/accounting boundaries are not converted into nominal passes. See the current feature matrix and production gap assessment.

**Final selected-byte comparison:** all fourteen preserved original contract/fixture/component/crypto files in the fifteen-file checkpoint set remain byte-identical. src/App.tsx intentionally differs because it is the integrated shell. Full SHA-256 pairs are in validation/final-evidence/preservation-byte-check.json; this is not a whole-source identity claim.
