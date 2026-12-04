# OM Journey operator UI refresh

The existing application has been improved in place. Parish modules, original operations, guided workflows, permissions, approval rules and local storage contracts remain available. The latest merged change that hides database timestamps in parish views is retained.

## Everyday operator improvements

The home screen now prioritizes role-visible requests, service assignments, upcoming parish events and quick workspace access instead of a large introductory banner. Requests link into their actual workspaces; worship requests open the selected record directly. Counts are calculated from the current role’s permitted collections, not from hidden records. The displayed November 4, 2026 date is explicitly the fictional demonstration reference date.

Navigation is grouped into Parish life, Administration, Parish operations, and Guides & help. Groups remember open/closed preferences in this browser and reveal an active destination automatically. Use **Ctrl+K** or **Command+K** to find a permitted workspace. Arrow keys move through results, Enter opens a result and Escape closes the search. The mobile menu supports keyboard navigation and returns focus when closed.

The shared visual system uses Inter typography, teal/navy navigation, restrained gold branding, clearer heading hierarchy, consistent controls and semantic status badges. Light and dark modes cover the shared shell, parish pages and original operations. Wide records scroll inside their own table areas instead of stretching the whole page; financial filters wrap at tablet widths.

Shared parish tables provide ascending, descending and original-order sorting on supported scalar columns. Compact rows reduce vertical spacing. Larger tables offer optional 25/50/100-row pagination, while retaining **All** as the initial view so existing records and actions remain visible. Sorting and paging change only the display; they do not reorder stored records or change export/approval scope.

People & Households now has clearer identities and contact details, compact directory filters, grouped profile/registration forms, household context, import stages, merge comparisons and correction comparisons. Stewardship puts contributions, cash/check reconciliation and financial requests before less frequent administration, while retaining exact-cent calculations and explicit posting/approval controls. Ministries emphasizes applications, roster and service scheduling. Events has a focused detail workspace, clearer calendar filters and registration context. Communications groups composition, audience preview and draft/send steps. Orthodox administration separates queue, request detail, clergy decisions and references. My Parish prioritizes personal notifications, family, events and service. Forms & Requests clarifies intake, assignment, review and owner-domain handoffs.

## Validation and repeatable commands

The refresh passes TypeScript checking, production compilation, 342 automated regressions, five compiled-preview/Linux-LAN deployment checks, and the unchanged original data validator’s 2,433 checks. An earlier complete integrated Chrome acceptance run passed all 15 workflows with no page errors. Those workflows cover record creation, Excel import and merge, ministry scheduling, event registration, contribution reconciliation/posting, downloads, clergy requests, simulated messaging, independent approvals, nine roles, original routes and process-restart persistence.

The final business-workflow rerun was stopped by the operator after its first 12 workflows passed with no recorded failures or page errors. Its report is incomplete (12/15), and the stopped run was not restarted. Do not treat that final rerun as a complete acceptance pass; the earlier complete evidence is in ignored `validation/.tmp/operator-ui/acceptance-artifacts/browser-verification.json`.

The final dedicated operator UI Chrome suite passed all 12 checks with no page errors: workspace search, remembered navigation groups, sorting/density/paging, direct request links, role-scoped search, mobile focus behavior, primary-button contrast and theme persistence. Its five viewport checks cover all 18 workspaces at 320, 390, 768, 1024 and 1440 pixels (90 route/viewport combinations). These are targeted functional and accessibility checks, not a claim of a complete accessibility audit.

Run from the repository root using the installed project dependencies:

```sh
npm run typecheck
npm test
npm run build
npm run test:deployment
npm run test:operator-ui
```

`test:operator-ui` starts and stops an isolated loopback Vite/API process on port 5193, uses a new temporary JSON store and a fresh Chrome context, and writes its report/screenshots under ignored `validation/.tmp/operator-controls-*`. Set `OM_UI_TEST_PORT` to change that test port or `CHMS_TEST_BROWSER=msedge` to use installed Edge.

To run the original business workflows without replacing tracked historical screenshots, set `CHMS_TEST_ARTIFACTS` to an ignored output directory, then run `npm run test:browser`. That runner also uses temporary JSON and an isolated browser context. `CHMS_TEST_PORT` changes its default port 5189.

## Local preview and preservation

The requested preview is **http://192.168.1.77:5188/parish**. It is still plain local: no Manus-managed infrastructure, cloud migration, Linux deployment, live email/payment connection or Cemetery change was introduced.

This working copy’s preview uses its ignored `.data/chms-demo.json`, initialized from the existing original source store only when absent. The original source directory, its JSON and backup, and the operator’s origin/profile-bound IndexedDB were not reset or overwritten. Automated tests use different temporary stores and fresh browser contexts; test records are not added to the LAN preview.

The role selector remains a fictional demonstration identity, not production authentication. Existing financial approvals and clergy decisions remain explicit. Email/SMS, payment, publication and external adapters remain simulations or unconnected services. Deployment/security and two-store backup requirements remain documented in [DEPLOYMENT.md](../DEPLOYMENT.md) and [RUN_LOCAL.md](../RUN_LOCAL.md).

## Interface references

The implementation reuses the application’s inline SVG icon language and bundled Inter fonts; no external images or new runtime dependencies were needed. Layout decisions were informed by [Carbon’s data-table guidance](https://www.carbondesignsystem.com/building-blocks/core/components/data-table) and [oneSlash’s lightweight SVG iconography guidance](https://designsystem.oneslash.io/design-tokens/iconography).
