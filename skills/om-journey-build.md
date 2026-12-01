---
name: om-journey-build
description: Build or extend the OM Journey parish-operations demo in the current Figma Make project using its supplied components, guidelines, domain helpers, and fictional records. Use for an OM Journey build pass or a requested module/workflow change while preserving the existing seven-module product scope and connected record model.
---

# Build OM Journey

## Read the supplied project

1. Read guidelines/Guidelines.md first. Follow its routing and priorities.
2. Read guidelines/domain.md, guidelines/workflows.md, and guidelines/acceptance.md for the requested work.
3. Inspect design/tokens.json, design/component-contracts.json, and actual exports in src/components/omj.tsx before building UI.
4. Inspect data/database-field-map.json, data/seed.json, content/ui-copy.json, content/guided-workflows.json, and src/domain/*.ts. Reuse existing helpers rather than recreating calculations in screens.
5. If a named source is absent, state the exact missing path. Continue supported independent work; do not invent a package, component API, record field, or successful import.

Use one native skill per prompt. Work within the current project and preserve unrelated completed work.

Apply explicit user decisions first. Use the field map for SQL mapping, domain guidelines and the original master brief for behavior, and current design tokens/component contracts for visuals and APIs. Current tokens supersede provisional master-brief values.

## Preserve product and design

Build Assets & Inventory, Income & Expenses, Facilities, Maintenance, Vendors, Reports, Documents, and Overview. Preserve the reference navy/gold identity, serif headings, readable sans-serif controls, pale workspace, white panels, sidebar, and recognizable table/card layouts.

Keep the experience understandable to parish staff. Use source UI copy, clear validation, meaningful empty/loading/error states, accessible labels/focus, and functional navigation. Every visible control must perform its stated action. Show success only after completion.

Use the actual supplied component contracts and tokens. Add a shared component when necessary; avoid screen-specific copies. Do not claim a proprietary component library was used unless its source/package is present.

## Build the requested pass

1. Establish the shell, routes, typed models, shared state, fixtures, and persistence before adding module-specific behavior.
2. Implement forms/details, lifecycle changes, and related-record navigation with stable IDs.
3. Connect maintenance to invoice evidence, explicit expense posting, facility/vendor views, and reports.
4. Finish real document storage/previews/downloads, CSV/print exports, guided checklists, and access preview.
5. Verify the changed workflow and resolve core failures before claiming completion.

For an incremental request, perform only the relevant steps and maintain existing behavior.

## Respect the data contract

Keep the eight baseline entities. Seed records and domain types are frontend projections; apply data/database-field-map.json for API/database translation. Never treat seed JSON as a direct SQL import. Use upstream OM identity references; do not add a Journey-owned user directory. Validate same-tenant relationships.

Use decimal strings at record/API boundaries and exact integer cents for arithmetic. Transaction amounts exceed zero; asset acquisition value is nonnegative. Match category direction. Never auto-post money when saving an asset, completing a task, or uploading an invoice. Record an expense only through an explicit paid-entry action.

Posted financial corrections use void plus deliberate replacement. Preserve original records and evidence. Transactions have no task_id or asset_id: documents provide that bridge. Deduplicate transaction IDs when aggregating task expenses; include retained soft-deleted evidence, while excluding void amounts.

Prevent repeat posting of an invoice and repeat creation of a correction. A correction creates replacement evidence with copied bytes and a distinct storage key. Use the documented atomic command/result mechanism. Keep metadata, bytes, and command state consistent.

Persist only baseline lifecycle values. Derive overdue, due-this-week, and attention labels. Set/clear completed_at with task status. Preserve historical locations when assets move; reconcile unresolved/reopened work explicitly. Keep inactive references readable and reject new assignments.

## Keep time, state, and totals consistent

Use the seed's fixed November 4, 2026 operational clock and America/New_York timezone. Keep date-only values stable. Share the selected financial month globally; keep visible local filters for each register/report.

Derive all counts and totals from accessible records. From reset, October income/expenses/net are 32410.00 / 18735.00 / 13675.00. The guided November expense of 650.00 changes November expenses to 850.00 and net to 2350.00. The earlier October HVAC expense is already recorded.

Use browser persistence honestly. Restore file bytes after reload. Reset only the demo namespace after confirmation. Enforce read-only capability at the mutation boundary as well as in the interface.

## Finish with evidence

Run the relevant acceptance checks from guidelines/acceptance.md. Report changed files, working interactions, checked totals, and Pass/Fail/Not tested results. Distinguish source implementation from verified preview behavior.

Keep production auth, APIs, protected storage, server permissions, and durable deduplication as explicit integration work. Keep the seven-module scope; do not add recurrence, approvals, bank feeds, payroll, full accounting, stock history, bookings, cemetery maps, or new product modules.
