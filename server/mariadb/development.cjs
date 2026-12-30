'use strict';
const { openDevelopmentStore } = require('./dev-store.cjs');
const { createParishOperator } = require('./operator.cjs');
const { createJourneyLookup } = require('./journey-access.cjs');

// A host-owned session, membership directory and OMAI service are required.
// Never attach these routes to the demo's role picker or Vite process.
async function openParishOperator({ credentialFile, appOrigin, access, planTurn }) {
  if (![access?.getSession, access?.getServiceToken, access?.membershipFor].every(fn=>typeof fn === 'function')) {
    throw Error('Missing development access provider');
  }
  const lookup = createJourneyLookup(access);
  const pool = await openDevelopmentStore(credentialFile);
  try {
    const handle = createParishOperator({pool, origin:appOrigin, lookup, planTurn});
    return {handle, close:()=>pool.end()};
  } catch (error) { await pool.end(); throw error; }
}
module.exports = {openParishOperator};
