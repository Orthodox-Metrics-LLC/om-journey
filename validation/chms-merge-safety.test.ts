import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { createChmsTestServer } from '../server/chms-api'
import { applyCommand, ChmsError, createState, demoContext, findRow, makeRow, ROLE_IDS, type ChmsState, type CollectionName } from '../src/chms/core'
import { confirmedAdult, peopleModule } from '../src/chms/modules/people'
import { inspectMerge, type MergeReview } from '../src/chms/modules/merge-review'

const modules = [peopleModule]
const admin = demoContext(), priest = demoContext('priest')
const seed = () => createState(modules)
const reason = 'Parish office confirmed both fictional entries with the family'
const denied = (status: number) => (error: unknown) => error instanceof ChmsError && error.status === status
function command(state: ChmsState, action: string, payload: Record<string, unknown>, context = admin) {
  return applyCommand(state, modules, context, action, payload, 'case-' + state.revision)
}
function add(state = seed(), householdId = 'h009', fields = {}) {
  const { state: next, result } = command(state, 'people.addPerson', { householdId, firstName: 'Fictional', lastName: 'Entry', ...fields })
  return { state: next, sourceId: result.record!.id, targetId: 'p009' }
}
function blocked(state: ChmsState, sourceId: string, targetId: string, pattern: RegExp) {
  const payload = { sourceId, targetId, reason, expectedRevision: state.revision }
  const { review } = inspectMerge(state, admin, payload, confirmedAdult)
  assert.equal(review.allowed, false)
  assert.match(review.blockers.join(' '), pattern)
  assert.throws(() => command(state, 'people.merge', payload), (error: unknown) =>
    error instanceof ChmsError && error.message === review.blockers[0])
}

test('merge checks parish scope, approving role, account identities and current revision before changing any row', () => {
  const { state, sourceId, targetId } = add()
  const pair = { sourceId, targetId, reason, expectedRevision: state.revision }
  const snapshot = structuredClone(state)
  for (const role of ROLE_IDS) {
    const context = demoContext(role)
    if (!['administrator', 'priest'].includes(role)) {
      assert.throws(() => inspectMerge(state, context, pair, confirmedAdult), denied(403))
      assert.throws(() => command(state, 'people.merge', pair, context), denied(403))
    }
    blocked(state, context.personId, sourceId, /parish account/)
  }
  assert.throws(() => inspectMerge(state, { ...admin, tenantId: 'other' }, pair, confirmedAdult), denied(403))
  assert.throws(() => command(state, 'people.merge', pair, { ...admin, personId: sourceId }), /parish account/)
  assert.throws(() => command(state, 'people.merge', { ...pair, expectedRevision: state.revision - 1 }), denied(409))
  assert.throws(() => command(state, 'people.merge', { ...pair, reason: ' ' }), denied(400))
  assert.deepEqual(state, snapshot)
})

test('family review rejects a direct relative, a child and adult, incompatible household or collapsed ancestry', () => {
  const { state, sourceId, targetId } = add()
  blocked(state, 'p249', 'p009', /related to each other/)
  blocked(state, 'p131', 'p011', /related to each other/)
  blocked(state, 'p249', sourceId, /birth date and household/)
  blocked(state, 'p012', 'p011', /different active spouse/)
  blocked(state, 'p043', 'p086', /dates of repose/)
  const rel = (fromPersonId: string, toPersonId: string, kind: string) =>
    makeRow('rel-' + state.collections.relationships.length, { fromPersonId, toPersonId, kind, status: 'active' })
  state.collections.relationships.push(rel('p249', sourceId, 'guardian'))
  blocked(state, sourceId, targetId, /ages|ancestor/)
  state.collections.relationships.pop()
  state.collections.relationships.push(rel('p131', sourceId, 'guardian'))
  blocked(state, sourceId, 'p011', /ages|spouse/)
  state.collections.relationships.pop()
  findRow(state, 'households', 'h010').memberIds.push(sourceId)
  blocked(state, sourceId, targetId, /households/)
  findRow(state, 'households', 'h010').memberIds.pop()
  findRow(state, 'households', 'h009').memberIds = [targetId]
  blocked(state, sourceId, targetId, /households/)
})

