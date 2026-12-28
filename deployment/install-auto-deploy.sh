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
[[ $EUID == 0 ]] || die "Run the installer with sudo on the Journey LAN host."
for tool in python3 git npm systemctl systemd-analyze systemd-run runuser ip useradd; do
  command -v "$tool" >/dev/null || die "Missing $tool."
done
grep -Eq ' inet 192\.168\.1\.203/' <<<"$(ip -4 -o addr show)" || die "Expected the .203 LAN host."
[[ $(/usr/bin/node -p 'process.versions.node.split(".")[0]') == 24 ]] || die "Expected Node 24 at /usr/bin/node."
[[ $(node -p 'process.versions.node.split(".")[0]') == 24 ]] || die "Builder needs Node 24."
systemctl is-active --quiet om-journey.service || die "Start the existing Journey LAN service first."
[[ $(prop User) == omjourney && $(prop Group) == omjourney ]] || die "Unexpected service identity."
[[ " $(prop Environment) " == *" OM_CHMS_STORAGE_PATH=$data "* ]] || die "Unexpected storage path."
[[ -s "$data" && ! -L "$data" && ! -L /var/lib/om-journey ]] || die "Expected an existing private Journey store."
[[ $(prop ExecStart) == *"/usr/bin/node "*/node_modules/vite/bin/vite.js" preview --host 127.0.0.1 --port 5188 --strictPort"* ]] || die "Unexpected Journey preview process."
if [[ -f "$root/managed-v1" ]]; then
  [[ $(prop WorkingDirectory) == "$root/current" && -L "$root/current" ]] || die "Check the existing release selector."
  cmp -s "$src/20-managed-release.conf" "$drop/20-managed-release.conf" || die "Review the modified service override."
  case $(systemctl show "$worker" -p ActiveState --value) in
    inactive|failed) ;;
    *) die "An update is running. Wait for it to finish." ;;
  esac
  systemctl stop "$timer"
else
  [[ $(prop WorkingDirectory) == "$legacy" && ! -L "$legacy" ]] || die "Unexpected service directory."
  [[ -z $(prop DropInPaths) ]] || die "Review existing Journey service overrides before installation."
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
  install -d -m 0755 "$drop"
  install -m 0644 "$src/20-managed-release.conf" "$drop/20-managed-release.conf"
  touch "$root/managed-v1"
fi

install -o root -g root -m 0644 "$src/auto_deploy.py" "$src/build.sh" "$root/"
install -o root -g root -m 0644 "$src/$timer" "$src/$worker" "$units/"
systemctl daemon-reload
systemd-analyze verify "$units/$timer" "$units/$worker"
[[ $(prop WorkingDirectory) == "$root/current" ]] || die "The release override did not load."
systemctl enable --now "$timer"
systemctl start "$worker" || die "Check journalctl -u $worker. The timer remains enabled for retries."
systemctl is-active "$timer" om-journey.service
echo "Release selector: $(readlink "$root/current")"
systemctl list-timers "$timer" --no-pager
