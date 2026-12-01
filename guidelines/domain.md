# Domain and persistence contract

## Proposed database and frontend projection

The proposed OMJ-DB-001 v0.1 specification, dated 2026-11-02, defines exactly eight domain tables: `oj_tenants`, `oj_facilities`, `oj_assets`, `oj_vendors`, `oj_financial_categories`, `oj_maintenance_tasks`, `oj_transactions`, `oj_documents`. Reports are queries. The schema has not been deployed by this kit.

`data/seed.json` and `src/domain/types.ts` are frontend projections. `data/database-field-map.json` maps all 104 declared database columns, including 24 aliases. Never import the seed directly as SQL or create database columns from UI aliases. The verified task assignee column is `assigned_to_principal`, an upstream identity string; Journey has no user directory.

The current projection has four explicitly documented UI-only fields: tenant timezone, facility address_line2, transaction currency, and transaction notes. Derive currency from tenant base currency. Supply timezone through verified application configuration. Populated secondary address lines and transaction notes require an explicit persistence decision before a future API writes them; do not silently discard them or add columns without review.

## Tenancy and identities

Use one demo tenant, St. Mark Parish, tenant ID `"1"`, synthetic external key `demo-st-mark`. Record IDs and future BIGINT values are strings. Tenant scope comes from repository context, not a form. Validate every relationship against the same tenant at the command boundary. Production context, audit principals, timestamps and file metadata must come from the server. The seed's principals are clearly fictional OM display-adapter fixtures.

## Lifecycle

- Facility/vendor: active or inactive.
- Asset condition: good, fair, poor, needs_repair. Asset lifecycle: active, retired, disposed.
- Task: open, in_progress, completed, cancelled. Set completed_at on completion and clear it on reopen.
- Transaction: posted or void. Document deletion is a nullable deleted_at timestamp.

Overdue and Needs attention are derived indicators. Open maintenance includes open and in_progress. Never store Scheduled, Review, Service, Draft, or Overdue as invented lifecycle values. Block facility inactivation while active assets or unresolved tasks remain. Exclude inactive vendors/facilities and retired/disposed assets from new associations while preserving history.

An asset move reviews its open task associations. Completed history stays linked to its original facility. Assignees and vendors have distinct meanings. Vendor facilities are derived from tasks/transactions. Asset quantities are nonnegative decimal strings with units; optional acquisition value is nonnegative and never creates an expense. Inventory code is optional and tenant-unique when present.

## Money and evidence

Transaction amount is a decimal string greater than zero with at most two fractional digits. Direction is separate. Use integer cents for arithmetic via `src/domain/money.ts`; do not sum binary floating-point dollars. Net activity is posted income minus posted expenses for the selected period, not a bank balance. Reject mixed currency. Exclude void entries from totals but preserve them and their evidence.

The baseline transaction has no task_id or asset_id. A task's related expenses come through documents carrying both task_id and transaction_id. Deduplicate transaction IDs; include soft-deleted evidence in the historical relationship. Deleting a document must not undo or hide a legitimate posted expense. Document records can each reference one facility, asset, vendor, task and transaction simultaneously.

An unpaid invoice is a document. Creating a paid expense must be an explicit action with date, positive amount and category. Commit the new transaction, evidence link and command result atomically. Reusing a command ID returns the same result. An invoice already linked to an entry opens that entry instead of posting another. Distinct invoices for the same task remain possible.

Posted entries are immutable. Void with a required reason and timestamp, then explicitly create a replacement. Retain the original record, document associations and evidence. Copy retained file bytes for replacement evidence using a new globally unique storage key. Keep a demo correction registry keyed by the voided transaction ID to avoid retry duplicates and rediscover replacements. This is persistence infrastructure, not a ninth domain table; correct the newest replacement if a chain continues.

## Time and views

Use YYYY-MM-DD business dates without timezone shifting. Store UTC timestamps. Inject the fixed demo clock: 2026-11-04T15:00:00Z, equivalent to Nov 4 at 10:00 in America/New_York. Operational week is Monday Nov 2 through Sunday Nov 8. New completion/void/save timestamps come from this clock. Historical seed dates remain explicit.

Initial financial month is October 2026. Share the selected month globally. Keep register/report filters local and preserve them when returning from detail. Overview uses the full selected month; register metrics use its matching rows. Carry report filters into ledger drilldown. A void-only register has zero posted totals and explains why.

## Local persistence and permissions

Implement versioned IndexedDB stores for domain records, file metadata, actual blobs, view state, command results, and walkthrough progress. Seed once. Keep an in-memory cache for rendering. Apply compound commands in one transaction, invalidate derived views after commit, and persist guide IDs/receipts with the same successful operation. Refresh must preserve records and file bytes; recreate object URLs from blobs and revoke them when no longer needed.

Use the six roles in `src/auth/role-policy.ts`, with fresh command checks as well as UI controls. Alex administers access, Jordan manages operations, Sam acts only on assigned work, Maria manages finance, Leadership demonstrates financial read-only access, and Elena demonstrates operational read-only access. Reset/view switching belongs in the Demo menu. Reset requires confirmation, clears only the OM Journey demo namespace, broadcasts a new reset generation to active durable tabs, and restores fixtures, date/period, filters and guide progress. Never clear all origin storage. If storage is unavailable, preserve entered values and show an honest session-only notice without claiming cross-tab durability.

Validate uploads as PDF, PNG, JPEG, TXT or CSV, maximum 5 MB per file for this demo. MIME and extension checks are usability checks, not a claim of secure production upload handling. Store actual bytes and metadata atomically; do not create a successful document row if blob storage fails. Do not use metadata-only fake files, blank PDFs or renamed text files.
