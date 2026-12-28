import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import { createChmsService, createChmsTestServer } from '../server/chms-api'
import { applyCommand, ChmsError, createState, demoContext, ROLE_IDS, type ChmsState } from '../src/chms/core'
import { IMPORT_FIELDS, mapImportRows, type ImportReview } from '../src/chms/family/import'
import { peopleModule } from '../src/chms/modules/people'

const modules = [peopleModule]
const office = demoContext('secretary')
const staff = ['administrator', 'secretary', 'priest']
const fixture = () => createState(modules)
const row = { firstName:'Eleanor', lastName:'Rivers', email:'office-import@example.invalid' }
const batch = (rows: unknown[], reviewOnly = true) => ({ version:2, reviewOnly, rows })
const run = (state: ChmsState, payload: Record<string, unknown>, id = 'batch', actor = office) =>
  applyCommand(state, modules, actor, 'people.import', payload, id)
function fails(fn: () => unknown, status: number) {
  assert.throws(fn, error => error instanceof ChmsError && error.status === status)
}

test('sparse mapping strips all unselected data and tokenizes only an explicit grouping column', () => {
  const rows = ['Secret A', '', 'Secret A', 'Secret B'].map((Family, i) => ({
    First:' Person ' + i + ' ', Last:'Office', Family, email:'unmapped-secret', householdId:'h009', Notes:'private', smsConsent:'yes',
  }))
  const mapping = { firstName:'First', lastName:'Last', email:'' }
  assert.ok(!IMPORT_FIELDS.some(field => String(field) === 'householdId'))
  assert.deepEqual(mapImportRows(rows,mapping)[0], { firstName:'Person 0',lastName:'Office' })
  const mapped = mapImportRows(rows,mapping,'Family')
  assert.deepEqual(mapped.map(item => item.group), ['home-1',undefined,'home-1','home-2'])
  assert.doesNotMatch(JSON.stringify(mapped), /unmapped|private|Family|Secret|h009|smsConsent/)
})

test('reviews are read only, permission scoped and recomputed even for the same request ID', () => {
  const state = fixture()
  const initial = JSON.stringify(state)
  for (const role of ROLE_IDS) {
    const actor = demoContext(role)
    if (staff.includes(role)) assert.equal(run(state,batch([row]),'review',actor).result.validCount,1)
    else for (const preview of [true,false]) fails(() => run(state,batch([row],preview),'review',actor),403)
  }
  fails(() => run(state,batch([row]),'review',{...office,tenantId:'other'}),403)
  const preview = run(state,batch([row]))
  assert.equal(preview.state,state)
  assert.equal(JSON.stringify(state),initial)
  assert.doesNotMatch(JSON.stringify(preview.result), /Eleanor|Rivers|office-import|normalized/)
  const committed = run(state,batch([row],false),'save')
  const fresh = run(committed.state,batch([row]))
  assert.equal(fresh.result.duplicateCount,1)
  assert.deepEqual(fresh.result.review[0].candidateIds, committed.result.ids)
  fails(() => run(committed.state,batch([{...row,firstName:'New',email:''},row],false),'another'),409)
  assert.equal(committed.state.collections.people.length,301)
})

test('repeated labels and blanks never join homes, grouping can only create a new home', () => {
  const state = fixture()
  const existing = state.collections.households.find(item => item.id === 'h009')!
  const rows = ['Ann','Bela','Cal','Dom','Eve','Finn'].map((firstName,index) => ({
    firstName, lastName:'Newtree', householdName:existing.name, group:index < 2 ? 'h009' : '',
    address:index === 1 ? '123 Example Street' : '',
  }))
  const preview = run(state,batch(rows))
  assert.equal(preview.result.householdCount,5)
  assert.deepEqual(preview.result.review.map((item:ImportReview) => item.groupSize),[2,2,1,1,1,1])
  const saved = run(state,batch(rows,false)).state
  const imported = saved.collections.people.slice(-rows.length)
  assert.equal(new Set(imported.map(item => item.householdId)).size,5)
  assert.equal(saved.collections.households.length,125)
  assert.deepEqual(saved.collections.households.find(item => item.id === existing.id),existing)
  const home = saved.collections.households.find(item => item.id === imported[0].householdId)!
  assert.deepEqual(home.memberIds,imported.slice(0,2).map(person => person.id))
  assert.equal(home.address,'123 Example Street')
  assert.equal(home.anchorPersonId,imported[0].id)
  assert.equal(saved.collections.memberships.length,state.collections.memberships.length + rows.length)
  assert.equal(saved.collections.relationships.length,state.collections.relationships.length)
  assert.ok(imported.every(person => !person.directoryVisible && !person.directoryContactVisible && !person.emailConsent && !person.smsConsent))
  for (const key of ['address','householdName']) {
    const conflict = rows.slice(0,2).map((entry,index) => ({...entry,[key]:index ? 'Second value':'First value'}))
    assert.equal(run(state,batch(conflict)).result.errorCount,2)
    fails(() => run(state,batch(conflict,false)),409)
  }
})

