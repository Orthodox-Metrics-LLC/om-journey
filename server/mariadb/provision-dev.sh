#!/usr/bin/env bash
# Local DBA command for the standalone Journey development service.
# Creates a new login only with an explicit --create and an exact IPv4 source.
set +x
set -euo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C
unset MYSQL_PWD MARIADB_PWD MYSQL_HOST MYSQL_TCP_PORT MYSQL_UNIX_PORT
fail() { printf 'Journey provisioning stopped. %s\n' "$*" >&2; exit 1; }
[[ ( $# == 2 || ( $# == 3 && $3 == --reader ) ) && ( $1 == --check || $1 == --create ) ]] ||
  fail 'Usage: provision-dev.sh --check|--create APP_IPV4 [--reader]'
mode=$1
address=$2
[[ $EUID == 0 && $(cut -d. -f1 /proc/sys/kernel/hostname) == om-devdb ]] || fail 'Run as root on om-devdb.'
[[ $address =~ ^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.) ]] || fail 'Expected a private app host.'
[[ $address =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || fail 'A single IPv4 address is required.'
IFS=. read -r a b c d <<< "$address"
for octet in "$a" "$b" "$c" "$d"; do
  [[ $octet =~ ^(0|[1-9][0-9]{0,2})$ ]] && ((octet < 256)) || fail 'Invalid IPv4 address.'
done

readonly schema=om_church_46_dev
if [[ ${3:-} == --reader ]]; then
  readonly user=om_journey_reader_46_dev filename=parish-reader.json
else
  readonly user=om_journey_46_dev filename=parish-db.json
fi
readonly account="'$user'@'$address'"
readonly folder=/var/lib/om-journey-dev
readonly config="$folder/$filename"
sql() {
  mariadb --no-defaults --protocol=socket --socket=/run/mysqld/mysqld.sock --user=root \
    --skip-reconnect --local-infile=0 --batch --skip-column-names --database="$schema" "$@"
}
[[ $(sql -e "SELECT SUBSTRING_INDEX(@@hostname,'.',1)='om-devdb'
    AND CURRENT_USER()='root@localhost' AND BINARY DATABASE()=BINARY 'om_church_46_dev'
    AND @@skip_name_resolve=1 AND @@have_ssl='YES' AND VERSION() REGEXP '^11[.]8[.][0-9]+-MariaDB'
    AND @@read_only=0 AND @@general_log=0
    AND (SELECT COUNT(*) FROM journey_parish WHERE church_id=46 AND schema_version=1)=1
    AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()
      AND ENGINE='InnoDB' AND TABLE_NAME IN ('journey_parish','journey_people','journey_households',
      'journey_vendors','journey_assets','journey_facilities','journey_membership_history',
      'journey_command_receipts','journey_audit','journey_relationships'))=10;") == 1 ]] ||
    fail 'Check database host, parish 46 version, MariaDB 11.8, grants mode, TLS and the general log.'
if [[ $filename == parish-reader.json ]]; then
  [[ $(sql -e "SELECT (SELECT COUNT(*) FROM information_schema.VIEWS
    WHERE TABLE_SCHEMA='om_admin_dev' AND TABLE_NAME='om_admin_effective_permissions')=1
    AND (SELECT COUNT(*) FROM information_schema.VIEWS WHERE TABLE_SCHEMA='om_admin_dev'
      AND TABLE_NAME='om_journey_46_ready' AND SECURITY_TYPE='DEFINER')=1
    AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()
      AND TABLE_NAME IN ('journey_settings','journey_enabled_modules','journey_module_schema'))=3
    AND (SELECT COUNT(*) FROM journey_module_schema WHERE church_id=46 AND module_version=2)=1;") == 1 ]] ||
      fail 'The Journey reader requires OM Admin, parish-eligibility.sql and module schema 2.'
fi
existing=$(sql -e "SELECT COUNT(*) FROM mysql.user WHERE User='$user'")
if [[ $existing != 0 ]]; then
  [[ $mode == --check && $existing == 1 ]] || fail 'Existing account preserved. No changes made.'
  [[ $(sql -e "SELECT COUNT(*) FROM mysql.user WHERE User='$user' AND Host='$address' AND ssl_type='ANY'") == 1 ]] ||
    fail 'The existing account does not match this TLS-only source.'
  echo 'Existing TLS login for this source. Verify grants using the app-side check.'
  exit 0
fi
[[ ! -L $folder && ! -e $config && ! -L $config ]] || fail 'Existing credential path preserved.'
if [[ $mode == --check ]]; then
  echo 'PASS ready for a new restricted development login. No changes made.'
  exit 0
fi

mkdir -p -- "$folder"
[[ $(stat -c '%u:%a' "$folder") == 0:700 ]] || fail 'Expected a private, root-owned credential directory.'
# The password never appears in process arguments or normal output.
pw=$(od -An -N32 -v -tx1 /dev/urandom | tr -d ' \n')
[[ $pw =~ ^[0-9a-f]{64}$ ]] || fail 'Could not generate a service credential.'
stage=$(mktemp "$folder/.provision-XXXXXXXX")
trap 'rm -f -- "$stage"' EXIT
printf '{"host":"om-devdb.om.internal","user":"%s","address":"%s","password":"%s"}\n' "$user" "$address" "$pw" > "$stage"
chmod 0600 "$stage"
ln -- "$stage" "$config" || fail 'Existing credential preserved.'
sync -f "$folder"
# Keep a partial installation locked. The final statement alone unlocks the login.
{
  printf "CREATE USER %s IDENTIFIED BY '%s' REQUIRE SSL ACCOUNT LOCK;\n" "$account" "$pw"
  if [[ $filename == parish-reader.json ]]; then
    printf 'GRANT SELECT ON om_admin_dev.om_admin_effective_permissions TO %s;\n' "$account"
    printf 'GRANT SELECT ON om_admin_dev.om_journey_46_ready TO %s;\n' "$account"
    for part in settings enabled_modules module_schema; do
      printf 'GRANT SELECT ON %s.journey_%s TO %s;\n' "$schema" "$part" "$account"
    done
  else
    printf 'GRANT SELECT ON %s.journey_parish TO %s;\n' "$schema" "$account"
    for part in households people facilities command_receipts; do
      printf 'GRANT SELECT, INSERT ON %s.journey_%s TO %s;\n' "$schema" "$part" "$account"
    done
    for part in membership_history vendors assets audit; do
      printf 'GRANT INSERT ON %s.journey_%s TO %s;\n' "$schema" "$part" "$account"
    done
  fi
  printf 'ALTER USER %s ACCOUNT UNLOCK;\n' "$account"
} | sql >/dev/null 2>&1 || fail 'Unable to finish the new login. Keep the credential protected and inspect the account locally.'
unset pw
printf 'PASS created the restricted TLS login. Credential stored on the database host at %s. Keep it private.\n' "$config"
