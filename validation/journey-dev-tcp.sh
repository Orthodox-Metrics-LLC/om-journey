#!/usr/bin/env bash
# Disposable CI fixture. Both services use an internal Docker network with
# dynamically allocated addresses. Only the package install runs on the runner.
set +x
set -euo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
work=$(mktemp -d "${RUNNER_TEMP:?Set RUNNER_TEMP to a temporary directory}/journey-tcp.XXXXXXXX")
network='' db='' app=''
cleanup() {
  if [[ -n $app ]]; then docker rm -fv "$app" >/dev/null || true; fi
  if [[ -n $db ]]; then docker rm -fv "$db" >/dev/null || true; fi
  if [[ -n $network ]]; then docker network rm "$network" >/dev/null || true; fi
  rm -rf -- "$work"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP
npm install --prefix "$work" --ignore-scripts --no-fund --no-audit --no-package-lock mariadb@3.5.2
network=$(docker network create --internal "${work##*/}")
shared=(--detach --rm --network "$network" --log-driver none --workdir /review
  --mount "type=bind,source=$root/server/mariadb,target=/review/server/mariadb,readonly")
db=$(docker run "${shared[@]}" --hostname om-devdb --network-alias om-devdb \
  --network-alias om-devdb.om.internal --tmpfs /var/lib/mysql \
  --tmpfs /var/lib/om-journey-dev:mode=0700 --env MARIADB_ALLOW_EMPTY_ROOT_PASSWORD=1 \
  --env MARIADB_ROOT_HOST=localhost mariadb:11.8.6 --skip-name-resolve)
app=$(docker run "${shared[@]}" --hostname om-devapps --user root \
  --mount "type=bind,source=$work/node_modules,target=/review/node_modules,readonly" \
  --mount "type=bind,source=$root/validation/journey-dev-tcp.cjs,target=/review/validation/journey-dev-tcp.cjs,readonly" \
  --tmpfs /run/om-journey:mode=0700 --env JOURNEY_DB_CREDENTIAL=/run/om-journey/parish-db.json \
  node:24 sleep infinity)
ip=$(docker inspect --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$app")
[[ $ip =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || { echo 'Expected a single Docker IPv4 address.' >&2; exit 1; }

for ((attempt=0; attempt<60; attempt++)); do
  if docker exec "$db" healthcheck.sh --connect --innodb_initialized >/dev/null 2>&1; then break; fi
  sleep 2
done
(( attempt < 60 )) || { echo 'Disposable MariaDB failed to start.' >&2; exit 1; }

docker exec -i --user root "$db" bash -s -- "$ip" <<'DATABASE'
set -euo pipefail
ip=$1
file=/var/lib/om-journey-dev/parish-db.json
sql() { mariadb --no-defaults --protocol=socket --user=root --batch --skip-column-names "$@"; }
sql <<'SQL'
CREATE DATABASE om_church_46_dev;
USE om_church_46_dev;
CREATE TABLE baptism_records (id INT PRIMARY KEY) ENGINE=InnoDB;
CREATE TABLE marriage_records (id INT PRIMARY KEY) ENGINE=InnoDB;
CREATE TABLE funeral_records (id INT PRIMARY KEY) ENGINE=InnoDB;
SQL
sql om_church_46_dev < server/mariadb/001-parish.sql

# Keep provisioning output and the credential fingerprint inside this container.
provision() { bash server/mariadb/provision-dev.sh "$1" "$ip" </dev/null >/dev/null 2>&1; }
verify_account() {
  [[ $(sql -e "SELECT COUNT(*)=1 AND SUM(Host='$ip' AND ssl_type='ANY')=1
               FROM mysql.user WHERE User='om_journey_46_dev'") == 1 ]]
  [[ -f $file && ! -L $file && -s $file && $(stat -c '%u:%a' "$file") == 0:600 ]]
}
snapshot() {
  stat -c '%i:%y:%z' "$file"
  sha256sum "$file"
  sql -e "SHOW GRANTS FOR 'om_journey_46_dev'@'$ip'" | LC_ALL=C sort | sha256sum
}
echo 'Checking unprovisioned store.'
provision --check
[[ ! -e $file && $(sql -e "SELECT COUNT(*) FROM mysql.user WHERE User='om_journey_46_dev'") == 0 ]]
echo 'Provisioning a single TLS-required account for the application container.'
provision --create
verify_account
before=$(snapshot)
provision --check
verify_account
[[ $(snapshot) == "$before" ]] || { echo "Writer file or grants changed"; exit 1; }
if provision --create; then echo 'Unexpected success on repeated creation.' >&2; exit 1; fi
verify_account
[[ $(snapshot) == "$before" ]] || { echo "Writer file or grants changed"; exit 1; }
echo 'PASS provisioning, read-only checks and repeat refusal.'

# Mimic the OM Admin permission projection without copying production data.
if bash server/mariadb/provision-dev.sh --check "$ip" --reader </dev/null >/dev/null 2>&1; then exit 1; fi
sql om_church_46_dev <<'SQL'
CREATE DATABASE om_admin_dev;
CREATE VIEW om_admin_dev.om_admin_effective_permissions AS
  SELECT 7 AS user_id,46 AS church_id,'om-journey' AS product_key,'OM Journey/Vendors/Create' AS permission_key
  UNION ALL SELECT 7,46,'om-journey','OM Journey/Assets/Create'
  UNION ALL SELECT 9,46,'om-journey','OM Journey/Vendors/Create'
  UNION ALL SELECT 10,46,'om-journey','OM Journey/Vendors/Create'
  UNION ALL SELECT 12,46,'om-journey','OM Journey/Vendors/Create'
  UNION ALL SELECT 13,46,'om-journey','OM Journey/Vendors/Create'
  UNION ALL SELECT 14,46,'om-journey','OM Journey/Vendors/Create';
CREATE TABLE journey_settings(church_id INT PRIMARY KEY, organization_name VARCHAR(160), fiscal_year_start DATE,
  currency CHAR(3), revision BIGINT UNSIGNED);
INSERT INTO journey_settings VALUES(46,'Test workspace','2027-07-01','CAD',1);
CREATE TABLE journey_enabled_modules(church_id INT,
  module_key ENUM('membership','vendors','assets','facilities') CHARACTER SET ascii COLLATE ascii_bin);
INSERT INTO journey_enabled_modules VALUES(46,'vendors');
CREATE TABLE journey_module_schema(church_id INT PRIMARY KEY,module_version INT);
INSERT INTO journey_module_schema VALUES(46,2);
CREATE DATABASE orthodoxmetrics_db_dev;
CREATE TABLE orthodoxmetrics_db_dev.users (
  id INT PRIMARY KEY, church_id INT, role VARCHAR(32), is_active BOOLEAN, is_locked BOOLEAN,
  account_status VARCHAR(32), must_change_password BOOLEAN, account_expires_at DATETIME);
INSERT INTO orthodoxmetrics_db_dev.users VALUES
  (7,46,'user',1,0,'active',0,NULL),(8,46,'user',1,0,'active',0,NULL),
  (9,NULL,'admin',1,0,'active',0,NULL),(10,NULL,'user',1,0,'active',0,NULL),
  (11,NULL,'super_admin',1,0,'active',0,NULL),(12,296,'super_admin',1,0,'active',0,NULL),
  (13,46,'user',1,1,'active',0,NULL),(14,46,'user',1,0,'active',0,'2001-01-01');
ALTER TABLE orthodoxmetrics_db_dev.users ADD invite_security_required BOOLEAN NOT NULL DEFAULT 0;
CREATE TABLE orthodoxmetrics_db_dev.churches (
  id INT PRIMARY KEY, is_active BOOLEAN, client_status VARCHAR(32), database_name VARCHAR(64));
INSERT INTO orthodoxmetrics_db_dev.churches VALUES
  (46,1,'active_paid','om_church_46_dev'),(296,1,'active_paid','om_church_296_dev');
SQL
if bash server/mariadb/provision-dev.sh --check "$ip" --reader </dev/null >/dev/null 2>&1; then exit 1; fi
if sql om_church_46_dev < server/mariadb/parish-eligibility.sql >/dev/null 2>&1; then
  echo 'Eligibility view installer accepted the wrong schema.' >&2
  exit 1
fi
sql om_admin_dev < server/mariadb/parish-eligibility.sql
if sql om_admin_dev < server/mariadb/parish-eligibility.sql >/dev/null 2>&1; then
  echo 'Eligibility view installer replaced an existing object.' >&2
  exit 1
fi
bash server/mariadb/provision-dev.sh --create "$ip" --reader </dev/null
docker_reader=/var/lib/om-journey-dev/parish-reader.json
[[ -f $docker_reader && $(stat -c '%u:%a' "$docker_reader") == 0:600 ]] || { echo "Reader credential shape failed"; exit 1; }
[[ $(snapshot) == "$before" ]] || { echo "Writer file or grants changed"; exit 1; }
DATABASE

# Direct pipe between containers. No host file, secret in argv or log output.
docker exec --user root "$db" cat /var/lib/om-journey-dev/parish-db.json |
  docker exec -i --user root "$app" bash -ec '
    umask 077
    cat > "$JOURNEY_DB_CREDENTIAL"
    test -s "$JOURNEY_DB_CREDENTIAL"
  '
docker exec --user root "$db" cat /var/lib/om-journey-dev/parish-reader.json |
  docker exec -i --user root "$app" bash -ec '
    umask 077
    cat > /run/om-journey/parish-reader.json
  '
# Only the disposable registry owner can change status. Test the real TLS
# reader with is_active still on, a disabled paid row and a mismatched DB.
registry() {
  docker exec --user root "$db" mariadb --no-defaults --protocol=socket --user=root \
    -e "UPDATE orthodoxmetrics_db_dev.churches SET $1 WHERE id=46"
}
deny_membership() {
  docker exec --user root "$app" node validation/journey-dev-tcp.cjs --deny-membership
}
for status in directory pre_onboarded enrolling suspended decommissioned active ACTIVE_PAID; do
  registry "client_status='$status'"
  deny_membership
done
registry "client_status='active_paid',is_active=0"
deny_membership
registry "is_active=1,database_name='om_church_296_dev'"
deny_membership
registry "database_name='om_church_46'"
# Keep the original permission grant while changing the central account.
account() {
  docker exec --user root "$db" mariadb --no-defaults --protocol=socket --user=root \
    -e "UPDATE orthodoxmetrics_db_dev.users SET $1 WHERE id=7"
}
account "church_id=296"
deny_membership
account "church_id=46,must_change_password=1"
deny_membership
account "must_change_password=0,invite_security_required=1"
deny_membership
account "invite_security_required=0,is_active=0"
deny_membership
account "is_active=1,account_status='suspended'"
deny_membership
account "account_status='ACTIVE'"
deny_membership
account "account_status='active'"
docker exec --user root "$app" node validation/journey-dev-tcp.cjs --check-reader
registry "database_name='om_church_46_dev'"
echo 'PASS unpaid and suspended parishes, approved alias, reassignment, account locks and restoration.'
for script in server/mariadb/dev-store.cjs validation/journey-dev-tcp.cjs; do
  if ! docker exec --user root "$app" node "$script"; then
    echo "Failed $script inside the disposable application container." >&2
    exit 1
  fi
  echo "PASS $script on the internal Docker network."
done
