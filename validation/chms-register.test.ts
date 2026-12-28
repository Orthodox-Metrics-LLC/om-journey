import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createChmsTestServer } from '../server/chms-api'
import { browserProjection } from '../server/reference-access'
import { readRegisterPreview } from '../server/register-preview'
import { applyCommand, ChmsError, createState, demoContext, projectState, ROLE_IDS, type ChmsState } from '../src/chms/core'
import { exportRequests, orthodoxModule } from '../src/chms/modules/orthodox'
import { peopleModule } from '../src/chms/modules/people'

const modules = [peopleModule, orthodoxModule]
const priest = demoContext('priest')
const selection = { id:'sr-demo-001', requestId:'wr-demo-007', personId:'p009' }
const marriage = { id:'sr-demo-003', requestId:'wr-demo-004', personId:'p010' }
const view = (source:ChmsState) => projectState(source, modules, priest)
const preview = (source:ChmsState, selected = selection) => readRegisterPreview(view(source), priest, selected)
const review = (source:ChmsState, fields:object = {}, key = 'save-' + source.revision) =>
  applyCommand(source, modules, priest, 'orthodox.reviewReference',
    { ...selection, outcome:'follow_up', expectedRevision:source.revision, ...fields }, key)
const rejected = (status:number) => (error:unknown) => error instanceof ChmsError && error.status === status

test('register samples require an explicit unique link, preserve the entry type and omit the other spouse', () => {
  const source = createState(modules)
  assert.deepEqual(preview(source).card, { kind:'baptism', name:'Peter Iris009', birthDate:'1977-10-10', date:'1977-12-18' })
  assert.deepEqual(preview(source, marriage).card, { kind:'marriage', name:'Marina Vale010', date:'2004-06-06', party:'bride' })
  const sample = {
    tenantId:'1', referenceId:selection.id, personId:selection.personId, externalId:'FICTIONAL-OMR-REF-009',
    type:'baptism', entry_type:'reception', first_name:'Fictional', last_name:'Example',
    birth_date:'1980-12-31', reception_date:'2010-03-01',
  } as const
  const read = (rows:Parameters<typeof readRegisterPreview>[3]) => readRegisterPreview(view(source), priest, selection, rows).card
  assert.equal(read([sample])?.kind,'reception')
  assert.equal(read([{...sample, entry_type:'baptism_and_chrismation'}])?.kind,'baptism_and_chrismation')
  for (const rows of [[], [sample,sample], [{...sample,tenantId:'2'}], [{...sample,personId:'p249'}],
    [{...sample,referenceId:'other'}], [{...sample,externalId:'other'}], [{...sample,reception_date:'1970-01-01'}],
    [{...sample,reception_date:'2026-02-30'}], [{...sample,reception_date:'2027-02-01'}]]) {
    assert.equal(read(rows),null)
  }
  Object.assign(source.collections.sacramentalReferences[0], { type:'chrismation', recordType:'chrismation' })
  assert.equal(read([sample]),null)
  assert.equal(read([{...sample,type:'chrismation',chrismation_date:'2008-03-04'}])?.kind,'chrismation')
  const groom = { ...marriage, tenantId:'1', referenceId:marriage.id, externalId:'FICTIONAL-OMR-REF-010',
    type:'marriage', party:'groom', fname_groom:'Fictional', lname_groom:'Example', mdate:'2025-06-01',
    fname_bride:'WITHHELD', lname_bride:'WITHHELD', notes:'WITHHELD' } as const
  assert.deepEqual(readRegisterPreview(view(source), priest, marriage, [groom]).card,
    {kind:'marriage', name:'Fictional Example', party:'groom', date:'2025-06-01'})
})

