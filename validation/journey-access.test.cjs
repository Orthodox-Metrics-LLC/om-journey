'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createJourneyLookup } = require('../server/mariadb/journey-access.cjs');
const { available } = require('../server/mariadb/commands.cjs');

const origin = 'https://authority.example.invalid';
const base = origin + '/api/omai/product-access/';
const identity = { userId: 27, expires: 2000000000 };
const member = { userId: 27, churchId: 46, active: true, environment: 'development',
  capabilities: ['people.manage', 'people.manage', 'admin', 'facilities.read'] };
const forged = { headers: { authorization: 'Bearer browser', cookie: 'demo=admin' },
  body: { userId: 98, capabilities: ['vendors.create'], entitled: true } };

function fixture(overrides = {}) {
  const calls = [];
  const lookup = createJourneyLookup({
    origin, now: () => identity.expires * 1000 - 1000,
    getSession: async () => ({ userId: 27, accessToken: 'person' }),
    getServiceToken: async () => 'service',
    membershipFor: async (userId, churchId) => userId === 27 && churchId === 46 ? member : null,
    request: async (url, options) => {
      calls.push({ url, options });
      return Response.json(url.endsWith('journey-identity') ? identity : { allowed: true });
    },
    ...overrides,
  });
  return { lookup, calls };
}

test('only server credentials, exact user decision and supported membership grants reach Journey', async () => {
  const { lookup, calls } = fixture();
  const subject = await lookup(forged);
  assert.deepEqual(subject, { userId: 27, churchId: 46, verified: true, environment: 'development',
    entitled: true, capabilities: ['people.manage', 'facilities.read'] });
  assert.deepEqual(available(subject), ['people.createFamily', 'people.addPerson']);
  assert.deepEqual(calls.map(({ url, options }) => [url, options.headers.Authorization]), [
    [base + 'journey-identity', 'Bearer person'],
    [base + 'parishes/46/products/om-journey?userId=27', 'Bearer service'],
  ]);
  for (const { options } of calls) {
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.cache, 'no-store');
    assert.deepEqual(Object.keys(options.headers).sort(), ['Accept', 'Authorization']);
  }
});

test('no session, missing providers, invalid origins and browser assertions cannot start a lookup', async () => {
  for (const overrides of [{ getSession: () => null }, { getServiceToken: undefined }, { membershipFor: undefined },
    { origin: 'http://authority.example.invalid' }, { origin: origin + '/path' }, { origin: 'invalid' }]) {
    const { lookup, calls } = fixture(overrides);
    assert.equal(await lookup(forged), null);
    assert.equal(calls.length, 0);
  }
});

test('reject changed or expired identities, mismatched memberships, redirects and provider failures', async () => {
  let clock = identity.expires * 1000 - 1;
  for (const overrides of [
    { request: async () => Response.json({ ...identity, userId: 98 }) },
    { now: () => identity.expires * 1000 },
    { now: () => clock++ },
    { getServiceToken: () => 'person' },
    { request: async () => ({ status: 200, redirected: true, json: () => identity }) },
    { request: async () => Response.json(identity, { status: 403 }) },
    { request: async () => { throw Error('provider unavailable'); } },
    ...[{ active: false }, { userId: 98 }, { churchId: 47 }, { environment: 'production' },
      { capabilities: ['super_admin'] }].map(change => ({ membershipFor: () => ({ ...member, ...change }) })),
  ]) assert.equal(await fixture(overrides).lookup(forged), null);
});

test('an OMAI revocation takes effect on the next check with no staging fallback', async () => {
  let allowed = true;
  const requests = [];
  const { lookup } = fixture({ request: async url => {
    requests.push(url);
    return Response.json(url.endsWith('journey-identity') ? identity : { allowed });
  } });
  assert.equal((await lookup(forged)).entitled, true);
  allowed = false;
  assert.equal(await lookup(forged), null);
  allowed = 'true';
  assert.equal(await lookup(forged), null);
  const pair = [base + 'journey-identity', base + 'parishes/46/products/om-journey?userId=27'];
  assert.deepEqual(requests, [...pair, ...pair, ...pair]);
});
