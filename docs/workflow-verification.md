# Completed workflow verification

**OMJ-CHMS-FOUNDATION / OMJ-CHMS-001 · December 1, 2026**

Final browser acceptance at **2026-12-01T16:51:16.935Z**: **15 checks passed, zero failed, complete true, zero page JavaScript errors**. All twelve requested journeys passed through actual React controls and `/api/chms/command`, plus a reusable-form staff/owner handoff, responsive/role/route checks and disk restart.

The runner starts a separate Vite process at `http://127.0.0.1:5189`, uses installed Chrome in a fresh browser context and a unique temporary `OM_CHMS_STORAGE_PATH`, and stops its own process in finally. It does not reset or mutate the main LAN preview's browser IndexedDB or ChMS JSON. API state reads are used only for assertions; mutations happen through the UI. Fictional demo roles are not production authentication.

Machine-readable evidence: [browser-verification.json](../validation/browser-artifacts/browser-verification.json). Reproduce with `pnpm run test:browser`; Chrome is required, or select installed Edge using `CHMS_TEST_BROWSER=msedge`. See [RUN_LOCAL.md](../RUN_LOCAL.md). A failed/fatal/incomplete runner exits nonzero; 0/0 never counts as passing. Screenshots wait for finite UI transitions to settle. Mobile drawer dismissal clicks the genuinely exposed backdrop region, not its center hidden behind the sidebar; there is no forced click or API bypass.

The source's 21-suite service/regression gate independently passes **337 tests**, including the original 77, 45 connected scenarios, nine HTTP/persistence/security checks, eight real workbook tests and focused signed-reversal/current-catalog/treasury privacy cases. All eleven form families are covered at service level. Strict typecheck, build and original Python validator pass; exact gate timestamp is `2026-12-01T11:48:42-0500`. This is local acceptance, not production certification.

## Twelve required persistent UI journeys

### 01 Register a new family through persistent UI controls — PASS

Registered a parent and child through the staff family form; household, membership and relationship IDs persist. No authentication account was created.

Returned evidence: `{"personId": "p0301", "childId": "p0302", "householdId": "h0121", "noAccount": true}`.

### 02 Real Excel import, duplicate review, approved merge and export — PASS

Uploaded an actual XLSX workbook, selected/mapped its worksheet, ran server duplicate review, explicitly committed, re-uploaded the same workbook, reviewed a duplicate, approved the merge and downloaded a real workbook. Reopening the export verifies 302 people rows. Optional Not mapped fields stay unmapped.

Returned evidence: `{"workbook": "Real XLSX", "review": "ready then duplicate", "mergedInto": "p0301", "exportRows": 302}`.

### 03 Create a ministry, approve a volunteer and assign service — PASS

Created a ministry with a real leader, submitted and approved a volunteer application and saved an event-linked duty. Records reference the shared People and Events graph.

Returned evidence: `{"ministryId": "m0013", "applicationId": "ma0001", "assignmentId": "as0030", "eventId": "e016"}`.

### 04 Schedule a five-ministry Divine Liturgy team — PASS

Saved a five-ministry Divine Liturgy team using actual choir, altar-server, reader, chanter and hospitality members and the existing service event.

Returned evidence: `{"eventId": "e001", "teamAssignments": ["as0031", "as0032", "as0033", "as0034", "as0035"]}`.

### 05 Organize a festival, reserve resources, register a family and simulate fees — PASS

Created/published a festival linked to actual hall/equipment/vendor IDs, assigned a festival volunteer, registered the two eligible living family members and saved an exact $30 simulated fee. Downloaded the public website adapter payload; no real fee or live publication occurred.

Returned evidence: `{"eventId": "e0026", "registrationId": "reg0085", "feeCents": 3000, "payment": "simulation only"}`.

### 06 Record and reconcile Sunday cash with unique source postings — PASS

Opened a Sunday cash batch, recorded $0.10 personal and $0.20 household gifts, persisted a $0.31 discrepancy, reconciled exactly $0.30 and explicitly posted the two sources once. The original operations ledger is not silently reposted.

Returned evidence: `{"batchId": "batch0025", "totalCents": 30, "giftIds": ["gift3628", "gift3629"]}`.

### 07 Generate personal and household annual statement downloads — PASS

Downloaded personal and household annual CSV acknowledgments from the actual permitted giving records, with exact totals and independent household attribution. These outputs are not additive or tax/PDF certification.

