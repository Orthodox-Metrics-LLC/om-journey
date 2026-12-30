# Standalone Journey development database

The pilot runs in `om_church_46_dev` on om-devdb. It adds ten InnoDB tables and one version row. It leaves existing registers, calendar, cemetery, accounts, grants and the empty parish 296 database untouched. Account IDs identify the operator. Parish people have separate identifiers.

## Applying the pilot

Run from the repository root of a reviewed checkout on om-devdb. The first command reads metadata. The second backs up a fresh development database, checks the dump and its checksum, installs the ten tables and checks the result. Pause concurrent schema edits for the duration of the backup and migration. Keep the root-only backup on the database host and use the usual parish data retention process.

```bash
sudo bash server/mariadb/install-dev.sh --check
sudo bash server/mariadb/install-dev.sh --apply
```

Expect schema version 1 and a PASS result. A second --apply validates the installation and repeats the rollback test without running DDL or changing the backup. The backup is a logical dump under /var/backups/om-journey-dev. Its automated checks verify the completion marker, register definitions and file digest. The smoke test rolls back its synthetic data. MariaDB commits each DDL statement separately. If a statement fails, stop and compare the existing objects against the migration before repairing a partial installation. Never rerun with errors ignored. The migration refuses to overwrite existing Journey objects.

## Application integration

The module opens no listeners. Mount `createParishOperator({pool, lookup, origin, planTurn})` from `operator.cjs` on om-devapps only within the authenticated development application. Route POST requests under `/api/journey/operator/` to it before body parsing. Use the exact HTTPS origin of that app. Do not enable credentialed cross-origin requests. The server must resolve the current session for each lookup. Do not connect the fictional preview or its role headers.

- Inject a dedicated mysql2/promise pool with verified TLS and a restricted account for this development schema. The service needs SELECT and INSERT for the relevant Journey tables, with SELECT on the version row for the transaction lock. Keep DDL and other schemas outside this account.
- `lookup(req)` revalidates the server session, current user, parish assignment and purchased access. It returns null for missing access. A successful result supplies `verified: true`, `entitled: true`, `environment: 'development'`, numeric `userId`, `churchId: 46` and a server-derived `capabilities` array. No login, membership mapping or entitlement is provisioned by this migration.
- Capabilities are `people.manage` for families and people, `vendors.create`, `facilities.create`, `assets.create` and `facilities.read` for linking assets. Never infer these permissions from a role name alone.
- The UI integration in Journey PR #9 provides the separate ParishOperator component and a server-side `planTurn` function. The planner proposes changes. A reviewed submission uses the application's own command service. Reuse the operation UUID for the same request when verifying an interrupted save. Receipts, audit entries and any membership history commit with that save.
- `validation/run-journey-db.sh` is a disposable CI fixture. Its root socket, fixture identity and sample rows belong only to that isolated container.

This pilot covers new households, people, vendors, facilities and inventory assets. Finance, scheduling, ministries and other domains still require persistence and authorization work. No automatic deployment or migration runs at application startup.

## Application connection check

Run `node server/mariadb/dev-store.cjs` as the development service account on om-devapps with mysql2/promise installed. This reads connection metadata and the parish schema version. It refuses to run from other hosts. The API can pass the pool from `openDevelopmentStore(file)` to `createParishOperator`. Keep the demo separate.

Use a protected JSON credential at `/etc/om-journey/parish-db.json` or set `JOURNEY_DB_CREDENTIAL` to the absolute path of a systemd credential. Its fields are `host` (the certificate name of om-devdb), `user`, `password` and `ca` (the trusted CA certificate in PEM format). Keep this file owned by root or the service account, mode 0600 or 0640 with a dedicated service group. Never put it in the repository, logs or the Vite environment.

Use a dedicated TLS-only account restricted to the development app host. The check expects these direct grants inside om_church_46_dev.

| Tables | Privileges |
| --- | --- |
| journey_parish | SELECT |
| journey_households, journey_people, journey_facilities, journey_command_receipts | SELECT, INSERT |
| journey_audit, journey_membership_history, journey_vendors, journey_assets | INSERT |

The other Journey table (relationships) has no handler yet. The installer does not create a user, change privileges or alter existing services.
