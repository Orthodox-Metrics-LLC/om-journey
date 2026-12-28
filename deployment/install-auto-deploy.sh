#!/bin/bash
# Enroll the existing LAN service once, from the reviewed installer.
set -euo pipefail
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
export GIT_TERMINAL_PROMPT=0
umask 022
src=$(cd -- "$(dirname -- "$0")" && pwd -P)
root=/opt/om-journey-deploy
legacy=/var/www/om-journey
data=/var/lib/om-journey/chms-demo.json
units=/etc/systemd/system
drop="$units/om-journey.service.d"
timer=om-journey-update.timer
worker=om-journey-update.service
die() { echo "Journey enrollment stopped. $*" >&2; exit 1; }
prop() { systemctl show om-journey.service -p "$1" --value; }
# Keep the local hostname setting intact. A familiar filename alone is not
# enough: a drop-in can also replace ExecStart or clear the whole environment.
check_service() {
  local base=$1 paths name writable host="$drop/allowed-host.conf" managed="$drop/20-managed-release.conf"
  local -a files=()
  local has_managed=no has_host=no
  [[ $(prop NeedDaemonReload) == no ]] || die "Review pending unit changes and reload systemd first."
  [[ $(prop User) == omjourney && $(prop Group) == omjourney ]] || die "Unexpected service identity."
  [[ $(prop WorkingDirectory) == "$base" ]] || die "Unexpected service directory."
  [[ $(prop ExecStart) == *"/usr/bin/node $base/node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 5188 --strictPort ;"* ]] || die "Unexpected Journey preview process."
  [[ $(prop Environment) == "$original_env" ]] || die "Journey environment changed during installation."
  writable=$(prop ReadWritePaths) || die "Cannot inspect writable paths."
  case "$writable" in
    "/var/lib/om-journey $base/node_modules/.vite-temp"|"$base/node_modules/.vite-temp /var/lib/om-journey") ;;
    *) die "Review the Journey service writable paths." ;;
  esac
  paths=$(prop DropInPaths) || die "Cannot inspect service overrides."
  read -r -a files <<<"$paths"
  for name in "${files[@]}"; do
    case "$name" in
      "$managed")
        [[ "$base" == "$root/current" ]] || die "Unexpected managed override."
        cmp -s "$src/20-managed-release.conf" "$managed" || die "Review the modified service override."
        has_managed=yes
        ;;
      "$host")
        [[ -f "$host" && ! -L "$host" ]] || die "Check the allowed-host override file."
        # Accept just one hostname assignment, including systemd's quoted form.
        awk '
          /^[[:space:]]*($|[#;])/ { next }
          /^[[:space:]]*\[Service\][[:space:]]*$/ { section=1; next }
          section && /^[[:space:]]*Environment[[:space:]]*=[[:space:]]*["\047]?([A-Za-z_][A-Za-z0-9_]*_)?ALLOWED_HOSTS?=["\047]?[A-Za-z0-9_.:,-]+["\047]?[[:space:]]*$/ { count++; next }
          { invalid=1 }
          END { exit (invalid || count != 1) }
        ' "$host" || die "Expected one allowed-host Environment setting in allowed-host.conf."
        has_host=yes
        ;;
      *) die "Review the additional Journey override: $name" ;;
    esac
  done
  if [[ "$base" == "$root/current" && "$has_managed" != yes ]]; then
    die "The managed service override did not load."
  fi
  [[ ! -e "$host" || "$has_host" == yes ]] || die "The hostname override is not loaded."
}

[[ $EUID == 0 ]] || die "Run the installer with sudo on the Journey LAN host."
for tool in python3 git npm systemctl systemd-analyze systemd-run runuser ip useradd; do
  command -v "$tool" >/dev/null || die "Missing $tool."
done
grep -Eq ' inet 192\.168\.1\.203/' <<<"$(ip -4 -o addr show)" || die "Expected the .203 LAN host."
[[ $(/usr/bin/node -p 'process.versions.node.split(".")[0]') == 24 ]] || die "Expected Node 24 at /usr/bin/node."
[[ $(node -p 'process.versions.node.split(".")[0]') == 24 ]] || die "Builder needs Node 24."
systemctl is-active --quiet om-journey.service || die "Start the existing Journey LAN service first."
original_env=$(prop Environment) || die "Cannot inspect Journey settings."
[[ " $original_env " == *" OM_CHMS_STORAGE_PATH=$data "* ]] || die "Unexpected storage path."
[[ -s "$data" && ! -L "$data" && ! -L /var/lib/om-journey ]] || die "Expected an existing private Journey store."
if [[ -f "$root/managed-v1" ]]; then
  [[ -L "$root/current" ]] || die "Check the existing release selector."
  check_service "$root/current"
  case $(systemctl show "$worker" -p ActiveState --value) in
    inactive|failed) ;;
    *) die "An update is running. Wait for it to finish." ;;
  esac
  systemctl stop "$timer"
else
  [[ ! -L "$legacy" ]] || die "Unexpected service directory."
  check_service "$legacy"
  for path in "$root" "$units/$timer" "$units/$worker" "$drop/20-managed-release.conf" /var/backups/om-journey/auto; do
    [[ ! -e "$path" && ! -L "$path" ]] || die "Already exists: $path"
  done
  if getent passwd omjourney-build >/dev/null || getent group omjourney-build >/dev/null; then
    die "The dedicated build identity is already in use."
  fi
  # Read-only checks before changing the service. Use the checkout owner's Git identity.
  /usr/bin/python3 -I -B "$src/auto_deploy.py" --preflight
  install -d -o root -g root -m 0755 "$root" "$root/releases"
  install -d -o root -g root -m 0700 /var/backups/om-journey/auto
  useradd --system --user-group --home-dir /var/cache/om-journey-build --no-create-home --shell /usr/sbin/nologin omjourney-build
  ln -s "$legacy" "$root/current"
  [[ -d "$drop" ]] || install -d -m 0755 "$drop"
  install -m 0644 "$src/20-managed-release.conf" "$drop/20-managed-release.conf"
  touch "$root/managed-v1"
fi

install -o root -g root -m 0644 "$src/auto_deploy.py" "$src/build.sh" "$root/"
install -o root -g root -m 0644 "$src/$timer" "$src/$worker" "$units/"
systemctl daemon-reload
systemd-analyze verify "$units/$timer" "$units/$worker"
check_service "$root/current"
systemctl enable --now "$timer"
systemctl start "$worker" || die "Check journalctl -u $worker. The timer remains enabled for retries."
systemctl is-active "$timer"
systemctl is-active om-journey.service
echo "Release selector: $(readlink "$root/current")"
systemctl list-timers "$timer" --no-pager
