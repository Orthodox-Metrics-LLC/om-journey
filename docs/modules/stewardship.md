# Stewardship and financial administration

> **Final integration, December 1, 2026:** This domain is registered and routed in the preserved app. Current full-project service/HTTP/workbook/browser/restart evidence is in [domain verification](../domain-verification.md) and [workflow verification](../workflow-verification.md). Earlier owner-only validation sections and parent handoff instructions are historical cutoffs, not current integration blockers. Domain-specific production limits remain valid.

Implemented locally on December 1, 2026. The service is `src/chms/modules/stewardship.ts`; the connected page is `src/chms/modules/StewardshipPage.tsx`. It extends the existing React/Vite application through the shared ChMS domain/API contracts. It does not initialize another project, change packages, write original operations fixtures, open IndexedDB, make a Git change, deploy, charge a payment or send a communication.

## Integration contract

Register the named `stewardshipModule: DomainModule` in the parent's module registry. Its `id` is `stewardship`; `seed()`, `commands`, `project(state, context)` and `collections` follow `src/chms/core.ts` exactly. Import the default `StewardshipPage` and optionally pass `{ path?: string }`. It consumes `useChms()` and shared `ui.tsx` forms, tables, panels, notices, fields, downloads and metrics, with the existing accessible `Tabs` component. The page contains Giving and Finance tabs and supports the parent's canonical `/stewardship` route.

The following are the only owned collections: `contributions`, `givingBatches`, `campaigns`, `pledges`, `funds`, `recurringGifts`, `financialEntries`, `budgets`, `financialRequests`. The projection returns only these keys. No migration, runtime-file reset or replacement of the original `src/data/seed.json` is included. Existing persisted ChMS state is governed by the parent storage layer; this seed is for initial creation, not a command to overwrite user data.

### Exported functions for parent and portal

```ts
annualStatement(state, context, personId, year)
// -> { personId, year: number, totalCents, formattedTotal, gifts, csv, disclaimer }

householdStatement(state, context, householdId, year)
// -> { householdId, year: number, totalCents, formattedTotal, gifts, csv, disclaimer }

monthlyCouncilReport(state, context, month)
// -> { month, funds, incomeCents, expenseCents, netCents, csv, boundary }

contributionLedgerProjection(state, context)
// -> ChmsRow[]: original contribution entries and contribution reversal entries

accountingCsv(state, context)
// -> string: all authorized management ledger entries including expenses/reversals
```

**`annualStatement` returns a structured object, not a CSV string.** Use `annualStatement(...).csv` with a download primitive. `monthlyCouncilReport(...).csv` is likewise the CSV content. These functions validate tenant/capabilities/ownership rather than trusting that navigation was hidden. Statement functions require `giving.read` or `giving.self`; non-staff are checked against the authoritative person/household graph. Council reports require `finance.read` or `finance.summary`. The source-linked bridge and accounting CSV require `finance.read`; council must never receive that bridge.

Ledger source links are `/stewardship?contribution=<encoded-id>` or `/stewardship?tab=finance&request=<encoded-id>`. The page reads query parameters even when the shell passes pathname only and listens for route-pushed/back-navigation events. Reversals retain the original source URL and link to their immutable original entry. The bridge is read-only and **never posts into the original operations ledger**. The parent can render the projection as a separately labeled view; any future deliberate import must preserve unique source identifiers and must not silently merge or duplicate historical operations entries.

## Fictional connected data

The deterministic initial seed has **3,627 contributions**, **24 reconciled cash/check batches**, **3 funds**, **1 campaign**, **24 pledges**, **18 simulated recurring plans**, **3,639 financial entries** (contributions plus 12 approved expenses), **72 monthly fund/category budgets**, and **12 financial requests**. Sixty-nine seeded online contributions are connected to recurring-plan installment history and source ledger references with matching exact amounts and designations. These are historical fictional examples, not an unattended schedule.

Activity covers exactly November 2025 through October 2026. All 300 person IDs `p001`–`p300` have person-attributed activity somewhere in that graph, and all 120 household IDs `h001`–`h120` are referenced. The household mapping follows the shared people seed: people 1–120 belong to the corresponding household; 121–240 map to 1–120; 241–300 map to 1–60. Selected regular contributions are household-only or anonymous, with supplemental personal rows ensuring every person has personal activity. No authentication account is invented for a donor.

