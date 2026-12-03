# Deploy OM Journey to 192.168.1.203

Target source directory: **`/var/www/om-journey`**. Public LAN URL: **`http://192.168.1.203/parish`**. Original operations: **`http://192.168.1.203/overview`**.

## Scope and important limits

These instructions run the existing application as a **LAN demonstration**, not a production-secured parish system. The fictional role selector and `X-OM-Demo-Role` header are not authentication. Do not enter real parish, pastoral, financial or sacramental records, and do not publish this service on the internet. See [production readiness](docs/production-readiness.md) before any real deployment.

The supplied service uses the compiled `dist/` UI and the existing **Vite preview API plugin** in `server/chms-api.ts`. Vite preview is a demonstration/preview runtime, not a production web-server architecture. Do **not** serve `dist/` alone: that would omit `/api/chms/*`. Nginx proxies both UI and API to one loopback process, preserving the same browser origin.

No deployment to this server has been performed by this PR. The instructions assume a Debian/Ubuntu-style Linux host with systemd and Nginx. Review existing services, ports and files first; do not overwrite another application's Nginx site or an existing Journey checkout/data store.

## 1. Prepare the host

Connect using your own SSH login:

```bash
ssh YOUR_LINUX_USER@192.168.1.203
```

Install Git, Nginx and a system-wide **Node 24** runtime using your approved installation process. Node 24.20.0 and pnpm 10.34.3 were used for local verification. The commands below invoke pinned pnpm through npm, so a global pnpm replacement is unnecessary. Python 3 is needed only for the additional seed validator.

```bash
node --version
npm --version
command -v node
sudo nginx -t
sudo ss -lntp | grep -E ':(80|5188)\b' || true
```

The service template uses `/usr/bin/node`. Verify that executable is Node 24; if Node is installed elsewhere, change only `ExecStart` to its actual system-wide absolute path. Do not point a service protected by `ProtectHome=true` into a login user's home/NVM directory.

Review the actual trusted subnet before installing `deployment/nginx-om-journey.conf`. Its example permits `192.168.1.0/24` and loopback only. That is network filtering, **not parish-user authentication**. Keep port 5188 bound to loopback and do not open it in the firewall. Preserve existing SSH/firewall access rules.

## 2. Get the complete source and build it

After this PR is merged, use `main`. For a pre-merge review, substitute `docs/journey-linux-lan-deployment` for `main` in the clone command.

For a **new, unused directory**:

```bash
sudo install -d -m 0755 -o "$USER" -g "$(id -gn)" /var/www/om-journey
git clone --branch main https://github.com/Orthodox-Metrics-LLC/om-journey.git /var/www/om-journey
cd /var/www/om-journey
npm exec --yes --package=pnpm@10.34.3 -- pnpm install --frozen-lockfile --ignore-scripts
npm exec --yes --package=pnpm@10.34.3 -- pnpm run typecheck
npm exec --yes --package=pnpm@10.34.3 -- pnpm test
npm exec --yes --package=pnpm@10.34.3 -- pnpm run build
npm exec --yes --package=pnpm@10.34.3 -- pnpm run test:deployment
```

Stop if the destination already contains files; inspect/use that checkout with the update procedure instead. Do not clone over it or recursively take ownership of unknown data. Retain hidden `.figma` configuration, source, server, public/sample assets and the lockfile. **Do not install with `--prod` or omit devDependencies:** the current preview runtime loads Vite, the TypeScript config and its plugins.

