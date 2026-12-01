# Capture the missing Scenario B evidence

A previous summary is not a rerun of the standalone verifier. Do **one fresh test run**; do not reconstruct missing stages from the final database. This helper is optional, runs in the test process, and adds nothing to the production app.

1. Use the actual revision being reviewed. Record the full commit or exact source ZIP digest and which compiled build was served. Open it with Playwright in a new, disposable browser context using only fictional St. Mark data. Use local loopback or a reserved test origin routed solely to the local build; never attach to a normal user profile, Figma session, or live parish database. Ensure the demo is in durable storage mode.
2. In the current source, confirm the example storage contract (historically database `om-journey-demo-v1`, object store `state`, key `current`). Pass an explicit `storage:{database,store,key}` if it changed. The helper reads those records in a readonly transaction. It writes no browser data; it saves private files only under the chosen local output directory.
3. Import `createScenarioBCapture` into the **existing browser acceptance harness**. The following lines are observer placements; supply the real test's actions, waits and command receipts. Do not copy these illustrative variable names into the production app. Wait for the successful, persisted action, not simply a click. Use no other edits in this profile during the sequence.

```js
// Adjust the import path to the test file's location.
import {createScenarioBCapture} from './capture-scenario-b.mjs';
const run = await createScenarioBCapture({
  outputRoot: './test-artifacts', buildIdentity: actualBuildIdentifier,
  expectedOrigin: localBuiltAppOrigin,
});
await run.capture(page, 'before');  // fixture ready; 501 still in progress
// Jordan actually completes 501; wait for commit.
await run.capture(page, 'completed');
// Maria actually attaches the canonical 65,059-byte PDF; wait for commit.
await run.capture(page, 'attached', {invoiceId: actualReturnedInvoiceId});
// Check Cancel/Escape as part of the UI test. Confirm the paid expense; wait for commit.
await run.capture(page, 'posted', {expenseId: actualReturnedExpenseId});
// Actually retry the same posting on the same invoice; await its result.
await run.capture(page, 'retried', {retryExpenseId: actualRetryResultId});
const evidencePath = await run.finish();
```

Use returned string IDs from the action/receipt (including persisted guide bindings where tied to the actual successful action). Do not derive them by incrementing the maximum ID or assuming IDs from Scenario A. The retry ID must come from a real retry response. A refresh, visiting “View expense,” or recopying the first posting result is not a retry.

4. Run the **original unchanged Scenario B checker**. This kit includes a byte-identical verifier and manifest from the previous handoff, with their relative paths preserved. From the root of the unpacked Scenario C kit:

```sh
node validation/scenario-b-original/validation/verify-scenario-b.mjs /path/to/new-run/evidence.json --expect-seed-finance
```

Preserve the five JSONs, evidence.json, capture-info.json, exact CLI output and exit code together; retain only fictional test data. A run starting after completed Scenario A also supports the seed-finance flag if the ledger is unchanged. If the baseline finance ledger deliberately differs, omit that flag and record the starting conditions. Capture or supply the separate evidence for actual downloaded bytes, roles, fault injection, concurrent posting and the hosted preview.

If the real browser harness cannot issue a retry or observe its returned ID, do not expose a debug command to the visitor. Perform all five captures in a **separately identified** existing repository integration test using its real commands and fresh snapshots of the same repository instance. Save the eight business collections and document-policy metadata at the same five boundaries in the same JSON shape, plus the actual invoice/expense/retry IDs. Run the original verifier on that independent set. Do not splice repository-test states into a browser-run set. Never turn an unavailable phase into a pass. A successful fresh run closes the evidence gap for that build; it does not retroactively reproduce the missing historical files.