The shared people seed's adult deceased dates of 2026-08-12 are respected: later regular family gifts are household-attributed, while the deceased person's prior personal activity remains intact. Transferred parishioners may continue giving; transfer status alone does not invalidate historical contributions.

The funds are `f001` General parish fund, `f002` Building restoration (restricted to building restoration), and `f003` Memorial gifts (restricted to memorial ministry/remembrance). Campaign `c001` Restore our parish home belongs to `f002` and runs from 2025-11-01 through 2027-10-31. Shared demo financial activity dates cannot exceed **2026-11-04**, the injected demo business date. Plan and pledge commitments can extend into the future, but installments remain manually simulated within the demo activity date.

## Explicit record schemas

All records use the core envelope `{ id, tenantId, createdAt, updatedAt }`. Money fields are **safe integer cents**, never binary-floating dollar amounts. API amount inputs are nonnegative decimal-dollar strings, at most two places; positive amounts are required except reconciliation and budgets, where zero is valid. `moneyCents`, `decimal` and `usd` from the shared core provide conversion/formatting. Totals use checked integer addition and reject overflow. CSVs use `safeCsv` to quote values and neutralize formula prefixes.

| Collection | Explicit fields / relationships |
| --- | --- |
| `contributions` | `personId`, `householdId` (empty permitted), `donorType: person\|household\|anonymous`, `amountCents > 0`, `date`, `fundId`, `campaignId?`, `eventId?`, `method: cash\|check\|simulated_online`, `batchId?`, `memo`, `memorialName`, `status: recorded\|posted\|void`, `recordedBy`, unique local `receiptNumber`, `postedEntryId`; simulation fields `simulated`, `simulatedBy`, `sourcePaymentKey`, canonical `sourcePaymentFingerprint`, `recurringGiftId`; correction fields `correctionOfId`, `correctionReason`, `replacementContributionId`, `voidReason`, `voidDate`, `voidedBy`, `reversalEntryId`. |
| `givingBatches` | `name`, `date`, `method: cash\|check`, `status: open\|discrepancy\|reconciled`, `openedBy`, `expectedAmountCents`, `reconciledAmountCents`, `differenceCents`, `reconciledBy`, `reconciledAt`. Projection adds `actualAmountCents`, calculated from nonvoid contributions. |
| `funds` | `name`, `restricted: boolean`, narrative `restriction`, `status: active`. Stored IDs f001/f002/f003. A fund reference is always tenant scoped. |
| `campaigns` | `name`, `fundId`, `goalCents`, `startDate`, `endDate`, `status: active`. Projection adds aggregate `receivedCents` and `pledgedCents`. |
| `pledges` | `personId`, `householdId`, `donorType`, `fundId`, `campaignId`, optional `eventId`, `amountCents`, `startDate`, `endDate`, `status: active`, `createdBy`. Projection adds `fulfilledCents`. One active pledge per donor/campaign is enforced. |
| `recurringGifts` | `personId`, `householdId`, `donorType`, `fundId`, `campaignId?`, `eventId?`, `amountCents`, `startDate`, `endDate?`, `frequency: monthly\|weekly`, `memo`, `status: active\|cancelled`, `simulated: true`, `createdBy`, private `paymentHistory: { key, date, period }[]`. No card/bank credentials or scheduling service are stored. |
| `financialEntries` | `kind: contribution\|expense\|reversal`, `direction: income\|expense`, signed integer `amountCents`, `date`, `fundId`, `campaignId?`, `status: posted`, `postedBy`, `boundary: management-ledger-not-general-ledger`; unique nonempty original `sourceContributionId` or `sourceRequestId`; full source fields `sourcePersonId`, `sourceHouseholdId`, `sourceBatchId`, `sourceEventId`, `sourceRecurringGiftId`, `sourceReceiptNumber`, `sourceUrl`; reversal fields `reversesEntryId`, `originalSourceContributionId`, `originalSourceRequestId`, `reason`. Posted rows are never changed by a command. |
| `budgets` | `month: YYYY-MM`, `fundId`, `category: income\|expense`, `amountCents >= 0`, `savedBy`. The `(month, fundId, category)` tuple is unique through command upsert. Twelve months of these records constitute the annual budget. |
| `financialRequests` | `type: reimbursement\|invoice\|purchase\|expense`, authoritative requester `personId`, `requestedBy`, `amountCents > 0`, `date`, `fundId`, `purpose`, `payee`, textual `evidenceReference`, `status: submitted\|approved\|rejected\|paid\|voided`, `reviewReason`, `reviewedBy`, `reviewedAt`, `postedEntryId`, `voidReason`, `reversalEntryId`. `paid` means recorded in this fictional ledger, not that a bank transfer occurred. |

