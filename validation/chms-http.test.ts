import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm, mkdir } from 'node:fs/promises'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { createChmsTestServer, createChmsService } from '../server/chms-api'
import { addRow, assertOwn, can, ChmsError, demoContext, findRow, makeRow, type DomainModule } from '../src/chms/core'
const module: DomainModule = {
  id: 'http-test', collections: ['people'],
  seed: () => ({ people: [makeRow('p009', { firstName: 'Fictional', lastName: 'Member', householdId: 'h009' }), makeRow('p010', { firstName: 'Protected', lastName: 'Member', householdId: 'h010' })] }),
  commands: {
    'test.staff': { capability: 'people.manage', run(state, context, payload) { return { message: 'Person saved', record: addRow(state, 'people', { firstName: String(payload.firstName), lastName: 'Demo', householdId: 'h009' }, 'p') } } },
    'test.own': { capability: 'portal.self', run(state, context, payload) { const person = findRow(state, 'people', payload.personId, context); assertOwn(context, person.id, person.householdId); person.firstName = String(payload.firstName); return { message: 'Own person updated', record: person } } },
  },
  project: (state, context) => ({ people: state.collections.people.filter(row => can(context, 'people.read') || row.id === context.personId) }),
}
async function fixture() {
  await mkdir('validation/.tmp', { recursive: true })
  const directory = await mkdtemp(path.resolve('validation/.tmp/http-'))
  const storagePath = path.join(directory, 'state.json')
  const { server, service } = createChmsTestServer({ storagePath, modules: [module] })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const request = async (pathname: string, options: RequestInit = {}) => { const response = await fetch(base + pathname, options); return { status: response.status, data: await response.json() } }
  const command = (action: string, payload: Record<string, any>, id = 'cmd-1', role = 'administrator', extra: Record<string, string> = {}) => request('/api/chms/command', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-OM-Demo-Role': role, 'X-OM-Tenant': '1', ...extra }, body: JSON.stringify({ action, payload, commandId: id }) })
  const dispose = async () => { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); await rm(directory, { recursive: true, force: true }) }
  return { request, command, dispose, directory, storagePath, service }
}

