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

### Optional development directory reader on .204

Only the direct OMAI membership reader needs this change. The staff listener
continues using the verified OM Admin session projection. Before enabling
the parish listener on .204, verify the registry migration
`20260611_church_client_status.sql` and member invite migration
`20261030_member_invite_enrollment` are installed on om-devdb and the correct
development registry is `orthodoxmetrics_db_dev.churches`. Missing status,
approval, module, settings or reader access must leave this integration off.

1. On om-devdb only, have the DBA review
   [parish-eligibility.sql](../server/mariadb/parish-eligibility.sql).
   Its definer needs SELECT on `id`, `is_active`, `client_status` and
   `database_name` from that registry and SELECT on `id`, `church_id`, `role`,
   `is_active`, `is_locked`, `account_status`, `must_change_password`,
   `invite_security_required` and
   `account_expires_at` from `orthodoxmetrics_db_dev.users`. It needs SELECT
   on `user_id`, `church_id` and `product_key` from
   `om_admin_dev.om_admin_effective_permissions`. The installer also needs
   CREATE VIEW for `om_admin_dev.om_journey_46_ready`. Use the approved view
   owner. If the view exists, compare its definition and owner first.
   The script requires a fresh session on om-devdb with om_admin_dev selected
   and never replaces an existing view. For a new installation run

   ```sh
   mariadb --protocol=socket om_admin_dev < server/mariadb/parish-eligibility.sql
   ```

2. A fresh reader receives SELECT on the view from the provisioner. For an
   existing verified TLS-only reader on .204, the DBA should leave the login
   intact and add only this grant

   ```sql
   GRANT SELECT ON om_admin_dev.om_journey_46_ready TO 'om_journey_reader_46_dev'@'192.168.1.204';
   ```

3. Check the login on om-devdb. Use the second command only for a **new**
   reader after confirming no existing account or credential is present.

   ```sh
   sudo bash server/mariadb/provision-dev.sh --check 192.168.1.204 --reader
   sudo bash server/mariadb/provision-dev.sh --create 192.168.1.204 --reader
   ```

4. Transfer a new `/var/lib/om-journey-dev/parish-reader.json` through the
   protected credential channel to the app server's private `readerFile`.
   Verify the reader has exactly five direct SELECT grants on the new view,
   the existing effective permissions view, settings, enabled modules and
   version marker. No raw user, registry or parish records access is needed.
   Writer grants stay unchanged.

The view projects only pairs of church ID 46 and user IDs already holding
Journey permissions there. The central account must be active, unlocked,
unexpired, still assigned to 46 and free of pending password or invitation
security steps. A null church is
allowed only for an administrator or super administrator with explicit rights
to 46. An account reassigned to 296 loses access even if an old permission
remains. This projection does not replace either sign-in authority.

The registry must also have `is_active=1`,
`client_status='active_paid'` and a registry name of `om_church_46_dev` or
its approved legacy label `om_church_46`. The reader and writer
always use the fixed physical database `om_church_46_dev`. No registry
value ever selects a database. Every native membership lookup joins that
view. A suspended or
pre-onboarded church is denied even if its active flag remains set. The
isolated TCP workflow tests status changes, grant isolation and restoration.
For rollback, first stop the optional parish service, then revoke only the
new reader grant if retiring the integration. Keep the staff service intact.

### Optional parish sign-in listener on .204

The staff workspace on om-devapps and port 5196 stays unchanged. To host
parish sign-in without an embedding application, configure a **separate
HTTPS hostname** for a parish virtual host on .204. Bind its single
development process to `127.0.0.1:5197`. Each virtual host uses exactly
one authority. Never select the authority by a browser role or session.

Use the same bare `OM_JOURNEY_CUSTOMER_ORIGIN` in Journey, OM Admin,
Records and Cemetery. The customer launch URL is that origin followed by
`/om-journey/`. Keep the other applications' launch configuration unset
until the dedicated DNS name, TLS certificate and proxy have been verified.
The parish listener rejects the staff hostname and .204 IP even on other
ports because host-only cookies span ports. Keep the parish hostname
separate from the preview, identity provider and any unrelated application.
The database and app-host restrictions still apply to the service on .204.
Keep `deployment/nginx-om-journey.conf` and its Vite preview on port 5188
out of this path.

**Operator dependencies**

