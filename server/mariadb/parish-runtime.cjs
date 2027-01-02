'use strict';
const http = require('node:http');
const { openDevelopmentStore, openMembershipReader } = require('./dev-store.cjs');
const { createMembershipFor, createStaffLookup, isParishOrigin } = require('./parish-access.cjs');
const { createJourneyLookup } = require('./journey-access.cjs');
const { createCustomerClient } = require('./customer.cjs');
const { createParishOperator } = require('./operator.cjs');
const { planTurn } = require('../product-planner.cjs');

// Only the dedicated loopback listener has a readiness endpoint. The ordinary
// operator, embedded parish integration and Vite preview do not serve it.
function createStaffHandler(pool, operator) {
  const stamp = process.env.OM_JOURNEY_RELEASE_SHA;
  const revision = /^[0-9a-f]{40}$/.test(stamp || '') ? stamp : null;
  return async (req, res) => {
    if (req.url !== '/healthz') return operator(req,res);
    const send = (status, body) => {
      res.writeHead(status, {'Content-Type':'application/json', 'Cache-Control':'no-store'});
      res.end(JSON.stringify(body));
    };
    if (req.method !== 'GET' || req.socket.remoteAddress !== '127.0.0.1' ||
        req.headers.host !== '127.0.0.1:' + req.socket.localPort ||
        Object.keys(req.headers).some(h => /^(forwarded$|x-forwarded-|x-real-ip$|origin$|cookie$|authorization$)/.test(h)))
      return send(404,{error:'not_found'});
    try {
      // The service pool checks TLS and restricted grants on every checkout.
      const db = await pool.getConnection();
      try {
        const [[row]] = await db.execute(
          'SELECT DATABASE() AS db_name, @@hostname AS host, schema_version FROM journey_parish WHERE church_id=46');
        if (row?.db_name !== 'om_church_46_dev' || row.schema_version !== 1 ||
            !/^om-devdb(?:[.]om[.]internal)?$/i.test(row.host)) throw Error('Wrong parish store');
      } finally { await db.release(); }
    } catch {
      return send(503,{ok:false});
    }
    return send(200,{ok:true,app:'om-journey',environment:'development',database:true,revision});
  };
}

// Bind behind the same-origin HTTPS proxy. The separate preview process
// must never be in this path or have access to session or DB credentials.
async function openWorkspace({ appOrigin, credentialFile, readerFile, mode, access, customerOrigin }) {
  const approved = customerOrigin === undefined
    ? ['https://om-devapps.om.internal','https://192.168.1.204'].includes(appOrigin)
    : mode === 'omai' && isParishOrigin(appOrigin,customerOrigin);
  if (!approved) throw Error('Expected the development HTTPS origin');
  let pool, reader;
  async function close() { await Promise.all([reader?.end(),pool?.end()]); }
  try {
    let lookup;
    if (mode === 'omai') {
      // The host supplies its own server-side user session and separate
      // service token. No handler trusts a user ID from request headers.
      if (![access?.getSession,access?.getServiceToken].every(f=>typeof f==='function') ||
          new URL(access.origin).protocol !== 'https:' || new URL(access.origin).origin !== access.origin)
        throw Error('Missing OMAI authority');
      reader = await openMembershipReader(readerFile);
      lookup = createJourneyLookup({origin:access.origin,getSession:access.getSession,
        getServiceToken:access.getServiceToken,membershipFor:createMembershipFor(reader)});
    } else if (mode === 'om-admin-staff' && !access && !readerFile) {
      lookup = createStaffLookup({origin:appOrigin});
    } else {
      throw Error('Select exactly one development identity provider');
    }
    pool = await openDevelopmentStore(credentialFile);
    const operator = createParishOperator({pool, origin:appOrigin, planTurn, lookup, bindSession:true,
      customer:createCustomerClient()});
    return {handle:mode === 'om-admin-staff' ? createStaffHandler(pool,operator) : operator, close};
  } catch (err) {
    await close();
    throw err;
  }
}

async function runStaffPilot() {
  if (process.env.JOURNEY_AUTH_MODE !== 'om-admin-staff') throw Error('Staff mode is opt-in');
  const workspace = await openWorkspace({
    appOrigin:process.env.JOURNEY_ORIGIN, credentialFile:process.env.JOURNEY_DB_CREDENTIAL,
    mode:process.env.JOURNEY_AUTH_MODE, readerFile:process.env.JOURNEY_READER_CREDENTIAL
  });
  const server = http.createServer({requestTimeout:15000},(req,res)=>{
    workspace.handle(req,res).catch(()=>{
      if (!res.headersSent) res.writeHead(503,{'Cache-Control':'no-store'});
      res.end();
    });
  });
  server.once('error',async () => {
    await workspace.close();
    console.error('Journey operator could not bind to loopback.');
    process.exitCode = 1;
  });
  function stop() { server.close(()=>void workspace.close()); }
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  server.listen(5196,'127.0.0.1',()=>console.log('Journey staff pilot listening on loopback.'));
}
if (require.main === module) runStaffPilot().catch(() => {
  console.error('Journey staff pilot unavailable. Check the host, HTTPS origin, auth mode and credential.');
  process.exitCode = 1;
});

module.exports = { openWorkspace, createStaffHandler };