test('private review only changes reference metadata and audit, without granting access or deciding the request', () => {
  const source = createState(modules)
  const saved = review(source)
  const link = saved.state.collections.sacramentalReferences[0]
  const {requestReviews, ...unchanged} = link
  assert.deepEqual(unchanged,source.collections.sacramentalReferences[0])
  assert.equal(requestReviews.length,1)
  assert.deepEqual(saved.state.collections.worshipRequests,source.collections.worshipRequests)
  assert.equal(preview(saved.state).previous?.outcome,'follow_up')
  assert.equal(preview(saved.state, marriage).previous,null)
  assert.doesNotMatch(JSON.stringify(saved.state),/1977-12-18|2004-06-06|Marina Vale010/)
  assert.doesNotMatch(exportRequests(saved.state.collections.worshipRequests),/follow_up|sr-demo-|reviewReference/)
  assert.equal(review(saved.state,{expectedRevision:source.revision},'save-1').state.revision, saved.state.revision)
  assert.throws(() => review(saved.state), rejected(409))
  assert.throws(() => review(saved.state,{outcome:'reviewed',expectedRevision:source.revision}), rejected(409))
  for (const fields of [{outcome:'approve'},{notes:'private text'},{card:{}},{visibleToFamily:true},{externalId:'OTHER'}]) {
    assert.throws(() => review(source,fields), rejected(400))
  }
  const changed = review(saved.state,{outcome:'reviewed'}).state
  assert.equal(preview(changed).previous?.outcome,'reviewed')
  assert.equal(changed.collections.sacramentalReferences[0].requestReviews.length,2)
  const browser = browserProjection(view(changed))
  assert.deepEqual(browser.collections.sacramentalReferences[0].reviewedFor,[selection.requestId])
  assert.doesNotMatch(JSON.stringify(browser),/requestReviews|follow_up|"outcome":"reviewed"|1977-12-18|externalId/)
  for (const role of ROLE_IDS.filter(role => role !== 'priest')) {
    const context = demoContext(role)
    const before = projectState(source,modules,context)
    const after = projectState(changed,modules,context)
    assert.deepEqual(after.collections,before.collections)
    assert.deepEqual(after.audit,before.audit)
    assert.throws(() => readRegisterPreview(after,context,selection), rejected(403))
    assert.throws(() => applyCommand(source,modules,context,'orthodox.reviewReference',selection,'role'), rejected(403))
  }
})

test('recheck applicant, child, household, request, scope and grant before each review or later read', () => {
  const source = createState(modules)
  const created = applyCommand(source, modules, priest, 'orthodox.linkReference', {
    requestId:selection.requestId, personId:'p249', type:'baptism', visibleToFamily:false,
    recordSystem:'OM Records', externalId:'FICTIONAL-NO-ENTRY', authorizationReason:'Priest authorized the fictional link.',
  },'child')
  const child = { ...selection, personId:'p249', id:created.result.record!.id }
  const saved = review(created.state, child).state
  assert.equal(preview(saved,child).card,null, 'a generated ID never synthesizes an entry')
  assert.equal(preview(saved,child).previous?.outcome,'follow_up')
  assert.equal(preview(saved).previous,null)
  for (const changes of [{personId:'p009'}, {requestId:'wr-demo-001'}, {requestId:'wr-demo-004'}, {id:'wrong'}]) {
    assert.throws(() => preview(saved, {...child,...changes}),rejected(404))
    assert.throws(() => review(saved, {...child,...changes}),rejected(404))
  }
  for (const problem of ['moved child','moved applicant','transferred','deceased','inactive home','missing child','missing applicant',
    'foreign home','missing grant','missing authorization','withdrawn','wrong scope','wrong type','conflicting link','other request',
    'completed','cancelled','rejected','memorial','duplicate']) {
    const changed = structuredClone(saved)
    const { people, households, worshipRequests, sacramentalReferences } = changed.collections
    const subject = people.find(row => row.id === child.personId)!
    const applicant = people.find(row => row.id === selection.personId)!
    const home = households.find(row => row.id === 'h009')!
    const request = worshipRequests.find(row => row.id === selection.requestId)!
    const ref = sacramentalReferences.at(-1)!
    if (problem === 'moved child') subject.householdId = 'h001'
    if (problem === 'moved applicant') applicant.householdId = 'h001'
    if (problem === 'transferred') subject.status = problem
    if (problem === 'deceased') applicant.status = problem
    if (problem === 'inactive home') home.status = 'inactive'
    if (problem === 'missing child') home.memberIds = [applicant.id]
    if (problem === 'missing applicant') home.memberIds = [subject.id]
    if (problem === 'foreign home') home.tenantId = '2'
    if (problem === 'missing grant') delete ref.authorizedHouseholdId
    if (problem === 'missing authorization') ref.authorizationReason = ''
    if (problem === 'withdrawn') ref.status = 'revoked'
    if (problem === 'wrong scope') ref.authorizedHouseholdId = 'h010'
    if (problem === 'wrong type') ref.recordType = 'marriage'
    if (problem === 'conflicting link') ref.externalId = 'ANOTHER'
    if (problem === 'other request') ref.requestId = 'wr-demo-099'
    if (['completed','cancelled','rejected'].includes(problem)) request.status = problem
    if (problem === 'memorial') request.type = 'memorial'
    if (problem === 'duplicate') sacramentalReferences.push({...ref,id:'duplicate'})
    assert.throws(() => preview(changed,child),rejected(404),problem)
    assert.throws(() => review(changed,child),rejected(404),problem)
    assert.doesNotMatch(JSON.stringify(view(changed).collections),/requestReviews|follow_up/,problem)
  }
})