test('source consent, approvals, original requests and private recipients cannot become someone else’s', () => {
  const { state, sourceId, targetId } = add()
  state.collections.forms.push(makeRow('family', { fields: [{ type:'reference', collection:'people', key:'guardian' }] }))
  const fixtures: [CollectionName, Record<string, unknown>][] = [
    ['sacramentalReferences', { personId: sourceId, status: 'linked' }],
    ['sacramentalReferences', { personId: sourceId, status: 'revoked' }],
    ['sacramentalReferences', { personId: targetId, type: 'burial', status: 'linked' }],
    ['sacramentalReferences', { personId: targetId, requestReviews: [{ applicantId: sourceId }] }],
    ['worshipRequests', { personId: sourceId, status: 'submitted' }],
    ['worshipRequests', { personId: targetId, departedPersonId: sourceId, status: 'completed' }],
    ['submissions', { personId: targetId, data: { sponsorPersonId: sourceId } }],
    ['submissions', { personId: targetId, relatedCollection: 'people', relatedRecordId: sourceId }],
    ['submissions', { personId: sourceId, requesterPersonId: targetId }],
    ['submissions', { personId: targetId, formId:'family', data:{guardian:sourceId} }],
    ['workflowRuns', { requesterPersonId: sourceId }],
    ['corrections', { personId: sourceId, status: 'pending' }],
    ['councilMembers', { personId: sourceId, status: 'active' }],
    ['ministries', { leaderPersonId: sourceId }],
    ['assignments', { personId: targetId, substitutePersonId: sourceId }],
    ['registrations', { personId: targetId, participantIds: [targetId, sourceId], status: 'confirmed' }],
    ['events', { visibility: 'private', invitedPersonIds: [sourceId] }],
    ['deliveries', { personId: sourceId, channel: 'direct' }],
  ]
  for (const [collection, fields] of fixtures) {
    state.collections[collection].push(makeRow('test', { ...fields, externalId: 'PRIVATE', notes: 'PRIVATE' }))
    const { review } = inspectMerge(state, admin, { sourceId, targetId }, confirmedAdult)
    assert.equal(review.allowed, false, collection)
    assert.doesNotMatch(JSON.stringify(review), /PRIVATE|externalId|register|sacrament|burial/i)
    assert.throws(() => command(state, 'people.merge', { sourceId, targetId, reason }), denied(409))
    state.collections[collection].pop()
  }
})

test('active seats, duplicate ministry duties and financial access cannot collapse across profiles', () => {
  const { state, sourceId, targetId } = add(seed(), 'h010')
  state.collections.contributions.push(makeRow('gift', { personId: sourceId, householdId: 'h010', donorType: 'person', status: 'posted' }))
  blocked(state, sourceId, targetId, /treasurer/)
  state.collections.contributions = []
  for (const personId of [sourceId, targetId]) {
    state.collections.registrations.push(makeRow('r' + personId, { personId, eventId: 'service', status: 'confirmed' }))
    state.collections.assignments.push(makeRow('a' + personId, { personId, date: '2026-11-04', status: 'pending' }))
    state.collections.volunteers.push(makeRow('v' + personId, { personId, ministryId: 'same' }))
  }
  blocked(state, sourceId, targetId, /ministry roster/)
  state.collections.volunteers = []
  blocked(state, sourceId, targetId, /ministry roster/)
  state.collections.assignments = []
  blocked(state, sourceId, targetId, /event bookings/)
})

test('allowed review previews exactly the new tags and relationships, retains target permissions and preserves free text', () => {
  const { state, sourceId, targetId } = add(seed(), 'h009', { tags: ['New', 'Parish family'], relatedPersonId: 'p005', relationshipKind: 'extended_family' })
  const pair = { sourceId, targetId, reason, expectedRevision: state.revision }
  const target = findRow(state, 'people', targetId)
  state.collections.submissions.push(makeRow('text', { data: { favoritePersonId: sourceId } }))
  const { review } = inspectMerge(state, priest, pair, confirmedAdult)
  assert.equal(review.allowed, true)
  assert.deepEqual(review.addedTags, ['New'])
  assert.equal(review.relationshipCount, 1)
  assert.match(review.warnings.join(' '), /birth date/)
  const merged = command(state, 'people.merge', pair, priest)
  const retained = merged.result.record!
  assert.deepEqual(retained.tags, [...target.tags, ...review.addedTags])
  for (const key of ['email', 'phone', 'smsConsent', 'directoryVisible', 'emailConsent']) assert.equal(retained[key], target[key])
  assert.equal(merged.state.collections.submissions[0].data.favoritePersonId, sourceId)
  assert.equal(merged.state.collections.relationships.at(-1)!.toPersonId, targetId)
})

test('retired person IDs stay reserved after chained merges, reload, import, household and individual additions', () => {
  const first = add(), second = add(first.state)
  const retired = [first.sourceId, second.sourceId]
  const one = command(second.state, 'people.merge', { sourceId: second.sourceId, targetId: first.sourceId, reason })
  const two = command(one.state, 'people.merge', { sourceId: first.sourceId, targetId: 'p009', reason })
  const reloaded = JSON.parse(JSON.stringify(two.state))
  const imported = command(reloaded, 'people.import', { version: 2, reviewOnly: false,
    rows: [{ firstName: 'First', lastName: 'Import' }, { firstName: 'Second', lastName: 'Import' }] })
  assert.equal(imported.result.ids!.length, 2)
  assert.equal(imported.result.ids!.some(id => retired.includes(id)), false)
  const family = command(imported.state, 'people.createFamily', { firstName: 'Third', lastName: 'Addition',
    householdName: 'Fresh household', members: [{ firstName: 'Fourth', lastName: 'Addition', kind: 'child' }] })
  const next = add(family.state)
  assert.equal(next.state.collections.people.length, 305)
  assert.deepEqual(next.state.collections.people.filter(row => retired.includes(row.id)), [])
  for (const id of retired) assert.throws(() => findRow(next.state, 'people', id), denied(404))
})

