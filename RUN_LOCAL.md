# Run OM Journey locally

This is the existing OM Journey operations app expanded with a fictional Orthodox parish ChMS. It is a plain-local React/Vite project. No production deployment, live parish integration or managed hosting is configured.

## Preview the parish workspace

Use fictional data only. The local server provides both the interface and its demo API. Opening the HTML file by itself leaves the app without a parish to load.

For a first look at [the ChMS draft](https://github.com/Orthodox-Metrics-LLC/om-journey/pull/5), use Node 24 and a fresh folder. While the draft is open, clone its branch from a terminal in the parent directory.

```sh
git clone --single-branch --branch codex/chms-parish-life https://github.com/Orthodox-Metrics-LLC/om-journey.git om-chms-review
```

Open a terminal inside `om-chms-review`. If you already have a separate checkout of the review branch, start here. Use a fresh browser profile to keep this demonstration separate from previous Operations data. Leave `OM_CHMS_STORAGE_PATH` unset so the new checkout uses its own fictional parish.

```sh
npm exec --yes --package=pnpm@10.34.3 -- pnpm install --frozen-lockfile --ignore-scripts
npm exec --yes --package=pnpm@10.34.3 -- pnpm exec vite --host 127.0.0.1 --port 5188 --strictPort
```

Open [Parish home](http://127.0.0.1:5188/parish) in two tabs of that browser profile. Choose **Parishioner** in one and **Parish secretary** in the other. Ask the office a question under **My Parish → Requests → Contact the parish**. Review it under **Forms & Requests** in the secretary tab. Use the [parish walkthrough](docs/parish-life.md) to try Sunday planning and memorial visits. [Operations](http://127.0.0.1:5188/overview) remains available.

If port 5188 is occupied, leave the existing server alone. Choose a different free port in the Vite command and use that number in both tabs. Stop your own preview with Ctrl+C.

## Machine-specific Windows LAN example

The source is at `C:\Users\npars\OneDrive\Documents\manus-latest\.work\om-journey\source`. This separate machine uses **http://192.168.1.77:5188/parish**. Original operations remain at `/overview` and in the sidebar. The upper-right fictional role selector provides nine ChMS views. It is not a sign-in screen and has no production credentials.

To start it after the current preview has stopped, open PowerShell in the source directory and run:

```powershell
node node_modules\vite\bin\vite.js --host 192.168.1.77 --port 5188 --strictPort
```

Do not start a second server if port 5188 already has this preview. The address must belong to the computer running Vite. Windows firewall and LAN access remain the computer owner's configuration; this handoff does not modify them.

## Install the source package on another computer

Extract the complete source archive into its own directory. Keep the top-level files, hidden `.figma` configuration, `public/`, `data/`, `server/`, `src/` and `validation/` together. The archive contains source and fictional sample assets, not dependencies or live browser data.

The implementation was tested with Node **24.20.0**, pnpm **10.34.3**, TypeScript **5.9.3** and Vite **8.0.5**. Install a compatible Node 24 runtime using your normal installation process. Use the pinned package manager and lockfile:

```powershell
npm exec --yes --package=pnpm@10.34.3 -- pnpm install --frozen-lockfile --ignore-scripts
npm exec --yes --package=pnpm@10.34.3 -- pnpm run typecheck
npm exec --yes --package=pnpm@10.34.3 -- pnpm test
npm exec --yes --package=pnpm@10.34.3 -- pnpm run build
```

The same commands work in a Linux shell. No global pnpm replacement is necessary. On the current Windows working copy, the existing Corepack installation and task-local cache can also run `corepack.cmd pnpm@10.34.3`.

For loopback-only development on the new machine:

```powershell
npm exec --yes --package=pnpm@10.34.3 -- pnpm exec vite --host 127.0.0.1 --port 5188 --strictPort
```

For LAN access, replace `127.0.0.1` with that machine's actual LAN IP. Do not expose this demonstration directly to the internet. Vite's development server is not a production deployment architecture.

## Two persistence stores — preserve both

Original operations use browser IndexedDB `om-journey-demo-v1`, schema 3, with real sample/uploaded file blobs. They are tied to the browser profile and origin. A different host, port, browser or browser profile has a different operations store. The LAN crypto repair preserves SHA-256 checks on plain HTTP without resetting this database.

New ChMS records use `.data/chms-demo.json` on the computer running Vite. Commands are serialized and atomically replace the JSON file; the previous version is `.data/chms-demo.json.backup`. New seeds are created only when no file exists. Corrupt data fails closed rather than being deleted or reseeded. A bounded Windows rename retry handles transient file locks without deleting the committed file. This is single-process demonstration storage, not a multi-user production database.

Source archives deliberately exclude both live stores. To preserve ChMS demo changes separately, stop its Vite process, then copy both JSON files to a safe local backup. Operational browser changes and uploaded blobs require a separate browser/IndexedDB backup/export process; the source ZIP does not capture them. The original operations reset control affects its original demo namespace, not the ChMS JSON file. Do not use it as a combined backup or reset operation.

`OM_CHMS_STORAGE_PATH` can select an isolated ChMS JSON file for tests. Do not point test runs at the user's main `.data` file. The supplied browser test manages its own origin and temporary file.

## Validation and browser acceptance

`pnpm test` includes all original and ChMS service, privacy, money, workbook and HTTP/persistence suites. The original seed validator needs Python 3 with the `tzdata` package on Windows:

Create a project-local Python environment on Windows if needed (the only additional validator dependency is the pinned timezone data):

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r validation\requirements.txt
.\.venv\Scripts\python.exe validation\validate_seed.py --require-files
```

On Linux, use `.venv/bin/python` instead of the Windows Scripts path.

In the current task's working copy, its prepared virtual environment is `..\.tooling\python\Scripts\python.exe`; the package's inherited `validate:data` script uses `python3` and may not resolve on Windows.

The browser acceptance runner uses the installed Chrome by default, creates a fresh browser context, starts Vite at `127.0.0.1:5189` with isolated ChMS storage, and stops that test server when finished:

```powershell
npm exec --yes --package=pnpm@10.34.3 -- pnpm run test:browser
```

Use an installed Chrome browser or set `CHMS_CHROMIUM_PATH` to a compatible Chromium executable. Set `CHMS_TEST_BROWSER=msedge` to use an installed Edge, or `CHMS_TEST_PORT` to select another free isolated port. Results, fictional screenshots and actual worksheet/CSV downloads are written under `validation/browser-artifacts/`. This does not reset or mutate the normal LAN preview's IndexedDB or ChMS store.

See [Verify locally](docs/parish-life.md#verify-locally) for the member, parish, stewardship and operator checks. Run the build before the compiled route check.

## Important demonstration boundaries

All parish names and records are fictional. Role headers are intentionally user-selectable demo identity, not authentication. Payments, email, SMS, recurring delivery, website publication and external record authorization are labeled simulations/adapters. Scheduled communications run only through an authorized manual queue command. Calendar fixtures are not an authoritative liturgical calendar. Journey stores authorized opaque OM Records references, not competing sacramental registers. Management reports are not double-entry general-ledger or certified fund accounting.

See `docs/feature-matrix.md`, `docs/workflow-verification.md`, `docs/production-readiness.md`, `docs/preservation-report.md` and the eight `docs/modules/` documents for implementation evidence and remaining work.
