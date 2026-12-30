'use strict';

const { settingsFor } = require('./parish-access.cjs');
const churchId = 46;
const supported = new Set(['people.manage', 'vendors.create', 'facilities.create', 'assets.create', 'facilities.read']);
const bearer = value => typeof value === 'string' && /^[A-Za-z0-9._~+/-]+=*$/.test(value);

// All dependencies, including the OMAI origin, come from the development server.
// Recheck each time, including the command service's check before commit.
function createJourneyLookup({ origin, getSession, getServiceToken, membershipFor, request = fetch, now = Date.now } = {}) {
  const denied = async () => null;
  if (![getSession, getServiceToken, membershipFor, request, now].every(fn => typeof fn === 'function')) return denied;
  try {
    const site = new URL(origin);
    if (site.protocol !== 'https:' || site.origin !== origin) return denied;
  } catch { return denied; }

  async function check(path, token) {
    const response = await request(origin + '/api/omai/product-access/' + path, {
      method: 'GET', redirect: 'error', credentials: 'omit', cache: 'no-store',
      signal: AbortSignal.timeout(5000),
      headers: { Accept: 'application/json', Authorization: 'Bearer ' + token },
    });
    if (response.status !== 200 || response.redirected) return null;
    return response.json();
  }

  return async function lookup(req) {
    try {
      const { userId, accessToken } = await getSession(req) || {};
      if (!Number.isSafeInteger(userId) || userId < 1 || userId > 2147483647 || !bearer(accessToken)) return null;
      const identity = await check('journey-identity', accessToken);
      if (identity?.userId !== userId || !Number.isSafeInteger(identity.expires)) return null;
      const expiresAt = identity.expires * 1000;
      const fresh = (time) => Number.isSafeInteger(time) && time >= 0 && time < expiresAt;
      if (!Number.isSafeInteger(expiresAt) || !fresh(now())) return null;

      const member = await membershipFor(userId, churchId);
      if (member?.userId !== userId || member.churchId !== churchId || member.active !== true ||
          member.environment !== 'development' || !Array.isArray(member.capabilities)) return null;
      const settings = settingsFor(member.settings);
      if (member.settings !== undefined && !settings) return null;
      const capabilities = [...new Set(member.capabilities.filter(cap => supported.has(cap)))];
      if (!capabilities.length) return null;

      const serviceToken = await getServiceToken();
      if (!bearer(serviceToken) || serviceToken === accessToken) return null;
      const access = await check('parishes/46/products/om-journey?userId=' + userId, serviceToken);
      if (access?.allowed !== true || !fresh(now())) return null;
      return { userId, churchId, capabilities, ...(settings ? {settings} : {}), verified: true, environment: 'development', entitled: true };
    } catch {
      // Transport and provider errors can contain credentials. Deny without forwarding them.
      return null;
    }
  };
}

module.exports = { createJourneyLookup };
