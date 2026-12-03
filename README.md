# OM Journey — Orthodox parish management

The original OM Journey React operations app is expanded in place with a connected fictional Orthodox Church Management System. Major local domains include People & Households, Stewardship/Finance, Ministries, Events, Communications, Orthodox administration, My Parish self-service, and Forms/Workflows. Original operations and guided A/B/C/access workflows remain available.

**Start here:** [RUN_LOCAL.md](RUN_LOCAL.md) for installation, local/LAN start commands, two-store backups and validation. The current requested preview is **http://192.168.1.77:5188/parish**, with original operations at `/overview`.

**Linux LAN deployment:** [DEPLOYMENT.md](DEPLOYMENT.md) explains installation at `192.168.1.203:/var/www/om-journey`, the systemd/Nginx templates, the built UI plus local API, storage preservation, updates and rollback. This is a fictional LAN demonstration, not a production-security claim; no remote deployment has been performed.

Read the [implementation handoff](docs/implementation-handoff.md), [feature matrix](docs/feature-matrix.md), [editable matrix](docs/feature-matrix.csv), [architecture](docs/architecture-and-data-model.md), [preservation report](docs/preservation-report.md), [domain verification](docs/domain-verification.md), [workflow verification](docs/workflow-verification.md) and [production gaps](docs/production-readiness.md). Historical Figma/project/owner documents remain retained; their dated limitations do not replace the latest authorized ChMS scope or final evidence.

## Current local verification

337 regression tests pass, including all 77 original tests. Typecheck/build pass; the unchanged original Python validator passes 2,433 checks and verifies twelve actual sample files. Fifteen browser checks pass: the twelve requested UI journeys, an explicit reusable-intake handoff, light/dark desktop/tablet/mobile with nine roles/21 routes, and an isolated process restart retaining 22 created records. Exact machine-readable evidence and UTF-8 logs are under `validation/`.

## Important boundaries

This is a **functional local demonstration**, not production parish software. All parish data is fictional. The role selector and demo headers are not authentication. Payments, delivery, external OM Records authorization and publication are simulations/adapters. Management finance is not a full GL or certified fund accounting; calendar fixtures are not authoritative. No production deployment, live parish connection, infrastructure move or Cemetery change was performed.

Original operations remain in origin-bound browser IndexedDB; new ChMS records use local atomic JSON. The source archive excludes both live stores, user uploads, dependencies and generated builds. Do not mistake it for a live-data backup, reset either store for testing, or deploy static `dist/` as if it contained the local API.
