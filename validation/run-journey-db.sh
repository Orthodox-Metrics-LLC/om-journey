#!/usr/bin/env bash
# Run in the repository root. The optional browser fixture runs against the
# same disposable container after the command-level checks.
set -euo pipefail
npm install --prefix "$RUNNER_TEMP/journey-driver" --ignore-scripts --no-fund --no-audit mysql2@3.15.3
socketdir="$(mktemp -d)"
chmod 711 "$socketdir"
# Short-lived test certificate for a database reachable only through its fixture socket.
tlsdir=$(mktemp -d)
trap 'rm -rf "$tlsdir"' EXIT
openssl req -x509 -newkey rsa:2048 -noenc -days 1 -subj '/CN=om-devdb.om.internal' \
  -addext 'subjectAltName=DNS:om-devdb.om.internal' -keyout "$tlsdir/key.pem" -out "$tlsdir/ca.pem" 2>/dev/null
chmod 711 "$tlsdir"
chmod 444 "$tlsdir/"*.pem
id=$(docker run --detach --rm --hostname om-devdb --network none --volume "$socketdir:/run/mysqld" --tmpfs /var/lib/mysql --env MARIADB_ALLOW_EMPTY_ROOT_PASSWORD=1 \
  --volume "$tlsdir:/run/test-tls:ro" mariadb:11.8.6 --ssl-cert=/run/test-tls/ca.pem \
  --ssl-key=/run/test-tls/key.pem --ssl-ca=/run/test-tls/ca.pem)
trap 'docker stop "$id" >/dev/null || true; rm -rf "$tlsdir"' EXIT
for attempt in $(seq 1 60); do
  docker exec "$id" healthcheck.sh --connect --innodb_initialized && break
  sleep 2
done
db() { docker exec -i "$id" mariadb --protocol=socket --batch "$@"; }
db <<'SQL'
CREATE DATABASE journey_disposable_fixture;
CREATE DATABASE om_church_46_dev;
CREATE DATABASE om_church_296_dev;
USE om_church_46_dev;
CREATE TABLE baptism_records (id INT PRIMARY KEY);
CREATE TABLE marriage_records (id INT PRIMARY KEY);
CREATE TABLE funeral_records (id INT PRIMARY KEY);
SQL
if db om_church_296_dev < server/mariadb/001-parish.sql; then exit 1; fi
db om_church_46_dev < server/mariadb/001-parish.sql
db om_church_46_dev < validation/001-parish-smoke.sql
if db om_church_46_dev < server/mariadb/001-parish.sql; then exit 1; fi
test "$(db -N -e "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='om_church_296_dev'")" = 0
test "$(db -N -e "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='om_church_46_dev'")" = 13
export NODE_PATH="$RUNNER_TEMP/journey-driver/node_modules"
export JOURNEY_TEST_SOCKET="$socketdir/mysqld.sock"
node --test validation/journey-mariadb.test.cjs
export JOURNEY_TEST_CA="$tlsdir/ca.pem"
# A random, disposable account for the limited-grant and browser fixtures.
JOURNEY_TEST_DB_KEY="$(node -p 'crypto.randomUUID()')"
export JOURNEY_TEST_DB_KEY
node --test validation/journey-dev-store.test.cjs
if [[ $# -gt 0 ]]; then
  node "$1"
fi