test('HTTP review is read-only, reserves server-only identities and rechecks the exact revision on commit', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'merge-safety-'))
  const storagePath = path.join(dir, 'parish.json')
  const { state, sourceId, targetId } = add()
  const pair = { sourceId, targetId }
  // An older standalone reference can have neither grant status nor type.
  state.collections.sacramentalReferences.push(makeRow('legacy', { personId: 'p219', externalRecordId: 'PRIVATE' }))
  state.collections.contributions.push(makeRow('gift', { personId: 'p220', householdId: 'h100', amountCents: 900 }))
  const original = JSON.stringify(state)
  await writeFile(storagePath, original)
  const { server } = createChmsTestServer({ storagePath, modules })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api/chms/'
  const send = async (route: string, body: object, role = 'administrator', tenant = '1') => {
    const res = await fetch(url + route, { method: 'POST', headers: {
      'Content-Type': 'application/json', 'X-OM-Tenant': tenant, 'X-OM-Demo-Role': role,
    }, body: JSON.stringify(body) })
    assert.equal(res.headers.get('cache-control'), 'no-store')
    return { status: res.status, data: await res.json() }
  }
  const merge = (selection: object, expectedRevision?: number, role?: string) => send('command',
    { action: 'people.merge', payload: { ...selection, reason, expectedRevision }, commandId: 'approval' }, role)
  try {
    for (const role of ROLE_IDS) {
      const authorized = ['administrator', 'priest'].includes(role)
      const { actions } = await (await fetch(url + 'actions', { headers: { 'X-OM-Demo-Role': role } })).json()
      assert.equal(actions.some((item: { action: string }) => item.action === 'people.merge'), authorized)
      assert.equal((await send('merge-review', pair, role)).status, authorized ? 200 : 403)
      if (!authorized) assert.equal((await merge(pair, state.revision, role)).status, 403)
    }
    assert.equal((await send('merge-review', pair, 'priest', '2')).status, 403)
    assert.equal((await send('merge-review', { ...pair, allowed: true })).status, 400)
    assert.equal((await send('merge-review', { ...pair, sourceId: 'absent' })).status, 404)
    // No active reference grants in this fixture. Crosswalks reserve both
    // burial and living register subjects. Legacy data is protected too.
    for (const ids of [{ sourceId: 'p129', targetId: 'p172' }, { sourceId: 'p215', targetId: 'p172' },
      { sourceId: 'p010', targetId: sourceId }, { sourceId: 'p219', targetId: sourceId }]) {
      const { status, data } = await send('merge-review', ids)
      assert.equal(status, 200)
      assert.equal(data.allowed, false)
      assert.equal(data.blockers.length, 1)
      assert.match(data.blockers[0], /priest to reconcile/)
      assert.doesNotMatch(JSON.stringify(data), /OMR|St\. George|St\. Nicholas|Iris009|marriage|burial|externalId/)
      assert.equal((await merge(ids, data.revision)).status, 409)
    }
    const giftReview = (await send('merge-review', { sourceId: 'p220', targetId: sourceId })).data
    assert.equal(giftReview.allowed, false)
    assert.match(giftReview.blockers.join(' '), /treasurer/)
    assert.equal((await merge(pair)).status, 409)
    const preview: MergeReview = (await send('merge-review', pair)).data
    assert.equal(preview.allowed, true)
    assert.deepEqual(Object.keys(preview).sort(), ['addedTags', 'allowed', 'blockers', 'relationshipCount', 'revision', 'sourceId', 'targetId', 'warnings'])
    assert.equal(await readFile(storagePath, 'utf8'), original)
    assert.equal((await send('command', { action:'people.savePerson', payload:{id:sourceId, firstName:'Changed'}, commandId:'edit' })).status, 200)
    assert.equal((await merge(pair, preview.revision)).status, 409)
    const fresh: MergeReview = (await send('merge-review', pair)).data
    assert.equal((await merge(pair, fresh.revision)).status, 200)
    assert.equal((await merge(pair, fresh.revision)).data.state.revision, fresh.revision + 1)
    const stored = JSON.parse(await readFile(storagePath, 'utf8'))
    assert.equal(stored.audit.filter((row: { action:string }) => row.action === 'people.merge').length, 1)
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()))
    await rm(dir, { recursive: true, force: true })
  }
})