test('HTTP preview is explicit, priest-only, uncached and unavailable immediately after revocation', async () => {
  const directory = await mkdtemp(join(tmpdir(),'register-http-'))
  const storagePath = join(directory,'state.json')
  const {server,service} = createChmsTestServer({modules,storagePath})
  await new Promise<void>(resolve => server.listen(0,'127.0.0.1',resolve))
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api/chms/'
  const read = (role:string, route = 'register-preview', extra = {}) => fetch(base + route, { headers: {
    'x-om-demo-role':role, 'x-om-reference':selection.id, 'x-om-request':selection.requestId, 'x-om-person':selection.personId, ...extra,
  } })
  try {
    for (const role of ROLE_IDS) {
      const catalog = await (await read(role,'actions')).json()
      assert.equal(catalog.actions.some((row:{action:string}) => row.action === 'orthodox.reviewReference'), role === 'priest')
      if (role === 'priest') continue
      const response = await read(role)
      assert.equal(response.status,403)
      assert.doesNotMatch(await response.text(),/sr-demo|p009|1977-12-18|wr-demo/)
    }
    assert.equal((await read('priest','register-preview',{'x-om-tenant':'2'})).status,403)
    assert.equal((await read('priest','register-preview',{'x-om-person':'p249'})).status,404)
    const response = await read('priest')
    assert.equal(response.headers.get('cache-control'),'no-store')
    const body = await response.json()
    assert.equal(body.card.date,'1977-12-18')
    assert.doesNotMatch(JSON.stringify(body),/externalId|FICTIONAL-OMR|authorizationReason|householdId|history/)
    const save = () => service.execute(priest,'orthodox.reviewReference',{...selection,expectedRevision:body.revision,outcome:'follow_up'},'private-review')
    const saved = await save()
    assert.doesNotMatch(JSON.stringify(saved),/requestReviews|follow_up|1977-12-18/)
    assert.equal((await (await read('priest')).json()).previous.outcome,'follow_up')
    assert.doesNotMatch(await (await read('priest','state')).text(),/requestReviews|follow_up|1977-12-18/)
    assert.doesNotMatch(await (await read('parishioner','reference')).text(),/reviewedFor|requestReviews|follow_up|1977-12-18/)
    await service.execute(priest,'orthodox.revokeReference',{id:selection.id,reason:'Clergy withdrew the fictional link.'},'withdraw')
    assert.equal((await read('priest')).status,404)
    assert.doesNotMatch(JSON.stringify(await save()),/requestReviews|reviewedFor|follow_up|1977-12-18/)
    assert.doesNotMatch(await readFile(storagePath,'utf8'),/1977-12-18|2004-06-06|Marina Vale010/)
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()))
    await rm(directory,{ recursive:true, force:true })
  }
})