Optional original sample-file validator:

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r validation/requirements.txt
.venv/bin/python validation/validate_seed.py --require-files
```

The deployment test starts a temporary loopback preview with isolated test JSON, then stops it. It does not start the main service or use its data store.

## 3. Install the non-root service

Create a dedicated service account only if it does not already exist:

```bash
getent passwd omjourney >/dev/null || sudo useradd --system --user-group --home-dir /var/lib/om-journey --no-create-home --shell /usr/sbin/nologin omjourney
sudo install -d -o omjourney -g omjourney -m 0700 /var/lib/om-journey
sudo install -d -o "$USER" -g omjourney -m 0770 /var/www/om-journey/node_modules/.vite-temp
sudo -u omjourney /usr/bin/node --version
sudo -u omjourney test -r /var/www/om-journey/dist/index.html
sudo install -m 0644 deployment/om-journey.service /etc/systemd/system/om-journey.service
sudo systemd-analyze verify /etc/systemd/system/om-journey.service
sudo systemctl daemon-reload
```

The account must be able to traverse/read the checkout and dependencies, but it need not own or edit application source. `.vite-temp` is the narrowly writable config-bundling cache required by the default Vite config loader. It is owned by the deployment account with group `omjourney` and mode 0770, so both later builds and the service can use it without granting the service write access to application source. Recreate its ownership after dependency replacement if needed. Persistent ChMS JSON is outside the checkout at **`/var/lib/om-journey/chms-demo.json`**, selected by `OM_CHMS_STORAGE_PATH`.

**Existing ChMS data:** before first startup, stop its current writer and back up the old `.data/chms-demo.json` and `.backup`. Copy them to the service's storage directory only if it has no existing committed state. Do not copy over existing service data. For example, after confirming both conditions:

```bash
# This is a migration COPY, not a reset. Do not run against a running writer.
if sudo test -e /var/lib/om-journey/chms-demo.json; then
  echo 'Destination state exists; inspect it instead of overwriting.'; exit 1
fi
sudo install -o omjourney -g omjourney -m 0600 /var/www/om-journey/.data/chms-demo.json /var/lib/om-journey/chms-demo.json
if test -f /var/www/om-journey/.data/chms-demo.json.backup; then
  sudo install -o omjourney -g omjourney -m 0600 /var/www/om-journey/.data/chms-demo.json.backup /var/lib/om-journey/chms-demo.json.backup
fi
```

Omit that copy block for a genuinely new fictional demo. The first state request seeds a new file only if none exists. Corrupt existing JSON fails closed; do not delete it to make a health check pass.

```bash
sudo systemctl enable --now om-journey
sudo systemctl status om-journey --no-pager
curl -fsS http://127.0.0.1:5188/api/chms/health
curl -fsS http://127.0.0.1:5188/api/chms/state >/dev/null
```

Health must be JSON containing `demo: true` and the explicit non-production authentication warning. The state check must also succeed: health alone does not prove that an existing JSON file can be read. There must be **one writer/process** for this store; do not run a second Vite instance against it.

## 4. Add the LAN Nginx site

Review `sudo nginx -T` first. If another site already uses `server_name 192.168.1.203`, resolve that conflict instead of replacing it. Then install this separate site:

```bash
cd /var/www/om-journey
sudo install -m 0644 deployment/nginx-om-journey.conf /etc/nginx/sites-available/om-journey.conf
sudo ln -s /etc/nginx/sites-available/om-journey.conf /etc/nginx/sites-enabled/om-journey.conf
sudo nginx -t && sudo systemctl reload nginx
curl -fsS http://192.168.1.203/api/chms/health
```

Create the symlink only if that specific destination is unused; inspect an existing file/link instead of overwriting it. Do not remove default/other application sites. If syntax validation fails, correct the new site or disable only its new symlink before revalidating; do not reload a broken configuration.

Open **`http://192.168.1.203/parish`**, then verify `/overview` and a normal fictional ChMS workflow. Refresh a direct route to confirm SPA navigation still works. UI and API use the same host; preserve the proxy's `Host` header so the existing API's origin check works.

## 5. Preserve both data stores

- **Server ChMS:** `/var/lib/om-journey/chms-demo.json` and `.backup`. Stop/drain the writer before taking a consistent filesystem copy. Keep backups private and off-host as appropriate. A prior-version `.backup` is not a complete backup policy.
- **Original operations and uploaded file blobs:** browser IndexedDB `om-journey-demo-v1`, schema 3. This stays in each browser profile and is tied to its exact origin. A source checkout, `dist/`, server JSON backup or Git push does not contain it. Use an appropriate browser/profile/IndexedDB backup/export process separately.

