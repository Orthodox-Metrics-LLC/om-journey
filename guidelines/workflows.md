# Connected journeys

`content/guided-workflows.json` is the canonical declarative plan: three flows, 23 steps, exact seed bindings, validation conditions, and receipts. It is not itself an executable walkthrough engine. Implement the engine against persisted commands and actual rendered destinations.

Each run stores its own flowInstanceId, seed revision, created record bindings, and successful evidence receipts. Capture the IDs returned by persistence, not temporary form IDs. A Save click, timer, toast, menu selection, or Next button cannot satisfy a data-change step. Navigation steps require the expected record/tab to render. Export steps require real bytes or printable output built from the matching rows; do not claim an OS download finished merely because it was initiated.

## A. Register a parish asset

Create a Hall projector at Parish Hall with inventory code ELE-020, category Electronics, quantity 1 each, good condition. Attach a genuine warranty file. Navigate to the same asset from its facility. Mark its condition needs_repair, then create a task linked to that created asset and its facility. Capture every created ID. If ELE-020 already exists, offer resume or an explicit clean reset; never manufacture a second record to force a guide step.

**Implemented scope:** Jordan can complete this flow with the supplied verified warranty PDF, assign the returned repair task to Sam, and hand off assigned work. Sam can start, note, and complete only that task; Elena can inspect the operational result. The asset remains `needs_repair` until an authorized explicit update, and this flow creates no financial entry.

## B. Complete maintenance and record a paid expense

Start from the **November HVAC filter replacement task 501** at Parish Hall. Complete it using the demo clock. Upload a new November invoice linked to that task, the Hall HVAC asset and Garden State HVAC. Explicitly record a paid November expense of $650.00 in Maintenance, linking the same invoice to the returned transaction. Show the resulting November ledger/report and the task's related expense.

Clean-seed expected results: November income $3,200.00, expenses $850.00, net $2,350.00. The preexisting October invoice is document 706, completed task 509, transaction 617 for $650.00 on Oct 22. Preserve it. October totals remain unchanged. Idempotent retry must not create another $650 expense or another evidence object.

**Implemented scope:** Jordan completes task 501 without ledger mutation, then hands off to Maria. Maria explicitly stores the reviewed 65,059-byte PDF as finance-only evidence, sees the unposted state, confirms that payment was already made, and atomically links one returned expense ID. Retry and two-tab submission resolve the same IDs. Leadership can review the invoice, transaction, vendor, facility, and November report; Jordan, Sam, and Elena receive neutral unavailable-record responses for finance evidence. The guide receipt is `maintenanceExpense: { invoiceId?, expenseId? }`.

## C. Review monthly parish activity

Select October. Inspect the three Maintenance expenses totaling $6,250. Follow the October HVAC invoice to its existing transaction and completed task. Clear local filters before returning to the full October activity report. Export **18 posted activity rows**, with $32,410 income, $18,735 expenses and $13,675 net. Generate a readable printable summary from the same query. Preview read-only access and demonstrate that browsing/export works while write commands fail safely.

The bundled October expense-summary CSV has nine expense rows and is a static fixture. It is not the live 18-row activity export required by this journey.

**Implemented scope:** Maria can review the full October query, drill from the $6,250 Maintenance subtotal to entries 617/614/613, follow entry 617 through invoice 706 to task 509, and restore the full month. The screen, 11-column live CSV, and printable HTML share one deterministic tenant-scoped query ordered by date and lossless numeric ID. Export and print recheck financial-report access and persist sidecar receipts without changing business collections. Fr. Nicholas can use the same read-only tools; Operations and Viewer receive operational-only reports and Sam has no global Reports route.

## Resume and recovery

Users can pause guidance and explore. Resume uses captured IDs and rechecks evidence after refresh. Reopening, voiding, moving or deleting a required record may invalidate a step; explain the affected record rather than silently marking success. Restart resets progress only, leaving created records in place. Full demo reset is a separate explicit confirmation. Never seed over edits on route change or reload.

Expected clean-seed totals are assertions for a known scenario. If unrelated edits exist, show the actual current totals and explain the difference; do not change records to force expected numbers.
