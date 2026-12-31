# Deploy OM Journey to 192.168.1.203

Target source directory: **`/var/www/om-journey`**. Public LAN URL: **`http://192.168.1.203/parish`**. Original operations: **`http://192.168.1.203/overview`**.

## Scope and important limits

These instructions run the existing application as a **LAN demonstration**, not a production-secured parish system. The fictional role selector and `X-OM-Demo-Role` header are not authentication. Do not enter real parish, pastoral, financial or sacramental records, and do not publish this service on the internet. See [production readiness](docs/production-readiness.md) before any real deployment.

The supplied service uses the compiled `dist/` UI and the existing **Vite preview API plugin** in `server/chms-api.ts`. Vite preview is a demonstration/preview runtime, not a production web-server architecture. Do **not** serve `dist/` alone: that would omit `/api/chms/*`. Nginx proxies both UI and API to one loopback process, preserving the same browser origin.

No deployment to this server has been performed by this PR. The instructions assume a Debian/Ubuntu-style Linux host with systemd and Nginx. Review existing services, ports and files first; do not overwrite another application's Nginx site or an existing Journey checkout/data store.

## Guide me on the LAN preview

In `/parish` open **Open OMBrain conversation → Guide me**. Four navigation walkthroughs cover the home page, event calendar, Sunday and theme. The launcher appears when the local guide service reports that OMBrain has an active course. Only enter fictional examples. Closing the conversation or switching demo roles clears local progress.

The existing Journey LAN service on om-app01 keeps port 5188. A separate unprivileged `om-journey-preview-guide.service` runs the release copies of `server/preview-guide-relay.cjs` and `server/product-guide.cjs` on 127.0.0.1 port 5197. The deployment helper installs those two files outside the Vite directory. Only this service receives the protected Journey guide environment. Never set a guide token in the Vite or build process. The service only requests the four preview lesson IDs from OMBrain. Do not expose the relay on the LAN, route other paths through it, trust the role selector for access, or share credentials with Cemetery.

The same-origin `/api/chms/ombrain/guide` endpoint checks the origin and the guide request header. It passes only explicit walkthrough inputs to the relay. It does not forward session headers, parish state, roles or drafts. Failure leaves the demo and the signed-in staff workspace independent. Staff authentication and database configuration are unchanged. Disable the relay to take the preview guide offline without restarting Journey.

Run `node --test test/preview-guide.test.cjs validation/ombrain-preview-guide.test.ts` using Node 24. The existing browser check covers opening the guide in a mobile viewport. After installation, check the preview service locally with `curl -fsS http://127.0.0.1:5197/ready`, then open the guide from the demo using a fictional question. The readiness response alone does not verify a model answer.

## Automatic updates after a merge

Use this option on the existing **192.168.1.203 LAN demonstration** installed below. The timer is specific to `Orthodox-Metrics-LLC/om-journey`, the `main` branch, `om-journey.service` and port 5188. It leaves Nginx, the public Journey service, the checkout at `/var/www/om-journey`, the service account and both data stores in place.

### Enable once on .203

After the deployment PR merges, use a terminal on .203 with sudo. Run this from a fresh checkout of the reviewed `main` revision. The installer verifies the existing service, clean checkout, Node 24, state, LAN and loopback responses and outbound GitHub access. A different service layout requires review. For a new host, complete sections 1 through 4 first.

```bash
sudo bash deployment/install-auto-deploy.sh
```

If the server has `/etc/systemd/system/om-journey.service.d/allowed-host.conf`, leave it in place. The installer accepts a single allowed-host environment setting such as `__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS`. It checks the effective service settings before and after the reload, preserving the environment. Other overrides still require review. A stop at the original override check occurs before installation, so a fresh checkout of the corrected installer can be used directly.

The first run starts a build immediately and waits for the result. Later checks occur about 90 seconds after the preceding run finishes. The service stays online during the build. Activation briefly stops the sole writer, so an in-flight edit may need a retry. Reload an existing browser tab to see the new interface.

- The updater compares the published branch tip with the active release. GitHub must identify that exact commit as the result of a merged PR into this repository's `main`. Open PRs, unmerged closures, direct pushes and changes on other branches do not trigger activation. A direct push on top of a merge waits for the next merged tip. A newer tip during a build supersedes the candidate. The candidate must descend from the installed revision.
- Git and the GitHub API use public read access. No webhook, inbound port, SSH key, personal token or public Actions runner is required. The host needs outbound HTTPS to GitHub and the npm registry. Protect the merge path as a release decision. The installed controller, unit files and builder are root-owned. Changes to those files require a reviewed installer rerun.
- The separate `omjourney-build` account installs frozen dependencies with lifecycle scripts disabled. A second systemd unit runs type checking, regression tests, the build and the isolated compiled HTTP checks in a private network namespace. The builder cannot read the service's private store.
- The controller seals the candidate under `/opt/om-journey-deploy/releases`, snapshots the stopped writer's JSON files under `/var/backups/om-journey/auto`, then switches the `current` link. It verifies the compiled page, API, readable state and release ID through both loopback and Nginx. A failed switch restores the prior code and checks its health. The next run recovers an interrupted switch before considering another release. It keeps the previous release and seven completed local snapshots. Keep independent backups as described below.
- Existing browser data stays on the same origin. A rollback never overwrites state. Changes requiring an incompatible schema or a new host configuration need a planned migration before merging.

### Check or pause

```bash
systemctl is-enabled om-journey-update.timer
systemctl list-timers om-journey-update.timer --no-pager
sudo journalctl -u om-journey-update.service -n 60 --no-pager
curl -fsS http://192.168.1.203/journey-release.json
```

The release endpoint appears after the first managed build. Compare its `sha` and `pr` with the merged commit and PR number. If the timer is active but the endpoint is missing, check the journal. A failed build or activation waits 30 minutes before retrying that same revision. A different merged revision is eligible on the next check. After correcting a problem, run `sudo python3 -I /opt/om-journey-deploy/auto_deploy.py --retry` for an immediate retry.

For a manual code rollback, pause the timer, wait for an in-progress update to finish and select the previous verified release. Review the cause before re-enabling the timer.

```bash
sudo systemctl disable --now om-journey-update.timer
systemctl is-active om-journey-update.service
sudo python3 -I /opt/om-journey-deploy/auto_deploy.py --rollback
```

Resume with `sudo systemctl enable --now om-journey-update.timer`. While managed releases are installed, the `20-managed-release.conf` override selects the runtime. Keep the original checkout unchanged as the initial fallback. Do not use section 6 alongside the updater.

To test the updater locally without a web server or production data, run `bash validation/journey-enrollment.test.sh`, `python3 -B -m unittest discover -s validation -p auto_deploy_test.py` and `systemd-analyze verify deployment/om-journey-update.{service,timer}` in Bash.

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

Use the reviewed `main` branch.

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

## 6. Manual updates and code rollback for unmanaged installations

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
