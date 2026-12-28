import test from 'node:test'
import assert from 'node:assert/strict'
import { applyCommand, ChmsError, createState, demoContext, findRow, projectState, ROLE_IDS, type ChmsState } from '../src/chms/core'
import { peopleModule } from '../src/chms/modules/people'
import { orthodoxModule } from '../src/chms/modules/orthodox'
import { canRequestCopy } from '../src/chms/heritage/certificate'
import { browserProjection, readCertificateStart, readReference } from '../server/reference-access'

const member = demoContext('parishioner'), priest = demoContext('priest')
const owners = [peopleModule, orthodoxModule]
const link = { personId:'p249', recordSystem:'OM Records', externalId:'FICTIONAL-COPY-TEST', type:'baptism',
  visibleToFamily:true, authorizationReason:'Reviewed the fictional family grant' }
const authorize = (state = createState(owners), fields = {}) =>
  applyCommand(state, owners, priest, 'orthodox.linkReference', { ...link, ...fields }, 'authorize')
const project = (state:ChmsState) => projectState(state, owners, member)
const unavailable = (error:unknown) => error instanceof ChmsError && error.status === 404 && !/FICTIONAL|p249|sr-demo/.test(error.message)

test('a current shared baptism can start a certificate request without returning a local reference or register key', () => {
  const { state, result } = authorize()
  const original = structuredClone(state)
  for (const [key, personId] of [['sr-demo-001', 'p009'], [result.record!.id, 'p249']]) {
    const view = project(state)
    const browser = browserProjection(view)
    assert.ok(canRequestCopy(browser, member, findRow(browser, 'sacramentalReferences', key)))
    assert.deepEqual(readCertificateStart(view, member, key), {
      demo:true, tenantId:member.tenantId, role:member.role, revision:state.revision, type:'certificate', personId,
    })
    assert.throws(() => readCertificateStart(browser, member, key), unavailable)
    assert.throws(() => readCertificateStart(state, member, key), unavailable)
    for (const role of ROLE_IDS.filter(role => role !== 'parishioner')) {
      const context = demoContext(role)
      assert.throws(() => readCertificateStart(projectState(state, owners, context), context, key), unavailable)
    }
  }
  assert.deepEqual(state, original)
})

test('unshared, withdrawn, request-only, incomplete and unrelated references cannot start a member handoff', () => {
  const { state, result } = authorize()
  const key = result.record!.id
  for (const id of ['sr-demo-002','sr-demo-003','missing']) {
    assert.throws(() => readCertificateStart(project(state), member, id), unavailable)
  }
  for (const patch of [
    { visibleToFamily:false }, { status:'revoked' }, { requestId:'wr-demo-007' }, { recordSystem:'Other' },
    { authorizedBy:'' }, { authorizedRole:'administrator' }, { authorizedHouseholdId:'h010' }, { authorizationReason:'' },
    { type:'marriage', recordType:'marriage' }, { recordType:'chrismation' }, { externalRecordId:'other' },
  ]) {
    const changed = structuredClone(state)
    Object.assign(findRow(changed, 'sacramentalReferences', key), patch)
    assert.throws(() => readCertificateStart(project(changed), member, key), unavailable)
  }
  const revoked = applyCommand(state, owners, priest, 'orthodox.revokeReference', { id:key, reason:'Fictional grant withdrawn' }, 'revoke')
  assert.throws(() => readCertificateStart(project(revoked.state), member, key), unavailable)
  assert.equal(project(revoked.state).collections.sacramentalReferences.length, 1)
})

test('a roster change withdraws reference metadata, notifications, ID access and handoff together', () => {
  const { state, result } = authorize()
  const key = result.record!.id
  for (const id of [member.personId, 'p249']) for (const change of ['inactive','transferred','deceased','moved','removed','household']) {
    const changed = structuredClone(state)
    const person = findRow(changed, 'people', id)
    const household = findRow(changed, 'households', member.householdId)
    if (change === 'moved') person.householdId = 'h010'
    else if (change === 'removed') household.memberIds = household.memberIds.filter((item:string) => item !== id)
    else if (change === 'household') household.status = 'inactive'
    else person.status = change
    const view = project(changed)
    assert.equal(view.collections.sacramentalReferences.some(row => row.id === key), false)
    assert.throws(() => readReference(view, member, key), unavailable)
    assert.throws(() => readCertificateStart(view, member, key), unavailable)
    assert.throws(() => applyCommand(changed, owners, member, 'orthodox.readNotification', {
      collection:'sacramentalReferences', id:key, notificationId:result.record!.notifications[0].id,
    }, 'notice'), (error:unknown) => error instanceof ChmsError && error.status === 403)
    assert.equal(readReference(projectState(changed, owners, priest), priest, key).type, 'baptism')
  }
})

test('the priest can retain a private burial reference without granting household access', () => {
  const state = createState(owners)
  for (const fields of [{ personId:'p129' }, { type:'burial' }]) {
    assert.throws(() => authorize(state, fields), (error:unknown) => error instanceof ChmsError && error.status === 409)
  }
  const saved = authorize(state, { personId:'p129', type:'burial', visibleToFamily:false })
  const key = saved.result.record!.id
  assert.equal(readReference(projectState(saved.state, owners, priest), priest, key).type, 'burial')
  assert.throws(() => readReference(project(saved.state), member, key), unavailable)
  assert.throws(() => readCertificateStart(project(saved.state), member, key), unavailable)
})
