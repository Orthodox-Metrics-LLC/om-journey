# Connected domain verification — final local implementation

**OMJ-CHMS-FOUNDATION / OMJ-CHMS-001 · December 1, 2026**

The final complete service/regression gate at **2026-12-01T11:48:42-0500** passed **337 tests / 337 passes / zero failures, cancellations or skips**. Strict project typecheck, Vite build and the original Python fixture/file validator also passed. The machine-readable release-candidate gate is in `validation/chms-final-checks.json`; exact UTF-8 logs are included under `validation/final-evidence/`. This is local fictional-parish acceptance, not production certification.

The earlier 10:57 owner-only report, with 40 passes and five genuine failures, is preserved unchanged at [history/domain-verification-1057.md](history/domain-verification-1057.md). Its blocked status, missing Excel gap and absence of browser/HTTP/restart proof are historical, not the current disposition. The five findings were repaired in real source and remain ordinary passing regressions rather than skipped assertions.

## Current executable coverage

`pnpm test` explicitly runs **21 suites/files** with `--test-concurrency=1` across files. The original nine suites and all **77 original regression tests** remain; internal race/concurrency tests still run. Serial file execution avoids transient OneDrive dependency-file locks without removing concurrency assertions. The registered ChMS services, not replacement test modules, supply the shared graph.

Coverage includes eight owner domains, **45 connected tests**, **nine HTTP/security/concurrency/persistence tests**, **eight real Excel tests**, **23 People tests** and **six management-bridge tests**, together with original repository/access/money/document/A/B/C preservation. Browser mutations run through real UI controls and the API, not direct state edits; [workflow verification](workflow-verification.md) records that separate evidence and its restart check.

The clean seed has 300 people, 120 households, 12 ministries, 60 volunteer memberships and 25 events; 3,627 contributions and 3,639 financial entries cover November 2025–October 2026. There are 24 giving batches, 72 budgets, 18 recurring plans, eleven reusable forms and 33 owned shared collections. Eight domains expose 75 actions; the safe operational catalog action makes **76** in the integrated registry. People, authentication principals and parish membership remain distinct.

## F1–F5 disposition

**F1 — Events participant merge references: FIXED.** Approved People merges rewrite actual `participantIds` along with scalar person references and documented arrays. Cross-domain participant identity no longer points at a removed source. Posted amounts and separate business transactions are not combined. Freeform `customFields` are excluded from recursive reference substitution.

**F2 — Person-scoped Communications audiences: FIXED.** Only `audienceKind === 'person'` rewrites `audienceId`; household/ministry/tag/external audience identities retain their meaning. Consent and downstream delivery checks remain independent of merge approval.

**F3 — Hidden private event assignments: FIXED.** Ministry projection omits assignments when the same user's Events visibility denies the linked event. Own-response handlers reject guessed hidden-event assignments; the fix does not broaden unrelated event access.

**F4 — Clergy reference existence in shared audit: FIXED.** All non-priest projections, including administrator, suppress protected sacramental-reference link/revoke action existence and returned local IDs. Priest authorization remains explicit even under administrator wildcard grants. Family-visible references are separately authorized and field-limited.

**F5 — Deceased house-blessing applicant: FIXED.** The fictional scheduled `wr-demo-002` uses living `p009/h009`, not deceased `p129`. People deceased finality is unchanged; deceased applicants/donors and ineligible event participants remain rejected. Household `h009` has two eligible living attendees, not three.

## Additional final integration regressions

Treasury can record a first-time private living adult gift and select any household using strict contact/name/ID summaries, without unrelated household addresses/member lists, private status/birth/history/custom fields or raw minor profiles. The test asserts all 120 household choices and 119 strict minimal non-own summaries; child/private profile restrictions are still enforced.

Real `.xlsx` IO uses pinned ExcelJS 4.4.0, lazy document-workbook loading, bounded preflight, worksheet selection, mapped review and explicit commit. Optional empty mapping is ignored rather than falling back to a same-named source column; the file input resets after capture so the same workbook can be re-uploaded for duplicate review. Exported bytes are reopened as an actual workbook in tests/browser acceptance. Legacy `.xls` requires conversion. See [Excel adapter](excel-adapter.md) for security limits.

Current synchronized operational catalog fields convert original `tenant_id` / `facility_id` for event validation. New/current resources book successfully; stale seed IDs are not revived after sync; inactive resources are rejected. The synchronization handler independently requires `operations.manage`, and rejects foreign parish scope. Private financial/contact/file fields are not copied.

The management bridge consumes actual posted/date/signed amount fields. A real simulated gift remains unposted until `giving.post`; void appends an exact negative reversal while retaining its original posted row. The read bridge includes both signed entries, preserves the net and original operations bytes, suppresses configured legacy mirrors, and fails closed on foreign parish context. BigInt-backed aggregate helpers preserve safe exact cents and reject overflow.

## HTTP and persistence boundaries

The same-origin local middleware validates demo role/tenant, action registration, JSON/body/origin bounds and domain ownership. Shared command execution clones before applying, binds retries to actor/action/payload, validates stable identities and returns authorized projections, never command receipts. Serialized atomic JSON commits and bounded Windows EPERM/EACCES/EBUSY rename retries do not unlink committed state. Structural corruption fails closed rather than silently reseeding. Tests use temporary storage, not the main `.data` runtime.

Browser evidence verifies all twelve required UI journeys, responsive/roles/routes and an isolated process restart. The additional reusable-form UI path uses real submission/assignment/review/private notes, an explicit ministry application and related-record completion; intake approval does not approve the roster automatically. See the final machine-readable browser report for its exact current result.

## Preservation and honest limits

Original October remains $32,410.00 income / $18,735.00 expense / $13,675.00 net; original November starts $3,200.00 / $200.00 / $3,000.00. Only explicit original B posting adds $650 expense, yielding November $850 expense / $2,350 net. New management views do not rewrite either baseline. The original validator passes 2,433 checks and verifies all twelve real sample-file byte/hash entries.

Passing local simulations does not establish Keycloak identity, production multi-tenancy, provider delivery/payment, external OM Records authorization, official sacramental records, authoritative Orthodox calendar, a full GL, cloud hosting or live file-service integration. [Production gaps](production-readiness.md) remain required work. No production deployment, live parish connection, runtime reset or Cemetery change was performed.

**Final browser disposition:** all fifteen checks PASS, all twelve required UI workflows PASS, zero page errors, nine roles/21 routes/three viewport widths and actual disk restart revision 50 with 22 records. Exact current evidence is in workflow-verification.md and validation/browser-artifacts/browser-verification.json.

**Source handoff:** complete ZIP CRC and all payload byte/SHA-256 comparisons pass. An extracted isolated source copy also passes typecheck/build using the existing pinned dependencies (not a fresh install); exact logs are in validation/final-evidence/. Original public assets, hidden Figma source metadata, entrypoints, lockfile and all new/original code/docs/tests are included. Live stores/dependencies/builds are excluded.
