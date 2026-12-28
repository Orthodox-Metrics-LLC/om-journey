# OM Journey — Orthodox parish management

The original OM Journey React operations app is expanded in place with a connected fictional Orthodox Church Management System. Major local domains include People & Households, Stewardship/Finance, Ministries, Events, Communications, Orthodox administration, My Parish self-service, and Forms/Workflows. Original operations and guided A/B/C/access workflows remain available.

[Parish life guide](docs/parish-life.md) covers the new home screen, family welcome, calendar, Sunday service plan and Remembrance. Open the app at `/` for the parish workspace or `/overview` for operations.

**My products** opens [OM Journey on Orthodox Metrics](https://orthodoxmetrics.com/om-journey/products) in the same tab. Select it in navigation or use the workspace search. Sign in on the HTTPS account page with your existing Orthodox Metrics account. Your parish and access come from that account. The local role selector controls fictional data only. The link sends no local records, search terms, role headers or return URL.

**[Start the local preview](RUN_LOCAL.md#preview-the-parish-workspace)** in a separate checkout of `main`. Once Vite is running, open [Parish home](http://127.0.0.1:5188/parish) or [Operations](http://127.0.0.1:5188/overview). The setup guide also covers the machine-specific LAN example, both data stores and validation.

**[Automatic updates after a merge](DEPLOYMENT.md#automatic-updates-after-a-merge)** can be enabled once on the existing Journey LAN server. It checks for merged pull requests, builds separately and restores the prior release if verification fails.

**Linux LAN deployment:** [DEPLOYMENT.md](DEPLOYMENT.md) explains installation at `192.168.1.203:/var/www/om-journey`, the systemd/Nginx templates, the built UI plus local API, storage preservation, updates and rollback. This is a fictional LAN demonstration, not a production-security claim; no remote deployment has been performed.

**Operator UI refresh:** [Operator experience notes](docs/operator-ui-refresh.md) describe grouped navigation, keyboard workspace search, actionable dashboards, improved forms and records, sortable tables, responsive layouts, and repeatable isolated UI checks. All eight parish domains and the original operations remain available.

Read the [implementation handoff](docs/implementation-handoff.md), [feature matrix](docs/feature-matrix.md), [editable matrix](docs/feature-matrix.csv), [architecture](docs/architecture-and-data-model.md), [preservation report](docs/preservation-report.md), [domain verification](docs/domain-verification.md), [workflow verification](docs/workflow-verification.md) and [production gaps](docs/production-readiness.md). Historical Figma/project/owner documents remain retained; their dated limitations do not replace the latest authorized ChMS scope or final evidence.

## Earlier local verification

342 regression tests pass, including all 77 original tests and four new table-view tests. Typecheck/build and five compiled-preview deployment checks pass; the unchanged original Python validator passes 2,433 checks and verifies twelve actual sample files. The final operator-control suite passed all 12 checks, including keyboard/navigation/table behavior and 18 routes at five viewport sizes (90 route/viewport combinations), with no page errors.

An earlier complete integrated run passed all 15 business browser checks: the twelve requested UI journeys, an explicit reusable-intake handoff, light/dark desktop/tablet/mobile with nine roles/21 routes, and an isolated process restart retaining 22 created records. The final business rerun was stopped by the operator after 12 passing workflows, with no recorded failures; that rerun remains incomplete and was not restarted. Current generated UI evidence stays under ignored `validation/.tmp/` rather than replacing historical artifacts.

## Important boundaries

This is a **functional local demonstration**, not production parish software. All parish data is fictional. The role selector and demo headers are not authentication. Payments, delivery, external OM Records authorization and publication are simulations/adapters. Management finance is not a full GL or certified fund accounting; calendar fixtures are not authoritative. No production deployment, live parish connection, infrastructure move or Cemetery change was performed.

Original operations remain in origin-bound browser IndexedDB; new ChMS records use local atomic JSON. The source archive excludes both live stores, user uploads, dependencies and generated builds. Do not mistake it for a live-data backup, reset either store for testing, or deploy static `dist/` as if it contained the local API.
