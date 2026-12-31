# Signed-in Journey development workspace

Build this entry independently of the fictional preview. The new app resolves
its user, church, fiscal year and currency from the server. It mounts OMBrain
directly in the workspace. People and families, vendors, facilities and assets
are the five available creation workflows. No command exists yet for the other
Journey modules. Users can type or dictate, edit a draft and explicitly save.
The planner cannot call the command handler.

## Development setup

Church 46 already has the ten-table core and module schema 2 on om-devdb. Skip
the original bootstrap installer and keep its existing command credential.
A trusted HTTPS reverse proxy on om-devapps serves both the static workspace
and the operator API. Keep its origin separate from any sample app. Use Node 24
and install the application dependencies from its locked workspace.

```sh
npm exec --yes --package=pnpm@10.34.3 -- pnpm install --frozen-lockfile --ignore-scripts
node_modules/.bin/vite build --config parish/vite.config.mjs
```

Publish only `parish/dist/` under `/om-journey/` on the HTTPS development site.
Pass `/api/journey/operator/` unmodified to the dedicated operator process.
Preserve Origin, Cookie and custom request headers. No CORS or proxy caching.
Do not route unknown paths to the preview. The development host must trust
the HTTPS certificate. Never disable certificate verification.

The Node service needs the MariaDB runtime driver (`mariadb@3.5.2` for native
verified TLS or `mysql2@3.15.3` for the explicit CA mode). Install it in an
isolated service prefix and supply its node_modules via NODE_PATH. Keep the
credential file readable only by the systemd identity, outside the source tree.
For conversation, configure the service's protected `OMBRAIN_OPERATOR_URL`,
`OMBRAIN_OPERATOR_MODEL` and `OMBRAIN_OPERATOR_TOKEN` for the approved HTTPS
planner. If it is offline, available actions still open editable forms.

### Step-by-step Journey guidance

Ship `server/product-guide.cjs` beside `server/product-planner.cjs` and build
the parish entry with the matching `ProductGuide.tsx`. Set `OMBRAIN_GUIDES_URL`
to the OMBrain HTTPS origin and `OMBRAIN_GUIDES_TOKEN` to its dedicated Journey
guide credential in the protected service environment. Restart the signed-in
operator service after configuration. Leave either setting absent to hide
**Guide me**. Keep these settings away from the browser and the preview service.

The browser posts a guide turn to `/api/journey/operator/guide` with the same
origin, session, operator header and signed view as the other workspace reads.
The operator derives the lessons from the current grants and checks that the
same view is still valid before returning a reply. The separate guide client
sends the permitted lesson IDs and guide input to `/brain/product-guides/journey`.
It does not attach a parish directory, actor identity, operator draft or cookie.
Use general questions and leave personal information out of the question.

Try **Guide me** with a vendor-only staff account. The account should be able to
check access and learn how to add a vendor. A user with membership access can
also learn how to register a family or add a person to a household. Facilities
and assets each require their own creation permission. Guidance leaves the
current draft untouched. Saving still requires the native form’s save button.

### OM Admin staff pilot on .204

Enable only when OM Admin is serving its authenticated
`GET /api/admin/journey/session` on the same origin with Secure, HttpOnly
session cookies. The operator requests this endpoint on every authorization
check and forwards only the OM Admin session. The server requires an active
development user for church 46, filtered capabilities and current settings.
This mode trusts the development OM Admin entitlement projection.

```sh
JOURNEY_AUTH_MODE=om-admin-staff \
JOURNEY_ORIGIN=https://om-devapps.om.internal \
JOURNEY_DB_CREDENTIAL=/etc/om-journey/parish-db.json \
node server/mariadb/parish-runtime.cjs
```

This command starts the loopback listener on port 5196. It creates no
credentials, user grants or settings. Leave JOURNEY_READER_CREDENTIAL unset.
A staff member signs into OM Admin before opening `/om-journey/`.

### Local readiness and release identity

The staff listener accepts `GET http://127.0.0.1:5196/healthz` on om-devapps.
Keep this path out of the reverse proxy. Use a direct loopback connection
with no cookies, authorization, Origin or forwarding headers.

```sh
curl --noproxy '*' --fail --silent --show-error --max-time 10 http://127.0.0.1:5196/healthz
```

HTTP 200 returns `{"ok":true,"app":"om-journey","environment":"development","database":true,"revision":null}`
for an unstamped installation. The release worker can set
`OM_JOURNEY_RELEASE_SHA` before starting the process, using the full 40-character
lowercase Git SHA from its verified build artifact. Leave it unset when the
artifact cannot be verified. The service captures the value at startup and
returns null if it is missing or malformed. A valid stamp is supplied by the
worker and does not independently attest to the files on disk.

The probe checks the existing restricted connection and the church 46 core
schema marker on om-devdb. A database or target failure returns HTTP 503
with `{"ok":false}`. It reads no parishioner data and tests neither user
authorization nor the planner. The embedded OMAI integration and fictional
preview have no such route. The preview's `/api/chms/health` and
`/journey-release.json` cannot identify the signed-in workspace.

### Parish users with OM identity and OMAI

Use `openWorkspace({mode:'omai', appOrigin, credentialFile, readerFile, access})`
from `server/mariadb/parish-runtime.cjs` inside the server that owns parish
sessions. Route the API prefix to the returned `handle` before parsing the
request body. Call `close()` on shutdown. The host must supply `access.origin`
for the development OMAI service, `access.getSession(req)` returning the
verified user ID and access token, and `access.getServiceToken()` for the
independent entitlement decision. The client cannot choose an identity mode.
No failure falls back to staff authorization.

The directory reader is separate from the parish writer. When this mode is
needed, a DBA on om-devdb can prepare the restricted login for .204 with

```sh
sudo bash server/mariadb/provision-dev.sh --check 192.168.1.204 --reader
sudo bash server/mariadb/provision-dev.sh --create 192.168.1.204 --reader
```

Transfer `/var/lib/om-journey-dev/parish-reader.json` through the protected
credential channel to the private `readerFile` on the app server. The reader
requires exactly four SELECT grants on the effective permissions view and
the settings, enabled modules and version marker tables. Existing command
grants remain unchanged.

### Checks

`node --test validation/journey-access.test.cjs validation/journey-workspace.test.cjs test/product-planner.test.cjs`
checks the session boundary and revocation. The operator workflow exercises
the authenticated workspace in Chromium with simulated identity, model and
speech providers and a disposable MariaDB 11.8.6 database. The TCP workflow
exercises both restricted database accounts on an isolated Docker network.
