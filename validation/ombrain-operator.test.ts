import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { applyCommand, can, createState, demoContext, projectState, ROLE_IDS, type ChmsRole } from '../src/chms/core'
import { CHMS_MODULES } from '../src/chms/registry'
import type { ChmsApi } from '../src/chms/api'
import { DemoRepository } from '../src/data/repository'
import { can as operationsCan, profileFor } from '../src/auth/access'
import type { DemoContextValue } from '../src/data/DemoContext'
import { parishActions } from '../src/components/ombrain/journey-parish'
import { operationsActions } from '../src/components/ombrain/journey-operations'

function parish(role: ChmsRole = 'administrator') {
  let source = createState(CHMS_MODULES)
  const context = demoContext(role)
  const allowed = new Set(CHMS_MODULES.flatMap(module => Object.entries(module.commands)
    .filter(([, def]) => can(context, def.capability)).map(([id]) => id)))
  const api = { role, context, state: projectState(source, CHMS_MODULES, context), busy: false,
    async command(name: string, values: Record<string, string>, key: string) {
      const next = applyCommand(source, CHMS_MODULES, context, name, values, key)
      source = next.state
      return next.result
    },
  } as ChmsApi
  const actions = parishActions(api, allowed)
  function action(id: string) {
    api.state = projectState(source, CHMS_MODULES, context)
    const found = parishActions(api, allowed).find(item => item.id === id)
    assert.ok(found, id)
    return found
  }
  return { action, actions, api, allowed, source: () => source }
}

test('all nine fictional roles use the current action catalog and projected forms', () => {
  for (const role of ROLE_IDS) {
    const { actions, api, allowed } = parish(role)
    assert.ok(actions.length)
    assert.equal(new Set(actions.map(item => item.id)).size, actions.length)
    for (const item of actions) {
      assert.ok(allowed.has(item.id.startsWith('form.') ? 'workflows.submit' : item.id))
      assert.equal(new Set(item.fields.map(input => input.key)).size, item.fields.length)
    }
    assert.deepEqual(parishActions(api, new Set()), [])
    api.state.settings.demo = false as true
    assert.deepEqual(parishActions(api, allowed), [])
  }
  assert.ok(!parish('parishioner').actions.some(a => a.id === 'people.createFamily'))
})

test('new household command preserves its actor, ignores unexpected inputs and replays once', async () => {
  const { action, source } = parish()
  const size = source().collections.households.length
  const input = { householdName: 'Local fixture', firstName: 'Orion', lastName: 'Example', status: 'visitor',
    actorId: 'other', emailConsent: 'true', tenantId: 'untrusted' }
  const family = action('people.createFamily')
  await family.run(input, 'one')
  await family.run(input, 'one')
  assert.equal(source().collections.households.length, size + 1)
  assert.equal(source().collections.people.at(-1)?.emailConsent, false)
  assert.equal(source().audit.at(-1)?.actorId, 'demo-chms:administrator')
})

test('event creates a reservation in parish time and overlapping booking is rejected', async () => {
  const { action, source } = parish()
  const input = { title: 'Test meal', visibility: 'private', type: 'community', capacity: '10',
    facilityId: '102', day: '2027-06-10', startTime: '13:00', endTime: '14:00', recurrence: 'none' }
  const event = action('events.create')
  await event.run(input, 'one')
  assert.equal(source().collections.events.at(-1)?.start, '2027-06-10T17:00:00.000Z')
  assert.equal(source().collections.events.at(-1)?.status, 'draft')
  await assert.rejects(event.run(input, 'two'))
})

test('communications, stewardship, ministry and service requests reach their native modules', async () => {
  const { action, source } = parish()
  await action('communications.compose').run({ title: 'Update', body: 'Test', channel: 'announcement', audienceKind: 'all' }, 'one')
  assert.equal(source().collections.messages.at(-1)?.status, 'draft')
  await action('giving.openBatch').run({ name: 'Local test', method: 'cash', date: '2026-11-04' }, 'two')
  const batchId = source().collections.givingBatches.at(-1)!.id
  await action('giving.record').run({ batchId, method: 'cash', amount: '8.40', date: '2026-11-04', fundId: 'f001' }, 'three')
  assert.equal(source().collections.contributions.at(-1)?.amountCents, 840)
  await action('ministries.create').run({ name: 'Test ministry', description: 'Test', leaderPersonId: 'p002' }, 'four')
  await action('orthodox.submitRequest').run({ type: 'memorial', names: 'Example', personId: 'p002',
    requestedDate: '2027-01-03' }, 'five')
  assert.equal(source().collections.worshipRequests.at(-1)?.type, 'memorial')
})

