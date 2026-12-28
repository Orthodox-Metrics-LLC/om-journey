import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm, mkdir } from 'node:fs/promises'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { get } from 'node:http'
import { gunzipSync } from 'node:zlib'
import { readReference } from '../server/reference-access'
import { readRemembrance } from '../server/heritage'
import { CHMS_MODULES } from '../src/chms/registry'
import { createChmsTestServer, createChmsService } from '../server/chms-api'
import { addRow, assertOwn, can, ChmsError, demoContext, findRow, makeRow, ROLE_IDS, type DomainModule } from '../src/chms/core'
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
  return { base, request, command, dispose, directory, storagePath, service }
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

test('large API responses negotiate gzip without changing projected JSON or compressing small replies', async () => {
  const f = await fixture()
  const url = f.base + '/api/chms/'
  const raw = (encoding?: string) => new Promise<Buffer>((resolve, reject) => {
    // Use the HTTP client directly so the raw wire size stays observable.
    const headers = encoding === undefined ? {} : { 'accept-encoding': encoding }
    get(url + 'state', { headers }, async response => {
      try {
        const parts: Buffer[] = []
        for await (const part of response) parts.push(part)
        assert.equal(response.statusCode, 200)
        assert.equal(response.headers['cache-control'], 'no-store')
        assert.match(response.headers.vary ?? '', /accept-encoding/i)
        const bytes = Buffer.concat(parts)
        assert.equal(response.headers['content-encoding'], bytes[0] === 0x1f ? 'gzip' : undefined)
        resolve(bytes)
      } catch (error) { reject(error) }
    }).on('error', reject)
  })
  try {
    const small = await fetch(url + 'health', { headers: { 'accept-encoding': 'gzip' } })
    assert.equal(small.headers.get('content-encoding'), null)
    await small.json()
    const data = { action: 'test.own', commandId: 'compressed', payload: { personId: 'p009', firstName: 'Δοκιμή '.repeat(3000) } }
    const response = await fetch(url + 'command', {
      method: 'POST', headers: { 'content-type': 'application/json', 'accept-encoding': 'gzip' }, body: JSON.stringify(data),
    })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-encoding'), 'gzip')
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const command = await response.json()
    assert.equal(command.result.record.firstName, data.payload.firstName)
    const plain = await raw()
    assert.deepEqual(JSON.parse(plain.toString()), { context: command.context, state: command.state })
    assert.doesNotMatch(plain.toString(), /Protected/)
    for (const header of ['gzip', 'br, GZip ; Q=0.6', 'deflate, *;q=0.7']) {
      const compressed = await raw(header)
      assert.ok(compressed.length < plain.length / 2)
      assert.deepEqual(gunzipSync(compressed), plain)
    }
    for (const header of ['', 'identity', 'xgzip', 'br', 'gzip;q=0', 'gzip ; q = 0.000, *', '*;q=0', 'identity;q=1, gzip;q=0.2']) {
      assert.deepEqual(await raw(header), plain)
    }
  } finally { await f.dispose() }
})

test('scoped reads match the full authorized projection for every role and skip unrelated modules', async () => {
  await mkdir('validation/.tmp', { recursive: true })
  const folder = await mkdtemp(path.resolve('validation/.tmp/scoped-http-'))
  const calls: string[] = []
  const modules = CHMS_MODULES.map<DomainModule>(owner => ({
    ...owner,
    project(state, context) { calls.push(owner.id); return owner.project(state, context) },
  }))
  const { server, service } = createChmsTestServer({ storagePath: path.join(folder, 'parish.json'), modules })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api/chms/'
  try {
    for (const role of ROLE_IDS) {
      const context = demoContext(role)
      const full = await service.snapshot(context)
      for (const id of ['sr-demo-001', 'sr-demo-002', 'sr-demo-003', 'missing', null]) {
        const source = id ? 'reference' : 'remembrance'
        let status = 200, expected: unknown
        try { expected = id ? readReference(full, context, id) : readRemembrance(full, context) }
        catch (error) {
          if (!(error instanceof ChmsError)) throw error
          status = error.status
          expected = { error: error.message }
        }
        calls.length = 0
        const res = await fetch(url + source, { headers: {
          'x-om-demo-role': role, 'accept-encoding': 'gzip', ...(id ? { 'x-om-reference': id } : {}),
        } })
        assert.equal(res.status, status, role + ' ' + source)
        assert.equal(res.headers.get('cache-control'), 'no-store')
        assert.equal(res.headers.get('content-encoding'), null)
        assert.deepEqual(await res.json(), expected)
        assert.deepEqual(calls, id ? ['orthodox'] : role === 'priest' ? ['people', 'orthodox'] : ['people'])
      }
    }
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()))
    await rm(folder, { recursive: true, force: true })
  }
})

test('Queue checks only reuse a verified projection for the same role, store and revision', async () => {
  const f = await fixture()
  try {
    const url = f.base + '/api/chms/state'
    const first = await fetch(url)
    const original = await first.json()
    const tag = first.headers.get('etag')
    assert.ok(tag)
    const headers = {'If-None-Match':tag}
    const same = await fetch(url,{headers})
    assert.equal(same.status,304)
    assert.equal(await same.text(),'')
    assert.equal(same.headers.get('etag'),tag)
    assert.match(same.headers.get('vary')!,/X-OM-Demo-Role/i)
    assert.match(same.headers.get('cache-control')!,/no-store/i)
    const office = await fetch(url,{headers:{...headers,'X-OM-Demo-Role':'secretary'}})
    assert.equal(office.status,200)
    assert.notEqual(office.headers.get('etag'),tag)
    assert.equal((await office.json()).context.role,'secretary')
    for (const [key,value,status] of [['X-OM-Demo-Role','invalid',401],['X-OM-Tenant','other',403]] as const) {
      const denied = await fetch(url,{headers:{...headers,[key]:value}})
      assert.equal(denied.status,status)
      assert.equal(denied.headers.has('etag'),false)
    }
    const other = await fixture()
    try {
      const distinct = await fetch(other.base + '/api/chms/state',{headers})
      assert.equal(distinct.status,200)
      assert.notEqual(distinct.headers.get('etag'),tag)
    } finally { await other.dispose() }
    const save = await f.command('test.own',{personId:'p009',firstName:'Irene'},'office-save','parishioner')
    assert.equal(save.status,200)
    const updated = await fetch(url,{headers})
    assert.equal(updated.status,200)
    assert.notEqual(updated.headers.get('etag'),tag)
    const fresh = await updated.json()
    assert.ok(fresh.state.revision > original.state.revision)
    assert.deepEqual(fresh.state.collections.people.map((row:{firstName:string}) => row.firstName),['Irene'])
  } finally { await f.dispose() }
})