test('suggestions use projected identities, normalize names and phone, and flag intra-file duplicates', () => {
  const state = fixture()
  state.collections.people.push({...state.collections.people[0],id:'secret-other',tenantId:'2',email:'not-local@example.invalid'})
  const source = state.collections.people[0]
  const rows = [
    { firstName:'Alexís',lastName:source.lastName },
    { firstName:'Another',lastName:'Caller',phone:'+1 (202) 555 0101' },
    { firstName:'Different',lastName:'Name',email:source.email.toUpperCase() },
    { firstName:'Unlisted',lastName:'Contact',email:'not-local@example.invalid' },
    row, {...row,email:''},
  ]
  const result = run(state,batch(rows)).result
  const review: ImportReview[] = result.review
  assert.deepEqual(review.map(item => item.status),['duplicate','ready','duplicate','ready','ready','duplicate'])
  assert.deepEqual(review[1].matches,[{id:'p001',by:['phone'],blocking:false}])
  assert.deepEqual(review[5].candidateIds,['import-row-5'])
  assert.doesNotMatch(JSON.stringify(result), /secret-other|Another|Unlisted|555|@example/)
})

test('rejects unsafe schema, date, status and contact values before writing any part of a batch', () => {
  const state = fixture()
  for (const payload of [{version:2,rows:[row]}, {...batch([row]),reviewOnly:'true'}, {...batch([row]),mapping:{}},
    {...batch([row]),version:3},batch([]),batch(Array(501).fill(row))]) fails(() => run(state,payload),400)
  const bad = [
    ...['householdId','id','tenantId','staffNotes','emailConsent','directoryContactVisible','smsConsent','photoDataUrl','directoryVisible'].map(key => ({[key]:'forbidden'})),
    {firstName:''},{lastName:[]},{group:{}},{email:'bad'},{phone:'------'},{birthDate:'2025-02-29'},
    {birthDate:'2040-10-11'},{status:'transferred'},{status:'deceased'},{status:'unknown'},
    {status:'deceased',birthDate:'2020-01-01',deceasedDate:'2018-02-01'},{deceasedDate:'2020-01-02'},
    {transferParish:'Another parish'}, {tags:'x'.repeat(61)},
  ].map(value => ({...row,...value}))
  const result = run(state,batch([row,...bad])).result
  assert.equal(result.validCount,1)
  assert.equal(result.errorCount,bad.length)
  assert.doesNotMatch(JSON.stringify(result), /forbidden|office-import/)
  fails(() => run(state,batch([row,...bad],false)),409)
  assert.equal(state.collections.people.length,300)
  assert.equal(state.audit.length,0)
})

test('legacy existing home imports require a deliberate mapping to an active local home', () => {
  const state = fixture()
  const source = {...row,Family:'h009',Notes:'lost-column'}
  const mapping = {firstName:'firstName',lastName:'lastName',householdId:'Family'}
  const payload = {rows:[source],mapping}
  const saved = run(state,payload).state
  assert.equal(saved.collections.people.at(-1)!.householdId,'h009')
  assert.equal(saved.collections.households.length,120)
  assert.doesNotMatch(JSON.stringify(saved.receipts),/Eleanor|Family|lost-column/)
  fails(() => run(state,{rows:[{...row,householdId:'h009'}]}),409)
  fails(() => run(state,payload,'staff-only',demoContext('council')),403)
  const home = state.collections.households.find(item => item.id === 'h009')!
  home.status = 'inactive'
  fails(() => run(state,payload),409)
  home.status = 'active'
  home.tenantId = '2'
  fails(() => run(state,payload),409)
})

