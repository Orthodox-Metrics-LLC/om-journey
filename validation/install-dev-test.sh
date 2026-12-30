#!/usr/bin/env bash
# All clients, fixture SQL and installer calls run inside a disposable MariaDB
# container with no network, host database socket, host backup or persistent data.
set -euo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
installer=/review/server/mariadb/install-dev.sh
image=mariadb:11.8.6
mounts=()
for path in server/mariadb/install-dev.sh server/mariadb/001-parish.sql validation/001-parish-smoke.sql; do
  mounts+=(--mount "type=bind,source=$root/$path,target=/review/$path,readonly")
done

id=$(docker run --detach --rm --network none --hostname om-devdb \
  --tmpfs /var/lib/mysql --tmpfs /var/backups:mode=0700 "${mounts[@]}" \
  --env MARIADB_ALLOW_EMPTY_ROOT_PASSWORD=1 "$image")
trap 'docker stop "$id" >/dev/null || true' EXIT
for ((i=0; i<60; i++)); do
  if docker exec "$id" healthcheck.sh --connect --innodb_initialized; then break; fi
  sleep 2
done
(( i < 60 )) || { echo 'MariaDB failed to start.' >&2; exit 1; }

fixture() { docker exec -i --user 0 "$id" mariadb --no-defaults --protocol=socket --user=root --batch -N "$@"; }
run_installer() { docker exec --user 0 "$id" bash "$installer" "$@"; }
expect_refusal() {
  local reason=$1 output
  shift
  if output=$("$@" 2>&1); then echo "Expected refusal: $reason" >&2; exit 1; fi
  [[ $output == *"$reason"* ]] || { printf 'Unexpected failure: %s\n' "$output" >&2; exit 1; }
}

expect_refusal 'local host must be om-devdb' docker run --rm --network none \
  --hostname another-host "${mounts[@]}" --entrypoint bash "$image" "$installer" --apply
expect_refusal 'Run locally as root' docker exec --user 65534 "$id" bash "$installer" --apply
expect_refusal 'Usage:' run_installer --apply --check
expect_refusal 'Unknown database' run_installer --apply

fixture <<'SQL'
CREATE DATABASE om_church_46_dev;
CREATE DATABASE om_church_296_dev;
USE om_church_46_dev;
CREATE TABLE baptism_records (id INT PRIMARY KEY) ENGINE=InnoDB;
CREATE TABLE marriage_records (id INT PRIMARY KEY) ENGINE=InnoDB;
INSERT INTO baptism_records VALUES (111);
SQL
expect_refusal 'dev registers' run_installer --apply
fixture om_church_46_dev -e 'CREATE TABLE funeral_records (id INT PRIMARY KEY) ENGINE=InnoDB;'
run_installer
run_installer --check
docker exec "$id" test ! -e /var/backups/om-journey-dev
docker exec "$id" mkdir -m 0755 /var/backups/om-journey-dev
expect_refusal 'root-only backup' run_installer --apply
docker exec "$id" chmod 0700 /var/backups/om-journey-dev
[[ $(fixture -e "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='om_church_46_dev'") == 3 ]]

first=$(run_installer --apply)
printf '%s\n' "$first"
[[ $first == *'Verified restricted backup'* && $first == *$'PASS\t'* ]]
docker exec -i --user 0 "$id" bash -eu <<'BACKUP'
cd /var/backups/om-journey-dev/om_church_46_dev-*
[[ $(stat -c '%u:%a' .) == 0:700 ]]
[[ $(stat -c '%u:%a' om_church_46_dev.sql) == 0:600 ]]
[[ $(stat -c '%u:%a' SHA256SUMS) == 0:600 ]]
sha256sum -c SHA256SUMS
mariadb --no-defaults --protocol=socket --user=root -e 'CREATE DATABASE journey_backup_probe;'
mariadb --no-defaults --protocol=socket --user=root journey_backup_probe < om_church_46_dev.sql
BACKUP
[[ $(fixture journey_backup_probe -e 'SELECT id FROM baptism_records;') == 111 ]]
[[ $(fixture -e "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='journey_backup_probe'") == 3 ]]

fixture om_church_46_dev -e "INSERT INTO journey_households(church_id,id,name,registered_on)
  VALUES (46,UUID(),'Synthetic household',CURRENT_DATE);"
run_installer --check
second=$(run_installer --apply)
printf '%s\n' "$second"
[[ $second == *'Skipping backup and DDL'* && $second == *$'PASS\t'* ]]
docker exec "$id" bash -ec 'cd /var/backups/om-journey-dev/om_church_46_dev-* && sha256sum -c SHA256SUMS'
[[ $(fixture om_church_46_dev -e 'SELECT id FROM baptism_records;') == 111 ]]
[[ $(fixture -e "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='om_church_296_dev'") == 0 ]]
[[ $(fixture -e "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='om_church_46_dev'") == 13 ]]
[[ $(fixture om_church_46_dev -e "SELECT
  (SELECT COUNT(*) FROM journey_households)=1 AND
  (SELECT COUNT(*) FROM journey_households WHERE name='Synthetic household')=1 AND
  (SELECT COUNT(*) FROM journey_people)=0 AND
  (SELECT COUNT(*) FROM journey_membership_history)=0 AND
  (SELECT COUNT(*) FROM journey_command_receipts)=0 AND
  (SELECT COUNT(*) FROM journey_audit)=0;") == 1 ]]

fixture om_church_46_dev -e 'UPDATE journey_parish SET schema_version=2;'
expect_refusal 'schema version marker' run_installer --check
expect_refusal 'schema version marker' run_installer --apply
fixture om_church_46_dev -e 'UPDATE journey_parish SET schema_version=1; RENAME TABLE journey_assets TO fixture_assets;'
expect_refusal 'Incomplete or unexpected' run_installer --apply
# A correct count with a substituted table must also fail.
fixture om_church_46_dev -e 'RENAME TABLE fixture_assets TO journey_unexpected;'
expect_refusal 'Incomplete or unexpected' run_installer --check
expect_refusal 'Incomplete or unexpected' run_installer --apply
echo 'PASS: local installer safeguards, backup restore, migration, repeat application and rollback.'
