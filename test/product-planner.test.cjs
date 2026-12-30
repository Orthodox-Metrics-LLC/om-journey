'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { requestFor, proposalFor, planTurn } = require('../server/product-planner.cjs');
const input = {
  product: 'OM Cemetery', text: 'Record a burial at 054N', csrf: 'excluded',
  actions: [{ id: 'burial', label: 'Add burial', fields: [
    { key: 'code', label: 'Number' },
    { key: 'section', label: 'Section', type: 'select', options: ['not-for-model'] },
  ] }],
};
const answer = { kind: 'draft', actionId: 'burial', fields: { code: '054N' }, message: 'Which section?' };
test('only selected schema and draft go to the planner', () => {
  const normalized = requestFor({ ...input, actor: 'not-for-model', file: 'not-for-model' });
  assert.doesNotMatch(JSON.stringify(normalized), /excluded|not-for-model/);
  const result = proposalFor(normalized, { ...answer, approved: true, url: 'invalid', run: 'now' });
  assert.equal(result.fields.code, '054N');
  assert.deepEqual(Object.keys(result).sort(), ['actionId', 'fields', 'kind', 'message']);
});
test('reject unknown commands, stale drafts, duplicate keys and injected fields', () => {
  for (const invalid of [{ ...answer, kind: 'execute' }, { ...answer, actionId: 'other' },
    { ...answer, fields: { church_id: '1' } }, { ...answer, fields: { code: 54 } }]) {
    assert.throws(() => proposalFor(requestFor(input), invalid));
  }
  assert.throws(() => requestFor({ ...input, draft: { actionId: 'vanished', fields: {} } }));
  assert.throws(() => requestFor({ ...input, actions: [...input.actions, ...input.actions] }));
  assert.throws(() => requestFor({ ...input, text: 'x'.repeat(2001) }));
});
test('no network fallback, redirects, session forwarding or remote cleartext', async t => {
  const old = { ...process.env };
  t.after(() => { for (const name of ['OMBRAIN_OPERATOR_MODEL','OMBRAIN_OPERATOR_URL','OMBRAIN_OPERATOR_TOKEN']) {
    if (old[name] === undefined) delete process.env[name]; else process.env[name] = old[name];
  } });
  process.env.OMBRAIN_OPERATOR_MODEL = 'fixture';
  process.env.OMBRAIN_OPERATOR_URL = 'http://invalid.example/chat';
  const spy = t.mock.method(global, 'fetch', async (_url, options) => {
    assert.equal(options.redirect, 'error');
    assert.doesNotMatch(options.body, /excluded|not-for-model/);
    return Response.json({ choices: [{ message: { content: JSON.stringify(answer) } }] });
  });
  await assert.rejects(planTurn(input));
  assert.equal(spy.mock.callCount(), 0);
  process.env.OMBRAIN_OPERATOR_URL = 'http://127.0.0.1:9876/v1/chat/completions';
  assert.equal((await planTurn(input)).fields.code, '054N');
  assert.equal(spy.mock.callCount(), 1);
});
