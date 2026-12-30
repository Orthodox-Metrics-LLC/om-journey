# Standalone Journey development database

The pilot runs in `om_church_46_dev` on om-devdb. It adds ten InnoDB tables and one version row. It leaves existing registers, calendar, cemetery, accounts, grants and the empty parish 296 database untouched. Account IDs identify the operator. Parish people have separate identifiers.

## Development entry

Use the [signed-in parish workspace](../../parish/README.md) with the existing church 46 module schema. Skip the bootstrap below on systems that already have module schema 2. The original ten-table check intentionally rejects extended schemas.

## Applying the pilot to a fresh development fixture

Run from the repository root of a reviewed checkout on om-devdb. The first command reads metadata. The second backs up a fresh development database, checks the dump and its checksum, installs the ten tables and checks the result. Pause concurrent schema edits for the duration of the backup and migration. Keep the root-only backup on the database host and use the usual parish data retention process.

```bash
sudo bash server/mariadb/install-dev.sh --check
sudo bash server/mariadb/install-dev.sh --apply
```

Expect schema version 1 and a PASS result. A second --apply validates the installation and repeats the rollback test without running DDL or changing the backup. The backup is a logical dump under /var/backups/om-journey-dev. Its automated checks verify the completion marker, register definitions and file digest. The smoke test rolls back its synthetic data. MariaDB commits each DDL statement separately. If a statement fails, stop and compare the existing objects against the migration before repairing a partial installation. Never rerun with errors ignored. The migration refuses to overwrite existing Journey objects.

## Application integration

The module opens no listeners. Mount `openParishOperator({credentialFile, appOrigin, access, planTurn})` from `development.cjs` on om-devapps only within the authenticated development application. Route POST requests under `/api/journey/operator/` to it before body parsing. Use the exact HTTPS origin of that app. Do not enable credentialed cross-origin requests. The server must resolve the current session for each lookup. Do not connect the fictional preview or its role headers.

- The returned `handle` is a Node request handler. Invoke `close()` on shutdown. The factory opens a protected development store and injects the server lookup. Supply the development authority's HTTPS origin as `access.origin`, plus `getSession(req)` (current user ID and access token), `getServiceToken()` (a separate product-check credential) and `membershipFor(userId, churchId)` (verified active development assignment and capabilities). No credential is supplied by the browser's request body.
- The lookup calls the OMAI Journey identity endpoint and the user-specific product check for parish 46. Enrollment, suspension, membership and the role's permitted actions must come from the trusted authorities. Unconfigured providers, missing grants or expired tokens deny access. No preview or staging fallback is used.
- `lookup(req)` revalidates the server session, current user, parish assignment and purchased access. It returns null for missing access. A successful result supplies `verified: true`, `entitled: true`, `environment: 'development'`, numeric `userId`, `churchId: 46` and a server-derived `capabilities` array. No login, membership mapping or entitlement is provisioned by this migration.
- Capabilities are `people.manage` for families and people, `vendors.create`, `facilities.create`, `assets.create` and `facilities.read` for linking assets. Never infer these permissions from a role name alone.
- The signed-in UI integration provides the separate ParishOperator component and a server-side `planTurn` function. The planner proposes changes. A reviewed submission uses the application's own command service. Reuse the operation UUID for the same request when verifying an interrupted save. Receipts, audit entries and any membership history commit with that save.
- `validation/run-journey-db.sh` is a disposable CI fixture. Its root socket, fixture identity and sample rows belong only to that isolated container.

This pilot covers new households, people, vendors, facilities and inventory assets. Finance, scheduling, ministries and other domains still require persistence and authorization work. No automatic deployment or migration runs at application startup.

## Provisioning a database login

Provision only after the schema has passed the smoke test. The next command requires a separate DBA decision. Run locally on om-devdb with the exact private IPv4 source for om-devapps in APP_IPV4.

```bash
sudo bash server/mariadb/provision-dev.sh --check "$APP_IPV4"
sudo bash server/mariadb/provision-dev.sh --create "$APP_IPV4"
sudo bash server/mariadb/provision-dev.sh --check "$APP_IPV4"
```

The command generates a protected credential at `/var/lib/om-journey-dev/parish-db.json` and creates the locked database account `om_journey_46_dev`. It unlocks the account only after all table grants succeed. Existing credentials and accounts are never overwritten. Inspect a partial provisioning attempt locally before retrying. Keep both hosts' credentials private and use the established protected transfer channel. A database login alone cannot start a Journey user session.

## Application connection check

Run `node server/mariadb/dev-store.cjs` as the development service account on om-devapps with the native mariadb@3.5.2 driver installed. This reads connection metadata and the parish schema version. It refuses to run from other hosts. The API can pass the pool from `openDevelopmentStore(file)` to `createParishOperator`. Keep the demo separate.

Use a protected JSON credential at `/etc/om-journey/parish-db.json` or set `JOURNEY_DB_CREDENTIAL` to the absolute path of a systemd credential. The provisioned fields are `host`, `address` (the app host's source IPv4 address), `user` and `password`. With MariaDB 11.8 and its automatically generated certificate, the native driver uses [MariaDB zero-configuration SSL](https://mariadb.com/docs/connectors/mariadb-connector-nodejs/node-js-connection-options) with `ssl: true`. A separately managed credential with a `ca` certificate in PEM format selects the mysql2/promise path with hostname verification. Each pool checkout verifies the matched account, transport, grants and schema version. Keep this file owned by root or the service account, mode 0600 or 0640 with a dedicated service group. Never put it in the repository, logs or the Vite environment.

Use a dedicated TLS-only account restricted to the development app host. The check expects these direct grants inside om_church_46_dev.

| Tables | Privileges |
| --- | --- |
| journey_parish | SELECT |
| journey_households, journey_people, journey_facilities, journey_command_receipts | SELECT, INSERT |
| journey_audit, journey_membership_history, journey_vendors, journey_assets | INSERT |

The other Journey table (relationships) has no handler yet. Only the separate provisioning script creates a login. Neither script restarts or reconfigures the preview.
