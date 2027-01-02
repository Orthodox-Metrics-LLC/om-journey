'use strict';

const { settingsFor } = require('./parish-access.cjs');
const churchId = 46;
const supported = new Set(['people.manage', 'vendors.create', 'facilities.create', 'assets.create', 'facilities.read']);
const bearer = value => typeof value === 'string' && /^[A-Za-z0-9._~+/-]+=*$/.test(value);

const actor = id => Number.isSafeInteger(id) && id > 0 && id <= 2147483647;
const fresh = (time, expiresAt) => Number.isSafeInteger(time) && time >= 0 && time < expiresAt;
function trusted(origin) {
  try {
    const site = new URL(origin);
    return site.protocol === 'https:' && site.origin === origin;
  } catch { return false; }
}

async function check(origin, path, token, request) {
  const response = await request(origin + '/api/omai/product-access/' + path, {
    method: 'GET', redirect: 'error', credentials: 'omit', cache: 'no-store',
    signal: AbortSignal.timeout(5000),
    headers: { Accept: 'application/json', Authorization: 'Bearer ' + token },
  });
  if (response.status !== 200 || response.redirected) return null;
  return response.json();
}

// The same OMAI subject mapping is required before starting a parish
// session and on every subsequent operation. No token claims are read here.
async function verifyJourneyIdentity({ origin, accessToken, request = fetch, now = Date.now }) {
  if (!trusted(origin) || !bearer(accessToken)) return null;
  const identity = await check(origin, 'journey-identity', accessToken, request);
  if (!actor(identity?.userId) || !Number.isSafeInteger(identity.expires)) return null;
  const expiresAt = identity.expires * 1000;
  if (!Number.isSafeInteger(expiresAt) || !fresh(now(), expiresAt)) return null;
  return {userId:identity.userId, expiresAt};
}

// All dependencies, including the OMAI origin, come from the development server.
// Recheck each time, including the command service's check before commit.
function createJourneyLookup({ origin, getSession, getServiceToken, membershipFor, request = fetch, now = Date.now } = {}) {
  const denied = async () => null;
  if (![getSession, getServiceToken, membershipFor, request, now].every(fn => typeof fn === 'function')) return denied;
  if (!trusted(origin)) return denied;

  return async function lookup(req) {
    try {
      const { userId, accessToken } = await getSession(req) || {};
      if (!actor(userId)) return null;
      const identity = await verifyJourneyIdentity({origin, accessToken, request, now});
      if (identity?.userId !== userId) return null;

      const serviceToken = await getServiceToken();
      if (!bearer(serviceToken) || serviceToken === accessToken) return null;
      const access = await check(origin, 'parishes/46/products/om-journey?userId=' + userId, serviceToken, request);
      if (access?.allowed !== true) return null;

      // Check live registry, modules and membership after the potentially
      // slow service call. A sign-out during either check invalidates this read.
      const member = await membershipFor(userId, churchId);
      if (member?.userId !== userId || member.churchId !== churchId || member.active !== true ||
          member.environment !== 'development' || !Array.isArray(member.capabilities)) return null;
      const settings = settingsFor(member.settings);
      if (member.settings !== undefined && !settings) return null;
      const capabilities = [...new Set(member.capabilities.filter(cap => supported.has(cap)))];
      if (!capabilities.length) return null;

      const current = await getSession(req);
      if (current?.userId !== userId || current.accessToken !== accessToken || !fresh(now(), identity.expiresAt))
        return null;
      return { userId, churchId, capabilities, ...(settings ? {settings} : {}), verified: true, environment: 'development', entitled: true };
    } catch {
      // Transport and provider errors can contain credentials. Deny without forwarding them.
      return null;
    }
  };
}

module.exports = { createJourneyLookup, verifyJourneyIdentity };
