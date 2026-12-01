---
name: om-journey-verify
description: Verify the OM Journey Figma Make demo against its supplied design, data, domain, and workflow contracts. Use for finance reconciliation, connected workflow review, regression checks, accessibility checks, or a readiness report. Remain read-only unless the request explicitly includes repairs.
---

# Verify OM Journey

## Establish evidence and scope

1. Read guidelines/Guidelines.md, guidelines/domain.md, guidelines/workflows.md, and guidelines/acceptance.md.
2. Inspect design/tokens.json, design/component-contracts.json, src/components/omj.tsx, and src/domain/*.ts for implemented contracts.
3. Inspect data/database-field-map.json, data/seed.json, content/ui-copy.json, and content/guided-workflows.json for fixtures and required user actions.
4. Inspect the running preview when available. Separate what was observed in the browser, executed by a test, and inferred from source.
5. If a source or runtime is unavailable, identify it and mark the affected check Not tested. Do not substitute a success toast or code inspection for an executed workflow.

Use one native skill per prompt. For a review-only request, do not change records, source, permissions, or persistence; explain hypothetical results from the source data. If repairs are requested, make a focused fix and recheck the affected behavior.

Apply explicit user decisions first. Use the field map for SQL mapping, domain guidelines and the original master brief for behavior, and current design tokens/component contracts for visuals and APIs. Current tokens supersede provisional master-brief values.

## Check financial truth

Use exact integer cents, with decimal strings at record/API boundaries. Confirm positive transaction amounts, matching category direction, no mixed currencies, and no rounding.

From a clean seed:

- October: income 32410.00, expenses 18735.00, net 13675.00.
- Categories: Utilities 4900.00; Maintenance 6250.00; Parish programs 3840.00; Other 3745.00.
- Eighteen posted October rows; three Maintenance rows totaling 6250.00.
- November: income 3200.00, expenses 200.00, net 3000.00.

For an authorized mutation test, add an October Utilities expense of 100.00: expenses 18835.00, net 13575.00, Utilities 5000.00. Void it with a reason: original totals return and history remains. A November expense must not change October.

Complete the November guided HVAC workflow only in an authorized test state: the new 650.00 expense produces November expenses 850.00 and net 2350.00. Do not duplicate the already-recorded October HVAC payment.

Check that global month and local filters are visible and consistent. A void-only view shows historical rows and zero posted totals. Net activity must not be labeled a bank balance.

## Check relationships and lifecycle behavior

Confirm string IDs, same-tenant links, and the eight-entity baseline. Verify frontend aliases against data/database-field-map.json; seed JSON is not a direct SQL import. Transactions must not gain task_id or asset_id. Task expenses must traverse document links and deduplicate transaction IDs.

Check that:

- Multiple supporting documents do not multiply one transaction.
- Soft-deleting evidence preserves the expense and prevents reposting.
- A different invoice can support another legitimate expense.
- Corrections retain original evidence and create distinct replacement storage keys.
- A repeated correction returns the existing result after refresh.
- Completing/reopening sets/clears completed_at and updates derived metrics.
- Historical locations survive asset moves; unresolved/reopened work is reconciled.
- Inactive vendors remain in history and are unavailable for new assignments.
- Facility inactivation is blocked while active assets or unresolved work remain.
- Read-only access rejects mutation commands, including attempts beyond disabled controls.

Initial operational counts are twelve active asset records, five facilities, three attention assets, eight unresolved tasks, two overdue, five due in November 2–8, and one November completion. Also verify seven active/one inactive vendor, twelve documents, and thirty posted/one void transaction. Use the fixed demo clock, not the computer's current date.

## Check the hands-on experience

Exercise relevant navigation, Back/Forward, direct-detail refresh, search, filters, sorting, forms, cancellation, validation, and related-record links. Verify success, failure, and empty states.

For authorized document tests, upload a supported file, link it, reload, preview, and download actual bytes. Check cancellation, unsupported type, size limit, and failed storage. A metadata-only preview is not proof that file content was read.

Verify CSV and printable reports reconcile with the displayed period, filters, totals, and contributing rows. Check spreadsheet text escaping. Test guided progress by completing actual actions; reopening guidance must not duplicate data or silently reset work.

Compare the preview with supplied design tokens and component contracts. Check keyboard focus, dialog focus return, labeled controls, status text, chart alternatives, and readable desktop/tablet/mobile layouts.

## Report findings precisely

Return a compact table with Check, Pass/Fail/Not tested, Evidence, and Required action. Lead with issues that break financial truth, relationships, persistence, or a primary journey. Distinguish product defects from missing production integrations.

Do not claim the demo is production-ready because it builds or looks correct. Keep production authentication, authorization, APIs, protected storage, audit logging, and durable deduplication explicit. When repairs are authorized, stop expanding the scope once the stated issue and its concrete regressions are resolved.
