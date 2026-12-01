# Acceptance and evidence

Use `validation/acceptance-scenarios.json` as the product-level matrix. Every case is initially not_run because the foundation workbench is not the completed application. Update status only after executing the action against the actual visitor application and recording evidence. Domain/seed tests prove their narrower contracts; they do not prove browser persistence or complete user workflows.

## Existing checks

- `python3 validation/validate_seed.py --require-files` checks the eight collections, references, enums, dates, exact money totals, real file metadata/hashes, embedded bytes, CSV snapshot, and database mapping.
- `pnpm test` runs domain, repository, role-policy, access-integration, and RBAC release regressions.
- `pnpm run build` builds the runnable workbench and reusable source; `pnpm run typecheck` is the strict TypeScript gate.

Do not describe these as production security testing or seven-module end-to-end coverage.

## Must pass for the full demo

1. Every route and header/sidebar shortcut opens the intended page; browser Back/Forward and refresh work, with useful not-found states.
2. Summary cards, visible rows, report drilldowns and exports use the same selectors and tenant scope.
3. Real record edits, created IDs, relationships, uploaded file bytes, selected month, filters and guide progress survive refresh.
4. Cancel does not mutate records. Invalid input is explained inline. Persistence failure retains entered values and never reports success.
5. The asset journey completes against its own created record IDs; inventory uniqueness and lifecycle dependencies are enforced.
6. The November maintenance/expense journey completes atomically and idempotently. October's existing invoice remains intact.
7. File upload, sample selection, preview and download operate on valid bytes. Unsupported/oversized/cancelled/failed uploads create no false document success.
8. Task expense totals count each posted transaction once through document evidence, even if another evidence document is linked or soft-deleted.
9. Posted entries cannot be directly edited. Voiding preserves history. Correction retries find the same replacement and use distinct evidence storage keys.
10. Filters and selected month are explicit. Void-only totals are zero. Clearing filters restores the full report. Date-only values stay stable across timezones.
11. Read-only preset blocks mutation commands, including attempts made outside the visible form controls; browsing/filtering/exports remain usable.
12. Reset affects only this demo and requires confirmation; session-only fallback is accurately labeled.
13. Both 1440px desktop and 390px mobile are usable. Keyboard focus, dialogs, tabs, labels and errors work; status does not depend on color alone.
14. CSV and printable output match the current query, filters, month, row IDs and totals. Charts have equivalent tables.
15. Native components remain reusable and the application source keeps a clear repository/command boundary for later OM integration.
16. Reset and membership changes remove stale protected views in other durable tabs while preserving each tab's selected person; stale role editors cannot overwrite an intervening assignment.
17. Current-schema authorization damage fails closed, actual file digests are checked at retrieval, effective document audiences are persisted, and non-finance task projections omit reviewed payment history.

## Evidence report

For each implemented case record: case ID, initial seed/version, access view, actions actually executed, observed rows/IDs/totals, expected result, pass/fail/blocked, and an evidence note. Keep failed cases visible until fixed. If a browser or service is unavailable, report that narrow blocker; do not convert an unexecuted case into a pass.

Verify the high-risk behaviors first: storage atomicity, duplicates, financial evidence, permission guards, and recovery. After those gates and the relevant visual checks pass, stop optional testing and continue the agreed build.