test('a parishioner can file a request without creating an approval', async () => {
  const { action, source } = parish('parishioner')
  const form = action('form.form-office-inquiry.1')
  await form.run({ personId: 'p009', answer_question: 'How can I help?' }, 'one')
  assert.equal(source().collections.submissions.at(-1)?.status, 'submitted')
  assert.equal(source().collections.submissions.at(-1)?.data.question, 'How can I help?')
})

test('operations use the isolated native browser repository and do not double-post', async () => {
  const repository = await DemoRepository.create({
    indexedDB: null, databaseName: 'operator-' + crypto.randomUUID(),
    fetch: async url => new Response(new Uint8Array(await readFile('public' + String(url)))),
  })
  const state = repository.snapshot(), principalId = '9001'
  const app = { repository, state, principalId, authorization: state.authorization, role: 'parish_administrator',
    interaction: { busy: false, dirty: false }, profile: profileFor(principalId), refresh() {},
    can: action => operationsCan(state.records, state.authorization, principalId, action),
  } as DemoContextValue
  const actions = operationsActions(app, new Map())
  const expense = actions.find(a => a.id === 'operations.expense')!
  const input = { category: '407', amount: '10.45', date: '2026-11-04', description: 'Test', direction: 'income' }
  await Promise.all([expense.run(input, 'one'), expense.run(input, 'one')])
  const after = repository.snapshot().records.oj_transactions
  assert.equal(after.length, state.records.oj_transactions.length + 1)
  assert.equal(after.at(-1)?.direction, 'expense')
  const asset = actions.find(a => a.id === 'operations.asset')!
  await asset.run({ name: 'Test', category: 'Equipment', quantity: '1', unit: 'each',
    status: 'active', condition: 'fair', facility_id: '102' }, 'two')
  assert.equal(repository.snapshot().records.oj_assets.at(-1)?.name, 'Test')
})

import { createServer, type Server } from 'node:http'
import { once } from 'node:events'
import { createChmsTestServer } from '../server/chms-api'

async function listen(server: Server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  return 'http://127.0.0.1:' + address.port
}

test('local planner checks origin and role, refuses remote targets, and produces drafts only', async t => {
  const { server } = createChmsTestServer({ storagePath: '/unused-operator-preview-test.json' })
  let turns = 0
  const model = createServer(async (request, response) => {
    for await (const _chunk of request) { /* drain the isolated fixture */ }
    turns++
    const content = JSON.stringify({ kind: 'draft', actionId: 'events.create', fields: { title: 'Test' }, message: 'Review draft.' })
    response.end(JSON.stringify({ choices: [{ message: { content } }] }))
  })
  const previous = { ...process.env }
  t.after(() => {
    server.close()
    model.close()
    for (const key of ['OMBRAIN_OPERATOR_TOKEN', 'OMBRAIN_OPERATOR_MODEL', 'OMBRAIN_OPERATOR_URL']) {
      if (previous[key] === undefined) delete process.env[key]
      else process.env[key] = previous[key]
    }
  })
  delete process.env.OMBRAIN_OPERATOR_TOKEN
  process.env.OMBRAIN_OPERATOR_MODEL = 'test'
  const origin = await listen(server)
  const modelUrl = await listen(model)
  const send = (role: string, source = origin) => fetch(origin + '/api/chms/ombrain/plan', {
    method: 'POST', headers: { Origin: source, 'Content-Type': 'application/json', 'X-OM-Demo-Role': role },
    body: JSON.stringify({ product: 'OM Journey', text: 'Create event',
      actions: [{ id: 'events.create', label: 'Create event', fields: [{ key: 'title', label: 'Title' }] }] }),
  })
  process.env.OMBRAIN_OPERATOR_URL = 'https://example.invalid'
  assert.equal((await send('administrator')).status, 503)
  process.env.OMBRAIN_OPERATOR_URL = modelUrl
  assert.equal((await send('parishioner')).status, 403)
  assert.equal((await send('administrator', 'https://example.invalid')).status, 403)
  const response = await send('administrator')
  assert.equal(response.status, 200)
  assert.equal((await response.json()).kind, 'draft')
  assert.equal(turns, 1)
})