test('HTTP default role is parishioner; health clearly disclaims production authentication', async () => {
  const f = await fixture(); try { const health = await f.request('/api/chms/health'); assert.equal(health.status, 200); assert.match(health.data.authentication, /NOT PRODUCTION/); const state = await f.request('/api/chms/state'); assert.equal(state.data.context.role, 'parishioner'); assert.deepEqual(state.data.state.collections.people.map((row: any) => row.id), ['p009']); assert.deepEqual(state.data.state.receipts, {}) } finally { await f.dispose() }
})
test('HTTP rejects unknown identity and foreign parish before returning any records', async () => {
  const f = await fixture(); try { assert.equal((await f.request('/api/chms/state', { headers: { 'X-OM-Demo-Role': 'superuser' } })).status, 401); assert.equal((await f.request('/api/chms/state', { headers: { 'X-OM-Tenant': '2' } })).status, 403) } finally { await f.dispose() }
})
test('API data layer rejects staff command and another family correction for a parishioner', async () => {
  const f = await fixture(); try { await f.service.snapshot(demoContext()); const before = await readFile(f.storagePath, 'utf8'); assert.equal((await f.command('test.staff', { firstName: 'Unauthorized' }, 'denied-1', 'parishioner')).status, 403); assert.equal((await f.command('test.own', { personId: 'p010', firstName: 'Unauthorized' }, 'denied-2', 'parishioner')).status, 403); assert.equal(await readFile(f.storagePath, 'utf8'), before) } finally { await f.dispose() }
})
test('API commits once, returns persisted data on replay, and rejects command-id collisions', async () => {
  const f = await fixture(); try { const first = await f.command('test.staff', { firstName: 'Ariadne' }); assert.equal(first.status, 200, JSON.stringify(first.data)); const id = first.data.result.record.id; const replay = await f.command('test.staff', { firstName: 'Ariadne' }); assert.equal(replay.status, 200); assert.equal(replay.data.result.record.id, id); assert.equal(replay.data.state.revision, first.data.state.revision); const collision = await f.command('test.staff', { firstName: 'Someone else' }); assert.equal(collision.status, 409); const restarted = createChmsService({ storagePath: f.storagePath, modules: [module] }); const restored = await restarted.snapshot(demoContext()); assert.equal(restored.collections.people.filter(row => row.id === id).length, 1); assert.equal(restored.audit.length, 1) } finally { await f.dispose() }
})
test('Serialized API commands preserve all concurrent writes with unique stable IDs', async () => {
  const f = await fixture(); try { const results = await Promise.all(Array.from({ length: 12 }, (_, index) => f.command('test.staff', { firstName: `Concurrent ${index}` }, `concurrent-${index}`))); assert.ok(results.every(result => result.status === 200), JSON.stringify(results.filter(result => result.status !== 200))); const state = await f.service.snapshot(demoContext()); assert.equal(state.collections.people.length, 14); assert.equal(new Set(state.collections.people.map(row => row.id)).size, 14); assert.equal(state.audit.length, 12); const disk = JSON.parse(await readFile(f.storagePath, 'utf8')); assert.equal(disk.collections.people.length, 14) } finally { await f.dispose() }
})
test('Cross-origin, foreign-tenant payload and prototype command cannot mutate the parish', async () => {
  const f = await fixture(); try { assert.equal((await f.command('test.staff', { firstName: 'X' }, 'origin', 'administrator', { Origin: 'https://unrelated.example' })).status, 403); assert.equal((await f.command('test.staff', { firstName: 'X', tenantId: '2' }, 'tenant')).status, 403); assert.equal((await f.command('__proto__', {}, 'prototype')).status, 404); const state = await f.service.snapshot(demoContext()); assert.equal(state.collections.people.length, 2) } finally { await f.dispose() }
})
test('Role selected by server ignores caller-supplied actor and returns only permitted family data', async () => {
  const f = await fixture(); try { const result = await f.command('test.own', { personId: 'p009', firstName: 'Own family', actorId: 'administrator', role: 'administrator' }, 'own', 'parishioner'); assert.equal(result.status, 200); assert.equal(result.data.context.actorId, 'demo-chms:parishioner'); assert.equal(result.data.state.collections.people.length, 1); assert.equal(result.data.state.audit[0].role, 'parishioner') } finally { await f.dispose() }
})
test('Malformed JSON, unsupported method and missing command envelope return precise errors', async () => {
  const f = await fixture(); try { assert.equal((await f.request('/api/chms/command', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' })).status, 400); assert.equal((await f.request('/api/chms/command', { method: 'POST', body: 'not-json' })).status, 415); assert.equal((await f.request('/api/chms/state', { method: 'DELETE' })).status, 405); assert.equal((await f.request('/api/chms/command', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 400) } finally { await f.dispose() }
})
test('Corrupt persistence fails closed without deleting, reseeding or replacing stored bytes', async () => {
  const f = await fixture(); try { const corrupt = '{incomplete-user-file'; await writeFile(f.storagePath, corrupt, 'utf8'); const isolated = createChmsService({ storagePath: f.storagePath, modules: [module] }); await assert.rejects(isolated.snapshot(demoContext())); assert.equal(await readFile(f.storagePath, 'utf8'), corrupt) } finally { await f.dispose() }
})

test('Replayed statements remove legacy event identifiers and honor current giving access', async () => {
  await mkdir('validation/.tmp',{recursive:true})
  const directory = await mkdtemp(path.resolve('validation/.tmp/receipts-'))
  const storagePath = path.join(directory,'state.json')
  try {
    const service = createChmsService({storagePath})
    const context = demoContext('parishioner')
    const personal = {personId:context.personId,year:'2026'}
    const home = {householdId:context.householdId,year:'2026'}
    await service.execute(context,'giving.statement',personal,'member-v1')
    await service.execute(context,'giving.householdStatement',home,'home-v1')
    const stored = JSON.parse(await readFile(storagePath,'utf8'))
    for (const id of ['member-v1','home-v1']) {
      assert.ok(stored.receipts[id].result.gifts.length)
      stored.receipts[id].result.gifts[0].eventId = 'old-private-service'
    }
    await writeFile(storagePath,JSON.stringify(stored))
    const restarted = createChmsService({storagePath})
    const replay = await restarted.execute(context,'giving.statement',personal,'member-v1')
    assert.doesNotMatch(JSON.stringify(replay.result),/old-private-service/)
    assert.equal(replay.state.revision,stored.revision)
    const combined = await restarted.execute(context,'giving.householdStatement',home,'home-v1')
    assert.doesNotMatch(JSON.stringify(combined.result),/old-private-service/)
    const id = stored.receipts['home-v1'].result.gifts[0].id
    Object.assign(stored.collections.contributions.find((row:{id:string}) => row.id === id),{householdId:'h010',personId:'p010'})
    await writeFile(storagePath,JSON.stringify(stored))
    await assert.rejects(createChmsService({storagePath}).execute(context,'giving.householdStatement',home,'home-v1'),
      (error:unknown) => error instanceof ChmsError && error.status === 403)
  } finally { await rm(directory,{recursive:true,force:true}) }
})

test('OM Records identifiers require a fresh read, active link and authorized role', async () => {
  const folder = await mkdtemp(path.resolve('validation/.tmp/reference-http-'))
  const {server} = createChmsTestServer({storagePath:path.join(folder,'parish.json')})
  await new Promise<void>(resolve => server.listen(0,'127.0.0.1',resolve))
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api/chms/'
  const headers = (role:string) => ({'x-om-demo-role':role,'x-om-tenant':'1'})
  const reveal = (role:string,id:string) => fetch(base+'reference',{headers:{...headers(role),'x-om-reference':id}})
  const command = async (action:string,payload:Record<string,unknown>,commandId:string) => {
    const res = await fetch(base+'command',{method:'POST',headers:{...headers('priest'),'content-type':'application/json'},
      body:JSON.stringify({action,payload,commandId})})
    const data = await res.json()
    assert.equal(res.status,200,data.error)
    assert.doesNotMatch(JSON.stringify(data),/FICTIONAL-OMR-|externalRecordId|externalId/)
    return data
  }
  try {
    for (const role of ['administrator','priest','secretary','parishioner']) {
      const projection = await (await fetch(base+'state',{headers:headers(role)})).json()
      assert.doesNotMatch(JSON.stringify(projection),/FICTIONAL-OMR-|externalRecordId|externalId/)
      const actions = await (await fetch(base+'actions',{headers:headers(role)})).json()
      const catalog = new Set(actions.actions.map((item:{action:string}) => item.action))
      assert.equal(catalog.has('orthodox.revokeReference'),role==='priest')
      assert.equal(catalog.has('orthodox.linkReference'),role==='priest')
      assert.equal(catalog.has('orthodox.reviewRequest'),role!=='parishioner')
      assert.equal(catalog.has('orthodox.connectMemorial'),role!=='parishioner')
    }
    const response = await reveal('parishioner','sr-demo-001')
    assert.equal(response.status,200)
    assert.equal(response.headers.get('cache-control'),'no-store')
    const body = await response.json()
    assert.deepEqual(Object.keys(body).sort(),['demo','externalId','id','personId','revision','role','tenantId','type'])
    assert.equal(body.externalId,'FICTIONAL-OMR-REF-009')
    const denied = await (await reveal('parishioner','not-a-link')).json()
    for (const role of ['administrator','secretary','council','operations','ministry_leader','maintenance','treasurer']) {
      const res = await reveal(role,'sr-demo-001')
      assert.equal(res.status,404)
      assert.deepEqual(await res.json(),denied)
    }
    const privateRow = await command('orthodox.linkReference',{personId:'p009',type:'burial',externalId:'FICTIONAL-OMR-HTTP',
      recordSystem:'OM Records',visibleToFamily:false,authorizationReason:'Fictional test.'},'reference-http-create')
    const id = privateRow.result.record.id
    assert.equal((await reveal('priest',id)).status,200)
    assert.equal((await reveal('parishioner',id)).status,404)
    await command('orthodox.revokeReference',{id:'sr-demo-001',reason:'Fictional test.'},'reference-http-revoke')
    for (const role of ['priest','parishioner']) {
      const res = await reveal(role,'sr-demo-001')
      assert.equal(res.status,404)
      assert.deepEqual(await res.json(),denied)
    }
    assert.equal((await fetch(base+'reference',{headers:{...headers('priest'),'x-om-tenant':'other','x-om-reference':id}})).status,403)
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()))
    await rm(folder,{recursive:true,force:true})
  }
})
