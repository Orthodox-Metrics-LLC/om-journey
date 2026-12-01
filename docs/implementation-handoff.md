# OM Journey implementation handoff

**Change set:** OMJ-CHMS-FOUNDATION / OMJ-CHMS-001  
**Delivery:** plain-local fictional Orthodox parish demonstration, December 1, 2026.

The existing OM Journey React/Vite operations app has been expanded in place. No managed project was initialized, no production deployment or infrastructure migration was performed, and OM Cemetery remains untouched. The working copy is `C:\Users\npars\OneDrive\Documents\manus-latest\.work\om-journey\source`; the requested LAN preview is **http://192.168.1.77:5188/parish**, with original operations at `/overview`.

## Installation and entrypoints

Follow [RUN_LOCAL.md](../RUN_LOCAL.md) for pinned Node/pnpm installation, dependency restoration, start commands and validation. The package manager lockfile is authoritative. The original Figma source metadata, `public/` sample assets, app entrypoint, original source and fixtures are included in the source archive alongside new services/pages/tests/docs. Dependencies and generated build output are intentionally excluded.

Vite serves both the React app and local `/api/chms` middleware. A standalone static `dist/` deployment does **not** supply the ChMS API; do not treat `vite preview` or copied static assets as a production backend. Keep the same working-directory layout when starting the supplied local development service. Do not duplicate a healthy port-5188 listener.

## Source ownership

`src/App.tsx` remains the original application shell and operations implementation, with expanded navigation and ChMS routing/provider integration. Original `src/auth`, `src/data`, `src/domain`, `src/components`, design tokens, guided workflow content and `data/seed.json` retain their existing contracts.

`src/chms/core.ts` defines the shared record envelope, demo role grants, command cloning, audit and idempotency boundary. `registry.ts` registers eight actual domains and the operations catalog bridge once. `api.tsx`, `ChmsApp.tsx`, `ui.tsx` and `chms.css` compose the shared UI and nine role experiences. Each `src/chms/modules/` service owns its collections and concrete validation/projection; matching pages use those services. `people-excel.ts` supplies real bounded ExcelJS document-workbook IO.

`server/chms-api.ts` supplies same-origin API dispatch and a serialized atomic JSON store, including bounded Windows rename retries and fail-closed corrupt-storage handling. `operations-bridge.ts` synchronizes only safe booking catalog fields. `management-report.ts` reads authorized original/ChMS financial sources without reposting. Do not replay earlier one-off parent integration/repair scripts: the integration is already applied.

## Persistence and backups

There are **two distinct stores**. Original operations use browser IndexedDB `om-journey-demo-v1`; new ChMS data uses `.data/chms-demo.json` plus its rolling `.backup`. The source archive is **not a live-data backup**, and it contains neither store nor user uploads. The browser origin/profile matters for original data; a different IP, port or browser profile creates a different operations namespace. See [RUN_LOCAL.md](../RUN_LOCAL.md) for separate backup guidance.

The current main LAN preview was not reset or mutated by acceptance tests. Browser tests use a separate loopback origin, fresh context and unique `OM_CHMS_STORAGE_PATH`, then stop and restart only their own process to prove committed record persistence. Original fixtures are not overwritten by the expanded 300-person graph.

## Verification and packaging integrity

[Domain verification](domain-verification.md) records final tests and the F1–F5 repair disposition. [Workflow verification](workflow-verification.md) describes the twelve required UI journeys, extra reusable intake, responsive/role/route checks and disk restart proof. Current machine-readable evidence is under `validation/`; exact gate logs are retained in `validation/final-evidence/`.

The source manifest records every packaged payload file's relative path, byte length and SHA-256. The accompanying packaging verification checks archive CRCs, required entrypoints/assets/configuration, exclusion of runtime/dependencies, and byte-for-byte agreement with the included manifest. These integrity checks do not claim a fresh dependency install or a production deployment on another computer.

Earlier source checkpoint and original complete input archive remain retained separately. The incomplete early checkpoint is not silently promoted into the runnable final handoff. Historical failed browser captures are excluded from the final source package; current successful screenshots and actual fictional downloads are included.

## Documentation map

- [Feature matrix](feature-matrix.md): implemented local scope, preserved features, simulations and remaining adapters.
- [Architecture/data model](architecture-and-data-model.md): shared graph, storage, permissions and original-store bridges.
- [Preservation report](preservation-report.md): original inventory, baselines, backup limits and post-integration evidence.
- [Domain verification](domain-verification.md): final regression/security/money/workbook/HTTP evidence and repaired findings.
- [Workflow verification](workflow-verification.md): real UI controls, returned IDs, downloads and restart proof.
- [Production gaps](production-readiness.md): identity, migration/storage, providers, Orthodox calendar/records and operational readiness.
- [Excel adapter](excel-adapter.md): official library references, bounded worksheet behavior and hostile-document limitations.
- [Benchmark synthesis](benchmark-synthesis.md) and [seven official-source reports](benchmarks/): product concepts and citations used in the design.
- [Eight domain contracts](modules/): concrete services, fields, transitions, projections and intentionally limited features. Owner-only earlier validation sections are historical; final integration evidence supersedes those cutoffs.
- [Authoritative requirements](requirements/OMJ-CHMS-001.md) and [accepted plan](../plan.md): scope and preservation authority.

## Before any real parish or production use

Replace selectable demo headers with verified Keycloak/OM identity and OMAI entitlement mapping. Approve database/file migration and recovery before combining stores. Verify existing OM service contracts rather than introducing competing providers. Configure approved payments/communications/records/publishing only with explicit authorization. Retain priest-only reference confidentiality, independent finance review, exact immutable postings and profile/child privacy.

Complete security/dependency/hostile-upload review, real-device accessibility and browser testing, load/performance work, authoritative calendar integration, retention/audit governance, backups/restore exercises and a release plan. The app is a functioning **local demonstration**, not authenticated production software, a full GL, an authoritative liturgical calendar or an official sacramental register.

## Final source restore check

The complete archive was extracted into an isolated source-check directory and every payload checksum revalidated. The restored source passes strict typecheck and Vite build using the existing pinned dependencies through a temporary local junction. No clean dependency installation or new production service was tested. The junction is removed after checking; runtime/source data was not replaced. Exact evidence is validation/final-evidence/restored-source-check.json and its two logs. The final package contains this evidence and the finished checklist; archive CRCs, required entries and every payload checksum are reverified after those documentation updates.
