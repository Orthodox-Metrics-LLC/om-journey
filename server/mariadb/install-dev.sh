#!/usr/bin/env bash
# Run from a reviewed checkout on om-devdb. Keep schema changes paused during the dump.
set -euo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C
unset CDPATH MYSQL_PWD MARIADB_PWD MYSQL_HOST MYSQL_TCP_PORT MYSQL_UNIX_PORT

fail() { printf 'Journey installer stopped. %s\n' "$*" >&2; exit 1; }
mode=--check
if (( $# )); then mode=$1; fi
[[ $# -le 1 && ( $mode == --check || $mode == --apply ) ]] ||
  fail 'Usage: install-dev.sh [--check|--apply]'
[[ $EUID == 0 ]] || fail 'Run locally as root on om-devdb.'
IFS= read -r host </proc/sys/kernel/hostname
[[ ${host%%.*} == om-devdb ]] || fail 'The local host must be om-devdb.'
readonly socket=/run/mysqld/mysqld.sock db=om_church_46_dev
[[ -S $socket ]] || fail 'Expected the local MariaDB socket in /run/mysqld.'
readonly client=(--no-defaults --protocol=socket --socket="$socket" --user=root --default-character-set=utf8mb4)
sql() {
  mariadb "${client[@]}" --batch --raw --skip-column-names --skip-reconnect \
    --local-infile=0 --database="$db" "$@"
}

# Pin both inputs and use exactly the verified bytes in the root session.
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
migration=$(<"$here/001-parish.sql")
smoke=$(<"$here/../../validation/001-parish-smoke.sql")
digest() { printf '%s\n' "$1" | sha256sum | cut -d' ' -f1; }
[[ $(digest "$migration") == 11207779df4478ee07cb560a214f01d4d1d8276464b18bdc6d0c371fad527cb0 ]] ||
  fail 'The reviewed version 1 migration differs from this checkout.'
[[ $(digest "$smoke") == a4d9388844fda8454f0ec540378e1176266b0cfc9d4838a3102476c132258631 ]] ||
  fail 'The reviewed rollback test differs from this checkout.'

# The successful migration creates exactly these ten InnoDB tables and writes
# the single version row last. A partial install must be inspected by a DBA.
inspect() {
  local ready
  ready=$(sql -e "SELECT
    LOWER(SUBSTRING_INDEX(@@hostname,'.',1))='om-devdb'
    AND BINARY DATABASE()=BINARY 'om_church_46_dev'
    AND BINARY CURRENT_USER()=BINARY 'root@localhost'
    AND VERSION() REGEXP '^11[.]8[.][0-9]+-MariaDB'
    AND @@read_only=0 AND @@autocommit=1 AND @@in_transaction=0
    AND @@foreign_key_checks=1 AND @@check_constraint_checks=1 AND @@unique_checks=1
    AND (SELECT COUNT(*) FROM information_schema.TABLES
         WHERE TABLE_SCHEMA=DATABASE() AND TABLE_TYPE='BASE TABLE'
         AND BINARY TABLE_NAME IN ('baptism_records','marriage_records','funeral_records'))=3;")
  [[ $ready == 1 ]] || fail 'Expected writable MariaDB 11.8 on om-devdb, local root, parish 46 dev registers and enabled integrity checks.'

  state=$(sql -e "SELECT CASE
    WHEN COUNT(*)=0 THEN 'fresh'
    WHEN COUNT(*)=10 AND SUM(TABLE_TYPE='BASE TABLE' AND ENGINE='InnoDB'
      AND BINARY TABLE_NAME IN ('journey_parish','journey_households','journey_people',
      'journey_relationships','journey_membership_history','journey_command_receipts',
      'journey_audit','journey_vendors','journey_facilities','journey_assets'))=10 THEN 'installed'
    ELSE 'unexpected' END FROM information_schema.TABLES
    WHERE TABLE_SCHEMA=DATABASE() AND LOWER(TABLE_NAME) REGEXP '^(oj_|omj_|om_journey_|journey_|chms_)';")
  case $state in
    fresh)
      # The backup uses a consistent transaction. It cannot protect MyISAM data.
      [[ $(sql -e "SELECT COUNT(*) FROM information_schema.TABLES
        WHERE TABLE_SCHEMA=DATABASE() AND TABLE_TYPE<>'VIEW' AND
        (TABLE_TYPE<>'BASE TABLE' OR COALESCE(ENGINE,'')<>'InnoDB');") == 0 ]] ||
        fail 'The schema contains objects outside the supported transactional backup scope.'
      ;;
    installed)
      [[ $(sql -e "SELECT COUNT(*)=1 AND SUM(church_id=46 AND schema_version=1)=1
        FROM journey_parish;") == 1 ]] || fail 'Missing or unsupported parish 46 schema version marker.'
      [[ $(sql -e "SELECT COUNT(*) FROM information_schema.TRIGGERS
        WHERE EVENT_OBJECT_SCHEMA=DATABASE() AND LOWER(EVENT_OBJECT_TABLE) REGEXP '^journey_';") == 0 ]] ||
        fail 'Unexpected Journey triggers. Inspect before running the rollback test.'
      ;;
    *) fail 'Incomplete or unexpected Journey objects. Inspect the schema manually.' ;;
  esac
}

backup() {
  local base=/var/backups/om-journey-dev folder table
  [[ ! -L /var/backups && ! -L $base ]] || fail 'Backup directories cannot be symbolic links.'
  mkdir -p -- /var/backups
  [[ $(stat -c '%u:%a' /var/backups) =~ ^0:7[0145][0145]$ ]] ||
    fail 'Expected a root-owned /var/backups without group or other write access.'
  mkdir -p -- "$base"
  [[ $(stat -c '%u:%a' "$base") == 0:700 ]] || fail 'Expected a root-only backup directory.'
  folder=$(mktemp -d "$base/$db-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXXXX")
  (
    cd -- "$folder"
    mariadb-dump "${client[@]}" --single-transaction --quick --hex-blob \
      --routines --events --triggers --skip-lock-tables --skip-add-drop-table \
      --comments --dump-date "$db" > "$db.sql.part"
    [[ -s $db.sql.part && $(tail -n 1 "$db.sql.part") == '-- Dump completed on '* ]] ||
      fail 'Backup was empty or incomplete.'
    for table in baptism_records marriage_records funeral_records; do
      grep -Fq "CREATE TABLE \`$table\`" "$db.sql.part" || fail "Backup missing $table."
    done
    mv -- "$db.sql.part" "$db.sql"
    sha256sum "$db.sql" > SHA256SUMS
    chmod 0600 "$db.sql" SHA256SUMS
    sync -f .
    sha256sum --check --status SHA256SUMS || fail 'Backup checksum verification failed.'
  )
  printf 'Verified restricted backup in %s\n' "$folder"
}

inspect
printf 'om-devdb / %s / Journey version 1 target / %s\n' "$db" "$state"
if [[ $mode == --check ]]; then
  printf 'Read-only check passed. No changes made.\n'
  exit 0
fi

if [[ $state == fresh ]]; then
  backup
  inspect
  [[ $state == fresh ]] || fail 'Schema changed during backup. Inspect before continuing.'
  # The migration rechecks the schema under its own MariaDB advisory lock.
  sql <<< "$migration" || fail 'DDL may be incomplete. Stop and inspect the schema before any repair.'
  inspect
  [[ $state == installed ]] || fail 'Installation could not be verified.'
  [[ $(sql -e "SELECT NOT (
    EXISTS(SELECT 1 FROM journey_households) OR EXISTS(SELECT 1 FROM journey_people)
    OR EXISTS(SELECT 1 FROM journey_relationships) OR EXISTS(SELECT 1 FROM journey_membership_history)
    OR EXISTS(SELECT 1 FROM journey_command_receipts) OR EXISTS(SELECT 1 FROM journey_audit)
    OR EXISTS(SELECT 1 FROM journey_vendors) OR EXISTS(SELECT 1 FROM journey_facilities)
    OR EXISTS(SELECT 1 FROM journey_assets));") == 1 ]] || fail 'Unexpected Journey data after installation.'
else
  printf 'Verified existing version 1. Skipping backup and DDL.\n'
fi
result=$(sql <<< "$smoke") || fail 'Rollback test failed. Inspect the installation.'
[[ $result == $'PASS\t'* ]] || fail 'Rollback test did not confirm success.'
printf '%s\n' "$result"