Moving from `192.168.1.77:5188` to `http://192.168.1.203`, changing a port, or switching HTTP/HTTPS creates a different browser origin. Existing operations data will **not automatically follow**. Keep the old profile/origin available and back it up; do not use a demo-reset control as a migration. Choose the final public origin once and preserve it across code updates.

## 6. Later updates and code rollback

Use a maintenance window; wait for in-flight edits to finish. In the checkout, require a clean Git working tree. Do not use `git reset --hard`, `git clean`, or a force pull over local changes. Record the current commit and back up state **before** pulling/building:

```bash
cd /var/www/om-journey
set -e
test -z "$(git status --porcelain)" || { echo 'Local changes exist; stop and review.'; exit 1; }
OLD_COMMIT=$(git rev-parse HEAD)
sudo systemctl stop om-journey
BACKUP_DIR="/var/backups/om-journey/$(date -u +%Y%m%dT%H%M%SZ)"
sudo install -d -m 0700 "$BACKUP_DIR"
printf '%s\n' "$OLD_COMMIT" | sudo tee "$BACKUP_DIR/code-commit.txt" >/dev/null
sudo tar -czf "$BACKUP_DIR/chms-state.tgz" -C /var/lib/om-journey .
sudo chmod 0600 "$BACKUP_DIR/chms-state.tgz"
git fetch origin
git switch main
git pull --ff-only origin main
npm exec --yes --package=pnpm@10.34.3 -- pnpm install --frozen-lockfile --ignore-scripts
npm exec --yes --package=pnpm@10.34.3 -- pnpm run typecheck
npm exec --yes --package=pnpm@10.34.3 -- pnpm test
npm exec --yes --package=pnpm@10.34.3 -- pnpm run build
npm exec --yes --package=pnpm@10.34.3 -- pnpm run test:deployment
sudo install -d -o "$USER" -g omjourney -m 0770 node_modules/.vite-temp
sudo systemctl start om-journey
curl -fsS http://127.0.0.1:5188/api/chms/health
curl -fsS http://127.0.0.1:5188/api/chms/state >/dev/null
curl -fsS http://192.168.1.203/api/chms/health
```

If the unit/proxy template changes in a later PR, review/reinstall it and run `daemon-reload`/`nginx -t` before restarting/reloading. This is a manual maintenance procedure, **not an automatic zero-downtime updater**. A failed command stops the procedure; inspect the error and restore a working runtime before ending maintenance.

For a **code-only rollback** in a clean checkout, use the recorded previous commit, reinstall its locked dependencies, rebuild, recreate the writable Vite cache, and restart. For example:

```bash
sudo systemctl stop om-journey
git switch --detach PREVIOUS_VERIFIED_COMMIT
npm exec --yes --package=pnpm@10.34.3 -- pnpm install --frozen-lockfile --ignore-scripts
npm exec --yes --package=pnpm@10.34.3 -- pnpm run build
sudo install -d -o "$USER" -g omjourney -m 0770 node_modules/.vite-temp
sudo systemctl start om-journey
```

Do not restore old JSON automatically during code rollback: that would discard newer records. Check schema compatibility first; a deliberate data restore requires a separate backup of the current store, a stopped writer and an explicit choice of recovery point. Browser operations data has its own separate recovery process. To resume normal updates after a detached rollback, switch back to `main` only after review.

## Troubleshooting

Use `sudo journalctl -u om-journey -n 100 --no-pager` and `sudo nginx -t`. Missing/HTML API replies usually mean static-only hosting or a missing API plugin. Startup permission errors may indicate the wrong Node path, unreadable checkout, or a missing service-writable `.vite-temp`. A 403 from another subnet is expected; review the intended LAN allowlist rather than removing access restrictions blindly. An origin-check 403 requires consistent proxy `Host` and browser `Origin`, not disabling the check. Preserve corrupt JSON and backups for inspection.

The local verification covers source/build/typecheck/regression tests and an isolated real compiled-preview HTTP/API check. Actual Linux systemd, Nginx, permissions and host networking must be validated on **192.168.1.203** during deployment; this PR does not claim those remote checks have already run.