Reference validation resolves person/household/fund/campaign/event/batch/plan/request IDs through `reference`/`findRow` with tenant context. A person's resolved household must match the selected household. Deceased people cannot make new gifts dated after their recorded deceased date. Inactive/transferred/deceased people cannot start recurring plans. Funds must be active when accepting gifts/requests/budgets. Campaign gifts require an active campaign, its assigned fund and a date within its period. Memorial gifts need a dedication name or memo. Self-service event-linked giving permits public events only. Unknown arbitrary payload properties are not spread into financial records, so callers cannot inject posted status, identities or amounts in cents.

## Executable command catalog

Every command wrapper rechecks state/context tenant equality and the declared capability even when called directly, outside `applyCommand`. The shared `applyCommand` also supplies atomic clone-on-write behavior, command-ID receipts, revisioning and audit history. UI controls call the API and await its persistent result. CSV generation commands are recorded in command receipts/audit history; exported files are calculated, not static fixtures.

| Action | Capability | Payload / behavior |
| --- | --- | --- |
| `giving.openBatch` | `giving.manage` | `{ name, date, method: cash\|check }`. Creates an open batch. |
| **`giving.record`** | `giving.manage` | `{ personId?, householdId?, amount, date, fundId, method, batchId?, campaignId?, memo?, eventId?, memorialName? }`. `online` is accepted as an alias for `simulated_online`. Records a gift and acknowledgment number; does not post. Empty donor IDs mean anonymous. A person implies their household; mismatched IDs are rejected. Cash/check requires an open/discrepancy batch with matching method/date; online cannot have a cash/check batch. |
| **`giving.reconcile`** | `giving.manage` | `{ batchId, expectedAmount }`. Compares the counted/deposit amount with exact nonvoid contribution totals. Equal means reconciled; unequal persists a discrepancy/difference and blocks posting. Reconciled batches cannot accept more gifts until a void invalidates reconciliation. |
| **`giving.post`** | `giving.manage` | `{ id }`. Requires a recorded, nonvoid contribution and a reconciled cash/check batch if applicable. Validates sources and creates exactly one original financial entry with `sourceContributionId`. Different command IDs still return the existing source entry without a duplicate. Malformed duplicate sources or source kinds are rejected. |
| `giving.void` | `giving.manage` | `{ id, review, reason, date? }`. Send `giftReview(original)` from the reviewed receipt, including its identity, status, amount, fund, donor and posted entry. Missing or changed reviews return 409. The date defaults to the demo date and cannot precede the gift. Voiding keeps the receipt, appends one offset for a posted gift and requires a fresh deposit count. |
| `giving.correct` | `giving.manage` | `{ id, review, reason, voidDate?, ...replacement }`. Include the same review as a void and the complete replacement gift. Cash and checks require either a matching open or discrepancy `batchId` or a `newBatchName` for the replacement method and date. Opening a deposit, voiding the original, reversing a posting and recording the linked replacement succeed together. The replacement still needs explicit posting. |
| **`giving.pledge`** | `giving.self` | `{ personId?, householdId?, amount, fundId, campaignId, startDate?, endDate }`. Nonanonymous donor required. Validates own family unless giving staff, fund/campaign and dates within campaign period. Creates one active donor/campaign pledge. Administrator has all capabilities; treasurer and parishioner have `giving.self`. Priest is giving-read-only under the shared grants. |
| **`giving.recurring`** | `giving.self` | `{ personId?, householdId?, amount, fundId, campaignId?, eventId?, startDate?, endDate?, frequency?, memo? }`. Creates an active **simulated** monthly/weekly plan. It does not charge or schedule future work. Memorial plans need a memo. |
| `giving.cancelRecurring` | `giving.self` | `{ id }`. Own-family or giving-staff scope required; active → cancelled. |
| **`giving.simulatePayment`** | `giving.self` | One-time `{ personId?, householdId?, amount, date, fundId, campaignId?, eventId?, memo?, memorialName?, paymentKey }`, or installment `{ recurringGiftId, date, paymentKey }`. Creates a successful local simulation only, with no live external call and no automatic posting. The plan supplies its immutable installment amount/designation. Stable `paymentKey` retries must have the same actor and canonical gift details. Different keys cannot create another success in the same recurring period. Monthly periods use YYYY-MM; weekly periods use seven-day buckets from plan start. Owner/tenant/status/date/public-event checks are enforced. |
| **`giving.statement`** | `portal.self` + giving read/self check | `{ personId?, year }`. Defaults person to context person, independently checks giving/ownership, and returns the structured personal statement plus CSV. |
| `giving.householdStatement` | `portal.self` + giving read/self check | `{ householdId?, year }`. Defaults to actor household. Combined family acknowledgment includes personal and household-only gifts once each; not additive to personal statements. |
| `giving.receipt` | `portal.self` + giving read/self check | `{ id }`. Own/nonanonymous scope for self-service; giving staff can produce anonymous receipts. Returns whitelisted gift and calculated acknowledgment CSV, with its real current status. |
| **`finance.saveBudget`** | `finance.manage` | `{ month, fundId, category: income\|expense, amount }`. Upserts the monthly fund/category tuple; zero is allowed. Does not modify any posted entry. |
| **`finance.submitRequest`** | `portal.self` | `{ type, amount, date?, fundId, purpose, payee, evidenceReference? }`. Actor person and household are resolved from context; payload cannot nominate another requester. Records submitted status. Does not pay. |
| **`finance.reviewRequest`** | `finance.approve` | `{ id, decision: approved\|rejected, reason }`. Only submitted requests transition. Rejects own `requestedBy` actor **or** own `personId`, even if a caller changes role/actor labels. Administrator, priest and council have this capability. Treasurer does not. |
| **`finance.recordExpense`** | `finance.manage` | `{ requestId, date?, amount?, fundId? }`. Requires independent approved status/reviewer. Optional amount/fund must equal the approved request. Creates one expense source entry; paid retries return it. Restricted expenses cannot exceed the fund's posted management balance as of expense date. Marks request paid **in the simulation only**. Treasurer/admin can execute; approval and execution are separate. |
| `finance.voidExpense` | `finance.manage` | `{ id: originalExpenseEntryId, reason, date? }`. Appends one negative expense reversal, preserves original entry and marks source request voided. A correction requires a fresh request and independent approval. |
| `finance.councilReport` | `portal.self` + financial read/summary check | `{ month }`. Returns donor-free report and calculated CSV; generation is auditable. |
| `finance.accountingExport` | `finance.read` | `{}`. Returns calculated full management-entry CSV with original source/reversal links. |

