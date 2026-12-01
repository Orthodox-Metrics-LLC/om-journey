# OM Journey build instructions

Build OM Journey for Orthodox Metrics: an approachable parish operations and stewardship workspace. The seven product modules are Assets & Inventory, Income & Expenses, Facilities, Maintenance, Vendors, Reports, and Documents. Overview connects them. Keep the supplied navy/gold visual identity and real relationships between records.

## Current starting point

The implemented source is the stabilized **Pass 1 visitor application plus Pass 2 connected workflows A, B, and C**. It includes the eight-route shell, shared repository, role preview, verified file storage, Scenario A’s projector operations, Scenario B’s task completion and paid-expense evidence, and Scenario C’s October review, evidence drilldown, live CSV, printable summary, and Leadership handoff. This is not broad operational CRUD: other asset/facility/vendor/task forms, general financial correction flows, unrelated exports, and production integrations remain planned. Read `implementation-status.json` for exact evidence and remaining hosted-preview checks.

## Read the right context

1. Read this file and `setup.md` before the first change.
2. Read `domain.md` before implementing records, selectors, repositories, or commands. Consult `data/database-field-map.json` for actual proposed SQL names; frontend aliases are not SQL columns.
3. Read `access.md` before changing navigation, projections, business commands, document downloads, role preview, or Team & access. `src/auth/role-policy.ts` is the single policy catalog.
4. Read `styles.md` and `components.md` before adding UI. Reuse `src/components/omj.tsx`, `src/components/omj.css`, and `design/tokens.css`.
5. Read `workflows.md` with `content/guided-workflows.json` for connected journeys. Use `content/ui-copy.json` for labels, errors, and confirmation text.
6. Read `acceptance.md` and the relevant entries in `validation/acceptance-scenarios.json` before declaring a pass complete.
7. Use `brief/OM_Journey_Figma_Make_Master_Prompt.txt` for the full product requirements and `brief/OM_Journey_Role_Access_Figma_Prompt.txt` for role preview. Use `public/references/` and the role-access design links for composition guidance.

Do not paste every source into every prompt. Open the relevant source files and preserve their contracts. Explicit new user decisions take priority. For the same subject, the exact database mapping controls SQL names, `domain.md` controls implementation rules, `design/tokens.json` controls finalized visual tokens, and the full brief controls module behavior. The provisional secondary text color in the original brief is superseded by `#526A83` for readability; selected navigation remains `#E5EFF9`.

## Ordered build passes

1. **Application foundation:** implemented and stabilized in source; preserve its current-state transactional repository, validated fixture bytes, explicit durable/session state, command guards, and reset rollback behavior.
2. **Operational records:** Scenario A’s connected asset journey and Scenario B’s bounded task completion are implemented; continue with the remaining Assets, Facilities, Vendors, and Maintenance forms only in later scoped work.
3. **Financial evidence:** Scenario B’s genuine invoice preview/download and atomic idempotent paid-expense posting are implemented. General evidence CRUD, void/correction UI, and production storage remain later work.
4. **Reports and guided demos:** Scenario C’s authorized financial filters, evidence drilldown, exact CSV/print agreement, read-only Leadership review, and monthly-activity guide are implemented. Broader module exports and remaining Overview/report enhancements are later work.
5. **Verification:** run the checks that exercise the changed behavior, repair concrete defects, and report what was executed versus what remains untested.

Maintain a short `implementation-status.json` with each pass's actual status and evidence. Do not mark user workflows complete because the page looks finished. A primary action must operate on the shared repository and show success only after commit. Keep implementation notes in the workbench or project files, outside normal parish workflows.

## Boundaries

Use fictional St. Mark Parish data. Reuse upstream OM identities and future authorization; the six fictional role-preview presets are not new Journey-owned users or production roles. Use Leadership for financial read-only demonstrations and Elena for operational read-only demonstrations. Production backend, authentication, protected storage, deployment, and database migration remain integration work. Do not add accounting, payments, banks, payroll, recurring schedules, approvals, budgets, cemetery mapping, or parish-history/people timelines to this basic demo.
