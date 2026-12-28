#!/bin/bash
# Run just the installer's read-only checks with local fixtures.
set -euo pipefail
src=$(cd -- "$(dirname -- "$0")/../deployment" && pwd -P)
# shellcheck disable=SC1090
source <(sed -n '/^check_service() {$/,/^}$/p' "$src/install-auto-deploy.sh")
declare -F check_service >/dev/null
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
root=/opt/om-journey-deploy
drop="$tmp/om-journey.service.d"
mkdir "$drop"
site="$drop/allowed-host.conf"
controller="$drop/20-managed-release.conf"
original_env='NODE_ENV=production OM_CHMS_STORAGE_PATH=/var/lib/om-journey/chms-demo.json'
env_now="$original_env"
base=/var/www/om-journey
mock_paths=
die() { echo "$*" >&2; exit 1; }
prop() {
  case "$1" in
    NeedDaemonReload) echo no ;;
    User|Group) echo omjourney ;;
    Environment) echo "$env_now" ;;
    ExecStart) echo "{ path=/usr/bin/node ; argv[]=/usr/bin/node $base/node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 5188 --strictPort ; ignore_errors=no ; }" ;;
    WorkingDirectory) echo "$base" ;;
    ReadWritePaths) echo "/var/lib/om-journey $base/node_modules/.vite-temp" ;;
    DropInPaths) [[ $mock_paths != FAILED ]] && echo "$mock_paths" ;;
    *) return 1 ;;
  esac
}
reject() {
  if (check_service "$base") 2>"$tmp/error"; then die "Unexpected acceptance of $1"; fi
  grep -Fq "$2" "$tmp/error" || die "Unexpected error for $1"
}
check_service "$base"
mock_paths=FAILED
reject "unreadable properties" "Cannot inspect service overrides"
mock_paths="$site"
setting="__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=journey.example.test"
for assignment in "$setting" "\"$setting\"" "'$setting'"; do
  printf '# Configured on host\n[Service]\nEnvironment=%s\n' "$assignment" > "$site"
  check_service "$base"
done
for directive in "ExecStart=/bin/true" "Environment=" "Environment=OM_CHMS_STORAGE_PATH=/tmp/new" \
                 "Environment=$setting NODE_OPTIONS=extra" "EnvironmentFile=/tmp/other"; do
  printf '[Service]\n%s\n' "$directive" > "$site"
  reject "$directive" "Expected one allowed-host"
done
printf '[Service]\nEnvironment="%s"\n' "$setting" > "$site"
cp "$site" "$tmp/original"
original_env+=" $setting"
env_now="$original_env"
mock_paths="$site $drop/other.conf"
reject "another override" "additional Journey override"
mock_paths="$site"
check_service "$base"
cp "$src/20-managed-release.conf" "$controller"
base="$root/current"
mock_paths="$controller $site"
check_service "$base"
cmp "$tmp/original" "$site"
env_now="OM_CHMS_STORAGE_PATH=/tmp/other"
reject "changed environment" "environment changed"
env_now="$original_env"
printf 'ExecStart=/bin/true\n' >> "$controller"
reject "modified managed file" "modified service override"
echo "PASS Journey enrollment with and without a local hostname, plus conflicting override checks"