Every financial action is local-only. No action accepts payment credentials, calls a payment API, sends a statement, books an invoice payment or transfers funds. Core command-ID idempotency rejects reuse by a different actor/action/payload. Giving posting and expense posting add source-level idempotency independent of command IDs. Contribution simulations also have stable payment keys and recurring-period guards.

## Projection and privacy

The page receives projected state, not the raw service dataset. Projections use explicit field allowlists, remove unknown/private custom fields, and return detached copies so a consumer cannot mutate persisted records.

* Giving staff (`giving.read`: administrator, priest, treasurer) can view giving detail, pledges, plans and batches. `giving.manage` is separately required to record/reconcile/post/void/correct; priest cannot perform those actions.
* Giving self-service (`giving.self`) checks the current person, household and roster in both directions. Members see their own gifts and gifts credited to the household as a whole, including pledges and plans. The combined annual acknowledgment includes all family giving once in the aggregate. Another member's personal receipt rows, staff memos, identifiers for staff actions, payment fingerprints and installment history stay private. Retries recheck the current scope.
* Council has **no contributions, pledges, recurring plans or batches**. Its financial entries are synthetic month/fund/direction aggregate rows only, with no contribution, donor, household, receipt, request source or URL fields. Council sees budgets and request-review fields needed for granted approval. Report output contains fund aggregates, not donor names or contribution identifiers.
* Finance readers receive source-linked ledger rows and budgets. Finance approvers receive requests required for independent review. Other roles receive only their own submitted financial requests, validated by actor and family scope.
* Public fund/campaign descriptions and aggregate campaign received/pledged totals are safe shared data. Aggregate campaign progress does not expose donor identities.

Synthetic council rows use `kind: aggregate` and stable synthetic IDs. They exist only in projections; they are not posted accounting records and cannot be passed as mutation IDs. `monthlyCouncilReport` produces the same money values from the full ledger or council's aggregate projection. Hiding a tab or navigation link is not the security boundary: commands and export functions reject unauthorized calls independently.