- Verify the installed OMAI service implements the [parish commerce contract](https://github.com/Orthodox-Metrics-LLC/omai/blob/4fd095e9b3039b995986e9f2277a2d0001ccda51/docs/parish-commerce-cutover.md).
  Reconcile each active parish user's immutable Keycloak issuer and subject
  with the correct account ID in `omai_commerce_subjects`. Confirm that ID
  identifies the same development user in OM Admin. Never match by email.
  OMAI must verify access-token audience `omai-commerce`, issuer, signature,
  token type and the Journey client. Admin staff stay on the staff pilot.
- Register a confidential authorization-code client in the `orthodoxmetrics`
  realm. Require PKCE S256. Register exactly the public development origin
  followed by `/api/om-journey/v1/auth/callback` as its HTTPS redirect.
  Set `OMAI_JOURNEY_CLIENT_ID` in OMAI to this client ID.
- Use a second confidential service-account client in the `omai` realm
  with audience `omai-commerce` and only the `check-om-journey` resource role.
  Verify an active church 46 Journey purchase, membership, supported grants,
  enabled modules and settings. Supply the separate directory reader described
  above. Signing in cannot create an account, assign a parish or grant access.
- Supply both clients and the current app and OMAI origins in a protected
  **server-only** service environment. Keep credentials out of CLI arguments,
  shell history, repositories and Vite settings.

| Variable | Required value |
| --- | --- |
| `JOURNEY_AUTH_MODE`, `OMJ_KEYCLOAK_ENABLED` | `omai` and `true` |
| `OM_JOURNEY_CUSTOMER_ORIGIN`, `JOURNEY_ORIGIN`, `OMJ_PUBLIC_ORIGIN` | Exact same bare parish HTTPS origin, without trailing slash, path, credentials, query or fragment |
| `JOURNEY_DB_CREDENTIAL`, `JOURNEY_READER_CREDENTIAL` | Separate restricted writer and reader files |
| `OMJ_KEYCLOAK_ISSUER`, `OMAI_SERVICE_ISSUER` | Same trusted HTTPS Keycloak base followed by `/realms/orthodoxmetrics` and `/realms/omai` respectively |
| `OMJ_KEYCLOAK_CLIENT_ID`, `OMJ_KEYCLOAK_CLIENT_SECRET` | Dedicated parish sign-in client and secret |
| `OMAI_SERVICE_CLIENT_ID`, `OMAI_SERVICE_CLIENT_SECRET` | Distinct product-check client and secret |
| `OMAI_COMMERCE_ORIGIN` | Trusted development OMAI HTTPS origin with no trailing slash or path |

Use separate random secrets of 32 to 4096 printable ASCII characters without
spaces. Keep the OM Admin customer token independent. Before serving traffic,
verify HTTPS certificate chains for both authorities on the application host.

**Start and verify**

1. Start `node server/mariadb/parish-listener.cjs` using the protected
   service environment. Serve the matching `parish/dist/` at `/om-journey/`
   on the dedicated virtual host. Its JavaScript and CSS load from
   `/om-journey/assets/` on that same origin. Forward the entire unchanged
   `/api/journey/operator/` prefix and these auth routes to 5197.
   Forward empty same-origin POSTs to `/api/om-journey/v1/auth/start` and
   `/api/om-journey/v1/auth/logout`. Forward GET and the intact query to
   `/api/om-journey/v1/auth/callback`. Preserve the public Host including
   any nondefault port, Origin, Cookie, Set-Cookie, Location, X-Journey-Signin
   and the existing Journey headers. Keep CORS and caching off. Exclude auth
   queries, cookies and credentials from logs.
   Rate-limit starts and callbacks at the proxy and strip Journey cookies
   from requests to unrelated upstreams. Expose only these routes and the
   operator API to this process. The existing staff readiness probe on 5196
   does not cover this listener.
2. At `/om-journey/`, choose **Sign in with OM Identity** with a synthetic
   parish account. Verify the assigned actions and products. With an
   isolated fixture, revoke membership and entitlement separately, check
   access, and verify the work area closes. Confirm that a staff cookie alone
   grants nothing. Check **Sign out of Journey** and revisit the workspace.
3. For rollback, withdraw the customer launch origin in the other apps,
   remove the parish virtual host and stop the parish process. Leave the
   staff virtual host and upstream untouched. No Journey schema migration
   is involved.

The pending sign-in expires in five minutes. Keycloak can expire the code sooner.
The server exchanges the code and verifier, then verifies the bearer at
`/api/omai/product-access/journey-identity`. Only the server holds the
bearers. The browser receives opaque host-only Secure HttpOnly cookies.
Every operator request rechecks OMAI identity, effective permissions and
the per-user product decision. No browser user ID or role can replace them.
No refresh tokens are retained. **Sign out of Journey** ends only this
application session. Keycloak and other products may remain signed in.

This development process holds up to 256 pending authorizations and 512
sessions in memory. Session lifetime ends at the earlier of the provider
expirations or 15 minutes. Restarting signs everyone out. Keep it single
instance. A persistent protected session store, host approval and separate
cutover checks are required for any .203 deployment.

After the Node checks and signed-in build, `node validation/ombrain-signin.mjs`
exercises the mobile sign-in, entitlement revocation and logout paths with
synthetic providers. It requires Playwright Chromium, OpenSSL and NSS
`certutil` on Linux. The fixture trusts its loopback certificate only in a
temporary browser profile.

### Checks

`node --test validation/journey-access.test.cjs validation/journey-workspace.test.cjs test/product-planner.test.cjs`
checks the session boundary and revocation. The operator workflow exercises
the authenticated workspace in Chromium with simulated identity, model and
speech providers and a disposable MariaDB 11.8.6 database. The TCP workflow
exercises both restricted database accounts on an isolated Docker network.

### Customer products and Journey support

Open **Getting started with your parish** to see first steps for your current
permissions. The list comes from the signed-in Journey context. It never
creates a record. The existing forms still require review and an explicit save.

**Products and support** requires the OM Admin product workspace and support
APIs. Enable it only on the existing church 46 development deployment. Both
the OM Admin staff and OMAI identity modes still require a valid Journey
session, an active assignment and a supported action. This panel grants no
membership, role, subscription, new parish or automatic sign-in to other apps.
The local preview and the older platform Journey import stay separate.

1. Apply the approved OM Admin product workspace migration and deploy its API
   with the matching Journey service binding. Enable `OM_ADMIN_PRODUCT_WORKSPACE=1`
   on OM Admin only when its database and permissions checks pass.
   Use a dedicated random token of 32 to 4096 printable ASCII characters with
   no spaces. Store it as `OM_JOURNEY_PRODUCT_TOKEN` in each service's protected
   environment. Keep the other product tokens, model and guide credentials
   separate. Do not put any token in the UI build or a URL.
2. Ship the complete `server/mariadb` directory including `customer.cjs` and
   the matching `parish/dist` build on om-devapps. The product adapter calls
   `https://om-devapps.om.internal/api/admin/products/workspace` and
   `/api/admin/products/support` over verified HTTPS. Preserve the existing
   Journey operator proxy. No new proxy route, SQL change or additional parish
   database grant is needed in Journey.
3. Set `OM_RECORDS_CUSTOMER_ORIGIN` and `OM_CEMETERY_CUSTOMER_ORIGIN` on
   the Journey server only after confirming each development destination.
   Use bare HTTPS origins without a trailing slash, path, query or credentials.
   Records opens `/portal/records?church=46` and Cemetery opens
   `/apps/cemetery/?churchId=46#/map`. Only granted products appear. Missing
   or invalid origins show the product without a link. Each destination checks
   its own sign-in and parish access.
4. Restart the signed-in operator. With a test account open the panel and verify
   the customer number, expected links and personal Journey requests. Use
   **New request**, verify the public response and reply. Check a second user
   cannot see the exchange. Resolve the ticket and refresh to verify replies
   stop. Exercise revocation in an isolated fixture. Never enter real parish
   data for a test.
5. To disable the panel, remove the Journey service token from the operator's
   protected environment and restart it. Revoke its OM Admin binding separately
   if retiring the integration. Keep the existing staff or OMAI configuration.

The browser posts only the request text and a request UUID, plus the title
or a ticket reference. Journey derives the account, church and product on the
server. It forwards no sessions, operator drafts or parish records. OM Admin
returns the viewer's 20 latest Journey requests with up to 20 public messages
each. The panel refreshes on opening, upon return to the tab and every minute
while open and visible. A closed inbox ignores late reads. The workspace
hides its contents until focus returns and the server verifies the session.
A sign-in or sign-out in a second parish tab signals other open tabs to clear
their views when the browser supports BroadcastChannel. No account data
travels on that channel.

Drafts stay in memory. Before posting support text, a guide question, an
operator turn or a native save, the signed-in UI checks the original view
against the current cookie using an empty request. The actual operation
still requires fresh authorization. Account replacement or lost parish
access discards drafts. After access is restored, check the saved records
and support history before starting a new draft. An unconfirmed send offers
**Retry delivery** with the exact original ID and payload. After an interrupted
session, refresh history before sending anything again.

Run the signed-in product checks from the repository root with the project's
dependencies and Playwright Chromium installed.

```sh
node --test validation/journey-access.test.cjs validation/journey-workspace.test.cjs test/product-planner.test.cjs
node_modules/.bin/vite build --config parish/vite.config.mjs
node validation/ombrain-customer.mjs
```

The browser check uses a loopback server, a stub parish store and simulated
OM Admin responses. It covers mobile light and desktop dark layouts, scoped
onboarding, destination changes, lost receipt recovery, replies, resolution,
revocation and separation from an open parish draft.