test('one stable apply ID is idempotent across concurrent HTTP requests, retries and server restarts', async () => {
  const temp = await mkdtemp(join(tmpdir(),'journey-import-'))
  const storagePath = join(temp,'fixture.json')
  const { server, service } = createChmsTestServer({ storagePath,modules })
  try {
    await new Promise<void>(resolve => server.listen(0,'127.0.0.1',resolve))
    const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api/chms/command'
    const post = (reviewOnly:boolean) => fetch(url, { method:'POST', headers:{'content-type':'application/json','x-om-demo-role':'secretary'},
      body:JSON.stringify({action:'people.import',commandId:'office-batch',payload:batch([row],reviewOnly)}) })
    const before = await service.snapshot(office)
    const bytes = await readFile(storagePath)
    const review = await post(true)
    assert.equal(review.status,200)
    assert.equal((await review.json()).result.validCount,1)
    assert.deepEqual(await readFile(storagePath),bytes)
    assert.deepEqual(await readdir(temp),['fixture.json'])
    const responses = await Promise.all([post(false),post(false)])
    assert.deepEqual(responses.map(response => response.status),[200,200])
    const [first,retry] = await Promise.all(responses.map(response => response.json()))
    assert.deepEqual(retry.result,first.result)
    const stored = JSON.parse(await readFile(storagePath,'utf8')) as ChmsState
    assert.equal(stored.revision,before.revision+1)
    assert.equal(stored.audit.length,1)
    assert.deepEqual(Object.keys(stored.receipts),['office-batch'])
    assert.match(stored.receipts['office-batch'].fingerprint,/^sha256:[0-9a-f]{64}$/)
    assert.doesNotMatch(JSON.stringify([stored.receipts,stored.audit]),/Rivers|Eleanor|office-import|normalized/)
    const restarted = createChmsService({ storagePath, modules })
    const replay = await restarted.execute(office,'people.import',{ rows:[{email:row.email,lastName:row.lastName,firstName:row.firstName}],reviewOnly:false,version:2 },'office-batch')
    assert.deepEqual(replay.result,first.result)
    assert.equal(replay.state.revision,stored.revision)
    fails(() => run(stored,batch([{...row,firstName:'Changed'}],false),'office-batch'),409)
    fails(() => run(stored,batch([row],false),'office-batch',demoContext('priest')),409)
  } finally {
    server.closeAllConnections()
    server.close()
    await rm(temp,{recursive:true,force:true})
  }
})

test('old raw import receipts are compacted before the next write and its backup', async () => {
  const temp = await mkdtemp(join(tmpdir(),'journey-old-import-'))
  try {
    const storagePath = join(temp,'fixture.json')
    const legacy = {rows:[{...row,Notes:'unmapped-secret'}],mapping:{firstName:'firstName',lastName:'lastName'}}
    const state = run(fixture(),legacy,'old-save').state
    state.receipts['old-save'].fingerprint = JSON.stringify(legacy)
    const oldPreview = {...legacy,reviewOnly:true}
    state.receipts['old-preview'] = {actorId:office.actorId,action:'people.import',fingerprint:JSON.stringify(oldPreview),
      result:{message:'Reviewed',review:[{normalized:row}]}}
    await writeFile(storagePath,JSON.stringify(state))
    const service = createChmsService({storagePath,modules})
    const preview = await service.execute(office,'people.import',oldPreview,'old-preview')
    assert.equal(preview.result.duplicateCount,1)
    assert.doesNotMatch(JSON.stringify(preview.result),/normalized|unmapped-secret|office-import/)
    const replay = await service.execute(office,'people.import',legacy,'old-save')
    assert.equal(replay.state.revision,state.revision)
    await service.execute(office,'people.import',batch([{ firstName:'Lea',lastName:'Windsor' }],false),'next')
    for (const file of [storagePath,storagePath+'.backup']) {
      const stored = JSON.parse(await readFile(file,'utf8'))
      assert.doesNotMatch(JSON.stringify(stored.receipts),/normalized|unmapped-secret|office-import|Windsor|Eleanor/)
    }
  } finally { await rm(temp,{recursive:true,force:true}) }
})

test('a full 500-person batch retains membership and transfer records with separate new homes', () => {
  const state = fixture()
  const rows = Array.from({length:500},(_,index) => ({
    firstName:'Synthetic ' + index, lastName:'Example', tags:'Volunteer; Guest',
    ...(index === 0 ? { status:'Transferred',transferParish:'Example church' } :
      index === 1 ? { status:'Deceased',birthDate:'1910-02-01',deceasedDate:'2001-01-22' } : {}),
  }))
  const preview = run(state,batch(rows))
  assert.equal(preview.result.householdCount,500)
  const { state:saved, result } = run(state,batch(rows,false))
  assert.equal(new Set(result.ids).size,500)
  assert.equal(saved.collections.households.length,state.collections.households.length + 500)
  assert.equal(saved.collections.memberships.length,state.collections.memberships.length + 500)
  assert.equal(saved.collections.transfers.at(-1)?.personId,result.ids![0])
  assert.equal(saved.collections.transfers.at(-1)?.parish,'Example church')
  assert.equal(saved.collections.people.at(-499)?.status,'deceased')
  assert.deepEqual(saved.collections.people.at(-1)?.tags,['Volunteer','Guest'])
})
