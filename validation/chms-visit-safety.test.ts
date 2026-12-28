import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createChmsTestServer } from '../server/chms-api'
import { readVisit, type HeritageData } from '../server/heritage'
import { applyCommand, ChmsError, createState, demoContext, projectState, ROLE_IDS, type ChmsRole, type ChmsState } from '../src/chms/core'
import { peopleModule } from '../src/chms/modules/people'
import { orthodoxModule } from '../src/chms/modules/orthodox'

const modules = [peopleModule,orthodoxModule]
const fixture = () => createState(modules)
const priest = demoContext('priest')
const day = '2026-11-08'
const names = ['Nikolai','Maria']
const rejected = (status:number) => (error:unknown) => error instanceof ChmsError && error.status === status
const header = (state:ChmsState,options = {}) => JSON.stringify({revision:state.revision,people:['p043'],...options})
const read = (state:ChmsState,role:ChmsRole,options = {},source?:HeritageData) => {
  const context = demoContext(role)
  return readVisit(projectState(state,modules,context),context,header(state,options),source)
}
const burial = {
  personId:'p043',type:'burial',recordSystem:'OM Records',externalId:'FICTIONAL-OMR-FUNERAL-24',
  authorizationReason:'Private approval reason',visibleToFamily:false,
}
const memorial = {type:'memorial',personId:'p163',expectedHouseholdId:'h043',departedPersonId:'p043',requestedDate:day,names,notes:'Separate office note'}
function scheduled(state:ChmsState,date=day) {
  const submitted = applyCommand(state,modules,priest,'orthodox.submitRequest',
    {...memorial,requestedDate:date},'submit-'+date)
  const request = submitted.result.record!
  return applyCommand(submitted.state,modules,priest,'orthodox.reviewRequest',{
    id:request.id,expectedHistoryLength:request.history.length,decision:'approve',notes:'Sensitive review reason',scheduleDate:date,
  },'approve-'+date)
}

test('visit confirmation is limited to selected departed profiles and the priest’s current burial approval', () => {
  const first = applyCommand(fixture(),modules,priest,'orthodox.linkReference',burial,'burial')
  const state = scheduled(first.state).state
  for (const role of ROLE_IDS) {
    if (!['priest','secretary','administrator'].includes(role)) {
      assert.throws(() => read(state,role),rejected(403))
      continue
    }
    const check = read(state,role)
    assert.deepEqual(check.items.map(item => item.personId),['p043'])
    assert.deepEqual(check.items[0].services[0].names,names)
    assert.doesNotMatch(JSON.stringify(check),/FICTIONAL-|approval reason|office note|review reason|authorization|phone|email|p163|p086/)
    if (role === 'priest') assert.equal(check.items[0].register?.burial,'2026-10-05')
    else assert.doesNotMatch(JSON.stringify(check),/register|repose|burial|externalId/)
  }
  const revoked = applyCommand(state,modules,priest,'orthodox.revokeReference',
    {id:first.result.record!.id,reason:'Withdraw the fictional link.'},'revoke').state
  assert.throws(() => readVisit(projectState(revoked,modules,priest),priest,header(state)),rejected(409))
  assert.doesNotMatch(JSON.stringify(read(revoked,'priest')),/register|repose|burial/)
  assert.throws(() => readVisit(state,{...priest,tenantId:'foreign'},header(state)),rejected(403))
  for (const selection of [{people:[]},{people:['p043','p043']},{day:'2026-11-09'},{revision:'1'},{names}]) {
    assert.throws(() => read(state,'priest',selection),rejected(400))
  }
  for (const key of ['unknown','p009']) assert.throws(() => read(state,'priest',{people:[key]}),rejected(409))
})

test('Sunday permission binds the selected day, current household, placement and active service', () => {
  const first = scheduled(fixture())
  const request = first.result.record!
  const state = scheduled(first.state,'2026-11-15').state
  assert.equal(read(state,'secretary').items[0].services.length,2)
  assert.deepEqual(read(state,'secretary',{day}).items[0].services,[{id:request.id,date:day,names}])
  assert.throws(() => read(state,'secretary',{day:'2026-11-22'}),rejected(409))
  assert.throws(() => read(state,'secretary',{day,people:['p043','p086']}),rejected(409))
  const withdrawn = applyCommand(state,modules,priest,'orthodox.cancelRequest',{
    id:request.id,expectedHistoryLength:request.history.length,notes:'A changed date.',
  },'withdrawn').state
  assert.throws(() => read(withdrawn,'priest',{day}),rejected(409))
  assert.equal(read(withdrawn,'priest').items[0].services.length,1)
  const moved = structuredClone(state)
  moved.collections.households.find(home => home.id==='h043')!.memberIds=['p043']
  assert.throws(() => read(moved,'priest',{day}),rejected(409))
  const unauthorized = structuredClone(state)
  delete unauthorized.collections.worshipRequests.find(row => row.id === request.id)!.approvedBy
  assert.throws(() => read(unauthorized,'priest',{day}),rejected(409))
  const source:HeritageData = {tenantId:state.tenantId,links:[{journeyId:'p043',cemeteryId:301}],funerals:[],
    placements:[{personId:301,status:'interred',sectionCode:'Sample',rowNo:'3',plotNumber:'14',grave:'B',deathDate:'2026-10-02'}]}
  const checked = read(state,'priest',{day},source)
  assert.equal(checked.items[0].grave?.section,'Sample')
  assert.notDeepEqual(checked.items,read(state,'priest',{day}).items)
  assert.throws(() => read(state,'priest',{day},{...source,placements:[]}),rejected(409))
  assert.equal(read(state,'priest',{},{...source,placements:[]}).items[0].grave,null)
})

test('the read-only visit route rechecks after an intervening command and never caches the result', async () => {
  const dir = await mkdtemp(join(tmpdir(),'journey-visits-'))
  const storagePath = join(dir,'demo.json')
  const {server,service} = createChmsTestServer({modules,storagePath})
  try {
    await new Promise<void>(resolve => server.listen(0,'127.0.0.1',resolve))
    const address = server.address()
    assert.ok(address && typeof address === 'object')
    const url = 'http://127.0.0.1:'+address.port+'/api/chms/remembrance/visit'
    const latest = await service.snapshot(priest)
    const selection = header(latest)
    const headers = {'X-OM-Demo-Role':'priest','X-OM-Visit':selection}
    const raw = await readFile(storagePath,'utf8')
    assert.equal((await fetch(url)).status,403)
    assert.equal((await fetch(url,{headers:{...headers,'X-OM-Tenant':'foreign'}})).status,403)
    assert.equal((await fetch(url,{headers:{...headers,'X-OM-Visit':'bad'}})).status,400)
    assert.equal((await fetch(url,{headers,method:'POST'})).status,404)
    const ok = await fetch(url,{headers})
    assert.equal(ok.status,200)
    assert.equal(ok.headers.get('Cache-Control'),'no-store')
    assert.doesNotMatch(await ok.text(),/externalId|FICTIONAL-|authorizationReason|email|burial/)
    assert.equal(await readFile(storagePath,'utf8'),raw)
    const saving = service.execute(priest,'orthodox.submitRequest',memorial,'new-request')
    const pending = fetch(url,{headers})
    const [written,conflict] = await Promise.all([saving,pending])
    assert.equal(conflict.status,409)
    assert.doesNotMatch(await conflict.text(),/p043|Nicholas|St\. George|FICTIONAL-/)
    assert.equal((await fetch(url,{headers:{...headers,'X-OM-Visit':header(written.state)}})).status,200)
  } finally {
    server.close()
    await rm(dir,{recursive:true,force:true})
  }
})
