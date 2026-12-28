import assert from 'node:assert/strict'
import test from 'node:test'
import { browserProjection } from '../server/reference-access'
import { applyCommand, createState, demoContext, findRow, projectState, ROLE_IDS, type ChmsState } from '../src/chms/core'
import { reviewPosition, savedReviews } from '../src/chms/heritage/saved-reviews'
import { orthodoxModule } from '../src/chms/modules/orthodox'
import { peopleModule } from '../src/chms/modules/people'

const owners = [peopleModule,orthodoxModule], priest = demoContext('priest')
const id = 'wr-demo-007', selection = {id:'sr-demo-001',requestId:id,personId:'p009',outcome:'follow_up'}
const view = (source:ChmsState) => browserProjection(projectState(source,owners,priest))
const submit = (state:ChmsState,action:string,payload:Record<string,unknown>) =>
  applyCommand(state,owners,priest,'orthodox.'+action,payload,'saved-'+state.revision)
const reviewed = () => submit(createState(owners),'reviewReference',{...selection,expectedRevision:1}).state

test('only currently authorized, explicitly reviewed pairs are eligible for a priest to resume', () => {
  const state = reviewed(), current = view(state)
  assert.equal(savedReviews(state,priest).length,0,'raw review history does not replace the authorized summary')
  assert.equal(savedReviews(current,priest,'wr-demo-004').length,0)
  const [item] = savedReviews(current,priest,id)
  assert.equal(item.link.id,selection.id)
  assert.equal(item.subject.id,selection.personId)
  assert.equal(item.request.id,id)
  assert.doesNotMatch(JSON.stringify(item),/externalId|reviewOutcome|requestReviews|follow_up|FICTIONAL-OMR-/)
  for (const role of ROLE_IDS.filter(role => role !== 'priest'))
    assert.deepEqual(savedReviews(current,demoContext(role)),[])
  for (const problem of ['moved','withdrawn','closed','missing','wrong subject','cross-parish','absent roster','inactive','other request']) {
    const copy = structuredClone(current)
    const row = findRow(copy,'sacramentalReferences',selection.id)
    if (problem === 'moved') findRow(copy,'people',selection.personId).householdId = 'h001'
    if (problem === 'withdrawn') row.status = 'revoked'
    if (problem === 'closed') findRow(copy,'worshipRequests',id).status = 'completed'
    if (problem === 'missing') delete row.reviewedFor
    if (problem === 'wrong subject') row.personId = 'p010'
    if (problem === 'cross-parish') row.tenantId = 'other'
    if (problem === 'other request') row.requestId = 'wr-demo-004'
    if (problem === 'absent roster') delete findRow(copy,'households','h009').memberIds
    if (problem === 'inactive') findRow(copy,'people',selection.personId).status = 'inactive'
    assert.deepEqual(savedReviews(copy,priest),[],problem)
  }
})

test('one reference may have several requests and a household may have several reviewed subjects on one request', () => {
  const created = submit(reviewed(),'submitRequest',{personId:'p009',expectedHouseholdId:'h009',type:'certificate',requestedDate:'2026-11-18'})
  let state = submit(created.state,'reviewReference',{...selection,requestId:created.result.record!.id,expectedRevision:created.state.revision}).state
  for (const personId of ['p249','p009']) {
    const saved = submit(state,'linkReference',{personId,requestId:id,type:'baptism',externalId:'FICTIONAL-SAVED-'+personId,
      recordSystem:'OM Records',visibleToFamily:false,authorizationReason:'Fictional review.'})
    state = submit(saved.state,'reviewReference',{...selection,id:saved.result.record!.id,personId,expectedRevision:saved.state.revision}).state
  }
  const current = view(state)
  findRow(current,'sacramentalReferences',selection.id).reviewedFor.push(id)
  const all = savedReviews(current,priest), matches = savedReviews(current,priest,id)
  assert.equal(all.length,4)
  assert.equal(matches.length,3)
  assert.deepEqual(matches.map(row => row.subject.id),['p009','p249','p009'])
  assert.deepEqual(matches.map(row => reviewPosition(matches,row)),[' · 1 of 2','',' · 2 of 2'])
  assert.equal(all.filter(item => item.link.id === selection.id).length,2)
})