Returned evidence: `{"personalCents": 62637, "householdCents": 232947, "downloadedCsv": true}`.

### 08 Submit, triage and priest-schedule a memorial request — PASS

Submitted a memorial as a member, triaged it as secretary and approved/scheduled it as priest. Service regressions independently deny non-priest ecclesiastical authorization. This is administration, not proof that a service occurred.

Returned evidence: `{"requestId": "wr0008", "status": "scheduled", "roles": ["parishioner", "secretary", "priest"]}`.

### 09 Compose, preview and explicitly simulate a targeted ministry announcement — PASS

Composed and previewed a ministry-targeted announcement, then explicitly executed simulated delivery to current eligible roster recipients. Message/history/notifications persist; every delivery is SIMULATED.

Returned evidence: `{"messageId": "msg0005", "recipients": 5, "mode": "SIMULATED"}`.

### 10 Produce donor-free monthly council report from actual postings — PASS

Generated and downloaded the October donor-free council report from actual shared postings: income $25,667.93, expense $7,050.00, net $18,617.93. These ChMS values are separate from original operations baselines; the report is not a full GL.

Returned evidence: `{"month": "2026-10", "incomeCents": 2566793, "expenseCents": 705000, "netCents": 1861793, "donorFree": true}`.

### 11 Request and independently approve a family profile correction — PASS

Submitted a family phone correction without directly editing the profile; an independent secretary reviewed and applied it. Service tests also reject stale changes and unauthorized/self-review.

Returned evidence: `{"correctionId": "cor0001", "independentReviewer": "secretary", "status": "approved"}`.

### 12 Priest-authorize an opaque OM Records reference and verify family scope — PASS

Priest-authorized an opaque fictional OM Records reference with explicit family visibility; checked family access and administrator audit/reference exclusion. No official register or external authorization service was contacted.

Returned evidence: `{"referenceId": "sr0004", "authority": "OM Records", "familyVisible": true, "administratorAuditHidden": true}`.

## Additional reusable intake — PASS

A parishioner submitted Volunteer interest, administrator assigned secretary, secretary started review and recorded a private staff note and public decision, then administrator explicitly created a real ministry application and completed intake with its actual ID. Requester view hides the staff note. The test verifies no automatic approved volunteer roster membership. Submission `sub0004`, workflow `run0004`, application `ma0002`, final status `completed` remain linked.

## Responsive, nine roles and preserved routes — PASS

Actual viewport widths [1440, 768, 390] cover desktop, tablet and mobile; document scroll width is bounded at compact sizes. Light/dark screenshots and both compact navigation drawers were inspected. The actual enabled primary button has contrast ratios `{"light": 14.06, "dark": 7.51}`, each above 4.5:1. This is a focused control check, not a full WCAG audit.

All nine demo dashboards render. Ordinary parishioner and ministry leader original-assets administration is denied. Twenty-one new/original workspace/guide routes load, including all eight original primary routes and all four preserved guides. Route coverage does not claim new broad original CRUD or every form on every physical device.

Representative captures: [desktop light](../validation/browser-artifacts/desktop-parish-light.png), [desktop dark](../validation/browser-artifacts/desktop-parish-dark.png), [tablet](../validation/browser-artifacts/tablet-parish-light.png), [mobile](../validation/browser-artifacts/mobile-parish-light.png), [tablet navigation](../validation/browser-artifacts/tablet-navigation.png), [mobile navigation](../validation/browser-artifacts/mobile-navigation.png).

## Disk restart — PASS

The isolated API/Vite process was stopped and restarted against the same private JSON file. **22 created records** across the tested collections retained their IDs at revision **50**. The main user runtime remained untouched. This is an actual process/disk restart check, not only an in-memory command sequence or a multiprocess database guarantee.

## Actual downloads and source boundaries

Five downloaded files are retained: `directory-export.xlsx`, `festival-website.json`, `personal-statement.csv`, `household-statement.csv`, `council-october.csv`. They contain only fictional test data. Workbook bytes are genuinely XLSX; statement/council files are actual CSV; festival publication is JSON adapter output. Stale failed captures are excluded from the final package.

The fixture grows to 302 people and 122 households through registration/import/merge, independently of the main preview's 300/120 seed. No real parish data was imported, no payment or message was sent, no sacramental record was changed, and no production deployment or Cemetery change occurred. [Production gaps](production-readiness.md) remain explicit.
