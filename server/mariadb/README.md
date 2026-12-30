# Standalone Journey development database

The pilot runs in `om_church_46_dev` on om-devdb (.243). It adds ten InnoDB tables and one version row. It leaves existing registers, calendar, cemetery, accounts, grants and the empty parish 296 database untouched. Account IDs identify the operator. Parish people have separate identifiers.

## Applying the pilot

Use a reviewed checkout on om-devdb, with a verified backup or snapshot of parish 46. Run from the repository root as a database administrator. The first command creates the tables. Run the smoke test in a fresh session after successful installation.

```bash
sudo mariadb --protocol=socket om_church_46_dev < server/mariadb/001-parish.sql &&
sudo mariadb --protocol=socket om_church_46_dev < validation/001-parish-smoke.sql
```

Expect schema version 1 and a PASS result. The smoke test rolls back its synthetic data. MariaDB commits each DDL statement separately. If a statement fails, stop and compare the existing objects against the migration before repairing a partial installation. Never rerun with errors ignored. The migration refuses to overwrite existing Journey objects.

## Application integration

The module opens no listeners. Mount `createParishOperator({pool, lookup, origin, planTurn})` from `operator.cjs` on om-devapps (.204) only within the authenticated development application. Route POST requests under `/api/journey/operator/` to it before body parsing. Use the exact HTTPS origin of that app. Do not enable credentialed cross-origin requests. The server must resolve the current session for each lookup. Do not connect the fictional preview or its role headers.

- Inject a dedicated mysql2/promise pool with verified TLS and a restricted account for this development schema. The service needs SELECT and INSERT for the relevant Journey tables, with SELECT on the version row for the transaction lock. Keep DDL and other schemas outside this account.
- `lookup(req)` revalidates the server session, current user, parish assignment and purchased access. It returns null for missing access. A successful result supplies `verified: true`, `entitled: true`, `environment: 'development'`, numeric `userId`, `churchId: 46` and a server-derived `capabilities` array. No login, membership mapping or entitlement is provisioned by this migration.
- Capabilities are `people.manage` for families and people, `vendors.create`, `facilities.create`, `assets.create` and `facilities.read` for linking assets. Never infer these permissions from a role name alone.
- The UI integration in Journey PR #9 provides the separate ParishOperator component and a server-side `planTurn` function. The planner proposes changes. A reviewed submission uses the application's own command service. Reuse the operation UUID for the same request when verifying an interrupted save. Receipts, audit entries and any membership history commit with that save.
- `validation/run-journey-db.sh` is a disposable CI fixture. Its root socket, fixture identity and sample rows belong only to that isolated container.

This pilot covers new households, people, vendors, facilities and inventory assets. Finance, scheduling, ministries and other domains still require persistence and authorization work. No automatic deployment or migration runs at application startup.