## Metrics and accounting boundary

Giving totals are sums of actual visible, nonvoid records in the chosen month. The posted metric includes only posted contributions; received records can exist before explicit posting. Campaign received totals count nonvoid designated contributions. Pledge received attribution follows donor/campaign/date: personal pledges count that person's gifts, and household-only pledges count household-attributed gifts rather than silently reallocating family members' personal donations. No installment amortization or multiple overlapping pledge allocation is implemented.

Annual personal statements include nonvoid **received** person-attributed contributions, both recorded and posted, within the calendar year. Household-only donations are not duplicated on every family member's statement; use the combined household acknowledgment. A void removes the contribution from giving statements in its original year; the management ledger reversal remains on its explicit reversal date. These are fictional acknowledgments, not legal/tax certifications.

Monthly reports sum posted contributions, approved recorded expenses and signed reversals by fund. They show income/expense budgets, actuals, income variance, favorable expense variance, net and cumulative management balances through the month. Opening balances are zero; budgets are monthly fund/category records. There is no general-ledger claim. Restriction purposes require a human reviewer; the service additionally blocks recording restricted expenses above their available posted management balance. Approval does not reserve a fund balance.

**Original Income & Expenses and all original operations finances are unchanged.** The new management ledger has no double-entry account chart, bank balance, journal balancing, accruals, depreciation, payroll, bank reconciliation, payment processor settlement accounting, restriction-release journals, audit-certified fund accounting or external accounting sync. Cash/check *contribution batch reconciliation* is implemented; it is not bank-account reconciliation. CSV is a source-linked management export, not a verified QuickBooks/Xero import format.

## UI behavior and practical workflows

Use the existing navy/gold/Inter/Georgia styles through shared components; no new CSS/package dependencies are required. Lists show actual projected values, semantic table headers and text statuses. The contribution register filters month and IDs/receipts/method/fund, paginates 40 records, provides selected-record detail and exports its visible filtered projection. Finance shows 60 selected-month ledger rows with the full authorized accounting CSV for the remaining rows. Input and API errors remain visible; form values are preserved on failed saves. Forms inside disclosure sections keep the workspace focused.

For Sunday counting: open a dated cash/check batch, record donor/household/anonymous gifts into it, enter the counted total, resolve any discrepancy, then explicitly post each recorded source. For annual statements: choose the person/year and generate a downloadable computed statement; family acknowledgments are separate. For expense approval: submit a request, switch to a different granted approver (not the requester person/actor), approve with reason, then use treasurer/admin to record the approved expense. Monthly council CSV is generated from posted management activity without retrieving donor records.

## Verification and remaining gaps

Verified with the installed local Node 24 and tsx; no global/package installs were performed:

```powershell
node node_modules/tsx/dist/cli.mjs --test validation/chms-stewardship.test.ts
# 27 tests, 27 passed, 0 failed

node node_modules/typescript/bin/tsc --noEmit --pretty false
# exit 0, full project typecheck passed on December 1, 2026
```

Tests build isolated 300-person/120-household fixtures in memory rather than touching the production seed or runtime API database. They cover exact cents and overflow; shared seed references/12 months; donor types; role/tenant/ownership; inactive/deceased/designation/date validation; cash/check reconciliation; source and command/payment idempotency; immutable posted rows and reasoned reversals/corrections; manual recurring installments/cancellation; pledge attribution; independent approval/no self-approval; request types/rejection/expense source uniqueness; restricted balance checks; whitelisted council/family projections; statements and CSV privacy; source bridge preservation; and recurring historical source coherence.

Remaining intentional limitations: live providers, bank transfers, auto-scheduled recurring charges, payment failures/refunds/webhooks, e-mail/SMS receipt delivery, signed/PDF tax forms, goods/services valuation, recurring-plan editing, pledge editing/cancellation, fund/campaign CRUD, invoice-line items, purchase-order procurement, uploaded evidence files and external-accounting synchronization are not implemented. Current evidence is a textual reference only. The shared role-preview identity remains a fictional local adapter, not production authentication. UI/browser smoke testing and the parent operations bridge composition belong to the parent integration task; this module verified service tests and full-project static typing, not an end-to-end live payment or browser workflow. No additional dependency is required by this module.
