import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createChmsTestServer } from '../server/chms-api'
import { createMemorialReview } from '../server/memorial-review'
import { applyCommand, createState, demoContext, projectState } from '../src/chms/core'
import { orthodoxModule } from '../src/chms/modules/orthodox'
import { peopleModule } from '../src/chms/modules/people'

const modules = [peopleModule, orthodoxModule]
const secretary = demoContext('secretary'), priest = demoContext('priest'), family = demoContext('parishioner')
const selection = { id:'wr-demo-001', departedPersonId:'p129', expectedDate:'2026-11-08' }
const connect = 'orthodox.connectMemorial'

test('a connection must use the exact reviewed request history even when the service date is unchanged', () => {
  const initial = createState(modules)
  const row = initial.collections.worshipRequests.find(item => item.id === selection.id)!
  const expectedHistoryLength = row.history.length
  assert.throws(() => applyCommand(initial, modules, secretary, connect, selection, 'skipped'), /current history/)
  const asked = applyCommand(initial, modules, secretary, 'orthodox.reviewRequest', {
    id:row.id, decision:'request_information', question:'Is this the same person?', notes:'Private triage', expectedHistoryLength,
  }, 'asked')
  const replied = applyCommand(asked.state, modules, family, 'orthodox.replyRequest', {
    id:row.id, questionId:asked.result.record!.correspondence.at(-1).id, message:'No, this is someone else.',
  }, 'replied')
  assert.equal(replied.result.record!.status, row.status)
  assert.throws(() => applyCommand(replied.state, modules, secretary, connect, {...selection,expectedHistoryLength}, 'stale'), {status:409})
  assert.equal(replied.state.collections.worshipRequests.find(item => item.id === row.id)?.departedPersonId, undefined)
})

test('the memorial preview follows the reviewing actor, service lifetime, applicant, deceased person and placement only', () => {
  const view = projectState(createState(modules), modules, secretary)
  const placement = {personId:279, status:'interred', sectionCode:'Test', rowNo:'5', plotNumber:'9', grave:'A', deathDate:'2026-08-12'}
  const source = {tenantId:view.tenantId, links:[{journeyId:'p129', cemeteryId:279}], placements:[placement], funerals:[]}
  const review = createMemorialReview(source)
  const read = review.read(view, secretary, selection.id, selection.departedPersonId)
  assert.equal(read.entries.length, 1)
  assert.equal(read.entries[0].grave?.plot, '9')
  const payload = { ...selection, reviewKey:read.review.reviewKey }
  assert.doesNotThrow(() => review.check(view, secretary, payload))
  assert.throws(() => review.check(view, {...secretary, actorId:'another-secretary'}, payload), {status:409})
  assert.throws(() => review.check(view, priest, payload), {status:409})
  assert.throws(() => review.check(view, family, payload), {status:403})
  assert.throws(() => createMemorialReview(source).check(view, secretary, payload), {status:409})
  assert.throws(() => review.check(view, secretary, {...payload,departedPersonId:'p043'}), {status:409})
  for (const id of ['p009','p129']) {
    const changed = structuredClone(view)
    changed.collections.people.find(row => row.id === id)!.firstName = 'Corrected'
    assert.throws(() => review.check(changed, secretary, payload), {status:409})
  }
  view.revision++
  view.collections.people.find(row => row.id === 'p043')!.firstName = 'Unrelated'
  assert.doesNotThrow(() => review.check(view, secretary, payload))
  placement.plotNumber = '10'
  assert.throws(() => review.check(view, secretary, payload), {status:409})
  placement.status = 'withdrawn'
  assert.throws(() => review.check(view, secretary, payload), {status:409})
})

test('the API compares the current selection inside the queue, returns no register data and replays only the original write', async () => {
  const tmp = await mkdtemp(join(tmpdir(),'journey-memorial-review-'))
  const {server,service} = createChmsTestServer({storagePath:join(tmp,'state.json'),modules})
  try {
    await new Promise<void>(resolve => server.listen(0,'127.0.0.1',resolve))
    const address = server.address()
    assert.ok(address && typeof address === 'object')
    const read = (role:string) => fetch('http://127.0.0.1:' + address.port + '/api/chms/remembrance', {
      headers:{'X-OM-Demo-Role':role, 'X-OM-Request':selection.id, 'X-OM-Person':selection.departedPersonId},
    })
    assert.equal((await read('parishioner')).status,403)
    const restricted = await read('priest')
    assert.equal(restricted.status,200)
    assert.equal(restricted.headers.get('cache-control'),'no-store')
    assert.doesNotMatch(await restricted.text(),/FICTIONAL-OMR|register|repose|family|plan|Iris009|p043/)
    const first = await (await read('secretary')).json()
    const state = await service.snapshot(secretary)
    const record = state.collections.worshipRequests.find(item => item.id === selection.id)!
    const initial = { ...selection, expectedHistoryLength:record.history.length, reviewKey:first.review.reviewKey }
    await assert.rejects(service.execute(secretary,connect,selection,'no-review'),{status:409})
    await assert.rejects(service.execute(priest,connect,initial,'another-actor'),{status:409})
    const question = service.execute(secretary,'orthodox.reviewRequest',{
      id:selection.id, decision:'request_information', question:'Could you check the name?', notes:'Internal triage',
      expectedHistoryLength:initial.expectedHistoryLength,
    },'question')
    await assert.rejects(service.execute(secretary,connect,initial,'old-preview'),{status:409})
    const asked = await question
    const current = await (await read('secretary')).json()
    assert.notEqual(current.review.reviewKey, initial.reviewKey)
    const input = {...initial,expectedHistoryLength:asked.result.record!.history.length,reviewKey:current.review.reviewKey}
    await assert.rejects(service.execute(secretary,connect,{...input,reviewKey:initial.reviewKey},'old-key'),{status:409})
    const saved = await service.execute(secretary,connect,input,'linked')
    const again = await service.execute(secretary,connect,input,'linked')
    assert.equal(again.state.revision,saved.state.revision)
    assert.equal(again.result.record?.departedPersonId, selection.departedPersonId)
    const household = (await service.snapshot(family)).collections.worshipRequests.find(row => row.id === selection.id)
    assert.doesNotMatch(JSON.stringify(household),/p129|reviewKey|St. George|Internal triage/)
  } finally {
    server.close()
    await rm(tmp,{recursive:true,force:true})
  }
})

test('certificate requests cannot attach a burial to a living subject, while clergy can link an actual departed profile', () => {
  const state = createState(modules)
  const link = {type:'burial', personId:'p009', externalId:'FICTIONAL-REVIEW-ONLY', recordSystem:'OM Records',
    visibleToFamily:false, authorizationReason:'Fictional register check.'}
  assert.throws(() => applyCommand(state,modules,priest,'orthodox.linkReference',{...link,requestId:'wr-demo-007'},'bad'), /Remembrance/)
  const saved = applyCommand(state,modules,priest,'orthodox.linkReference',{
    ...link, personId:'p129',externalId:'FICTIONAL-OMR-FUNERAL-19',
  },'linked')
  assert.equal(saved.result.record?.type,'burial')
  assert.equal(saved.result.record?.visibleToFamily,false)
})
