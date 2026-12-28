import { giftReview } from '../src/chms/stewardship/deposit'
import assert from 'node:assert/strict'
import test from 'node:test'
import { applyCommand, can, ChmsError, COLLECTION_NAMES, createState, DEMO_DATE, demoContext, projectState, ROLE_IDS } from '../src/chms/core.ts'
import type { ChmsContext, ChmsRow, ChmsState, CollectionName, DomainModule } from '../src/chms/core.ts'
import { exportPeople, parsePeopleCsv, peopleModule } from '../src/chms/modules/people.ts'
import { ACTIVITY_MONTHS, annualStatement, contributionLedgerProjection, monthlyCouncilReport, stewardshipModule } from '../src/chms/modules/stewardship.ts'
import { ministriesModule, ministryEventDate } from '../src/chms/modules/ministries.ts'
import { eventsModule, eventsOperationsCatalog, eventTotals, publicWebsiteExport } from '../src/chms/modules/events.ts'
import { communicationsModule } from '../src/chms/modules/communications.ts'
import { orthodoxModule } from '../src/chms/modules/orthodox.ts'
import { personalStatement, portalModule, portalSummary } from '../src/chms/modules/portal.ts'
import { WORKFLOW_TYPES, workflowsModule } from '../src/chms/modules/workflows.ts'

// Service-level verification only. No fs, HTTP server, repository, IndexedDB,
// .data file, or production identity provider is opened by this suite.
const modules: DomainModule[] = [peopleModule, stewardshipModule, ministriesModule, eventsModule, communicationsModule, orthodoxModule, portalModule, workflowsModule]
const original = createState(modules)
const originalJson = JSON.stringify(original)
const fixture = () => structuredClone(original)
const admin = demoContext('administrator')
const member = demoContext('parishioner')
let sequence = 0
function execute(state: ChmsState, action: string, payload: Record<string, any>, context: ChmsContext = admin, id = `connected-${++sequence}`) {
  return applyCommand(state, modules, context, action, payload, id)
}
function harness() {
  let state = fixture()
  return {
    get state() { return state },
    run(action: string, payload: Record<string, any>, context: ChmsContext = admin, id?: string) {
      const next = execute(state, action, payload, context, id)
      state = next.state
      return next.result
    },
  }
}
function row(state: ChmsState, collection: CollectionName, id: string): ChmsRow {
  const value = state.collections[collection].find(r => r.id === id)
  assert.ok(value, `${collection}/${id} must exist`)
  return value
}
function recordId(result: { record?: ChmsRow }): string { assert.ok(result.record); return result.record.id }
function rejects(fn: () => unknown, status: number) {
  assert.throws(fn, (error: unknown) => error instanceof ChmsError && error.status === status)
}
function exactSum(values: number[]): number {
  const total = values.reduce((sum, amount) => { assert.ok(Number.isSafeInteger(amount)); return sum + BigInt(amount) }, 0n)
  assert.ok(total <= BigInt(Number.MAX_SAFE_INTEGER) && total >= BigInt(Number.MIN_SAFE_INTEGER))
  return Number(total)
}
function personContext(id: string): ChmsContext {
  return { ...member, actorId: `connected-person:${id}`, personId: id, householdId: row(original, 'people', id).householdId }
}
function referencedIds(state: ChmsState): string[] {
  const failures: string[] = []
  const scalar: Record<string, CollectionName> = {
    householdId: 'households', sourceHouseholdId: 'households', ministryId: 'ministries', eventId: 'events', sourceEventId: 'events',
    volunteerId: 'volunteers', fundId: 'funds', campaignId: 'campaigns', batchId: 'givingBatches', sourceBatchId: 'givingBatches',
    recurringGiftId: 'recurringGifts', sourceRecurringGiftId: 'recurringGifts', sourceContributionId: 'contributions', originalSourceContributionId: 'contributions',
    correctionOfId: 'contributions', replacementContributionId: 'contributions', postedEntryId: 'financialEntries', reversesEntryId: 'financialEntries',
    reversalEntryId: 'financialEntries', sourceRequestId: 'financialRequests', originalSourceRequestId: 'financialRequests', registrationId: 'registrations',
    messageId: 'messages', deliveryId: 'deliveries', formId: 'forms', submissionId: 'submissions', workflowRunId: 'workflowRuns',
    replacementAssignmentId: 'assignments', replacesAssignmentId: 'assignments',
  }
  const arrays: Record<string, CollectionName> = { memberIds: 'people', participantIds: 'people', invitedPersonIds: 'people', personIds: 'people', invitedHouseholdIds: 'households', ministryIds: 'ministries' }
  const sets = Object.fromEntries(COLLECTION_NAMES.map(name => [name, new Set(state.collections[name].map(r => r.id))])) as Record<CollectionName, Set<string>>
  for (const name of COLLECTION_NAMES) for (const item of state.collections[name]) {
    for (const [key, value] of Object.entries(item)) {
      const target = /personId$/i.test(key) ? 'people' : scalar[key]
      if (target && value && !sets[target].has(value)) failures.push(`${name}/${item.id}.${key}=${value} missing in ${target}`)
      if (arrays[key] && Array.isArray(value)) for (const id of value) if (!sets[arrays[key]].has(id)) failures.push(`${name}/${item.id}.${key} contains missing ${id}`)
    }
    if (name === 'messages' && item.audienceKind === 'person' && !sets.people.has(item.audienceId)) failures.push(`messages/${item.id}.audienceId missing person ${item.audienceId}`)
  }
  return failures
}

test('assembled seeds have exact required counts and exclusive collection/action ownership', () => {
  const state = fixture()
  for (const [name, count] of [['people', 300], ['households', 120], ['ministries', 12], ['volunteers', 60], ['events', 25]] as [CollectionName, number][]) assert.equal(state.collections[name].length, count, name)
  const ownership = modules.flatMap(m => m.collections)
  assert.equal(new Set(ownership).size, ownership.length)
  assert.deepEqual([...ownership].sort(), [...COLLECTION_NAMES].sort())
  const actions = modules.flatMap(m => Object.keys(m.commands))
  assert.equal(new Set(actions).size, actions.length)
  assert.deepEqual(portalModule.collections, []); assert.deepEqual(portalModule.commands, {})
  for (const name of COLLECTION_NAMES) {
    assert.equal(new Set(state.collections[name].map(r => r.id)).size, state.collections[name].length)
    assert.ok(state.collections[name].every(r => r.tenantId === state.tenantId))
  }
})

test('entire seeded graph has valid cross-domain IDs and authoritative family joins', () => {
  const state = fixture()
  assert.deepEqual(referencedIds(state), [])
  for (const household of state.collections.households) {
    assert.ok(household.memberIds.includes(household.anchorPersonId))
    assert.deepEqual([...household.memberIds].sort(), state.collections.people.filter(p => p.householdId === household.id).map(p => p.id).sort())
  }
  for (const role of ROLE_IDS) { const context = demoContext(role); assert.equal(row(state, 'people', context.personId).householdId, context.householdId) }
  assert.deepEqual(row(state, 'households', 'h009').memberIds, ['p009', 'p129', 'p249'])
  assert.ok(state.collections.people.every(p => !('accountId' in p)))
})

test('contribution activity spans exactly twelve months with exact linked seed postings', () => {
  const state = fixture()
  assert.deepEqual([...new Set(state.collections.contributions.map(r => r.date.slice(0, 7)))].sort(), ACTIVITY_MONTHS)
  assert.deepEqual(ACTIVITY_MONTHS, ['2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'])
  assert.equal(state.collections.contributions.length, 3627)
  assert.equal(state.collections.financialEntries.length, 3639)
  assert.equal(state.collections.givingBatches.length, 24)
  assert.equal(state.collections.budgets.length, 72)
  const sources = state.collections.financialEntries.filter(e => e.kind === 'contribution').map(e => e.sourceContributionId)
  assert.equal(new Set(sources).size, state.collections.contributions.length)
  for (const gift of state.collections.contributions) {
    assert.ok(Number.isSafeInteger(gift.amountCents) && gift.amountCents > 0)
    const entry = row(state, 'financialEntries', gift.postedEntryId)
    assert.equal(entry.sourceContributionId, gift.id); assert.equal(entry.amountCents, gift.amountCents)
    assert.equal(entry.sourcePersonId, gift.personId); assert.equal(entry.sourceHouseholdId, gift.householdId)
    if (gift.personId) { const person = row(state, 'people', gift.personId); assert.equal(person.householdId, gift.householdId); if (person.status === 'deceased') assert.ok(gift.date <= person.deceasedDate) }
    if (gift.recurringGiftId) { const plan = row(state, 'recurringGifts', gift.recurringGiftId); assert.equal(plan.personId, gift.personId); assert.equal(plan.amountCents, gift.amountCents); assert.equal(entry.sourceRecurringGiftId, plan.id) }
  }
  for (const batch of state.collections.givingBatches) assert.equal(batch.expectedAmountCents, exactSum(state.collections.contributions.filter(g => g.batchId === batch.id).map(g => g.amountCents)))
})

test('all seeded assignments join actual rosters and all 25 events with aligned parish dates', () => {
  const state = fixture()
  assert.equal(new Set(state.collections.assignments.map(a => a.eventId)).size, 25)
  for (const group of state.collections.ministries) assert.equal(state.collections.volunteers.filter(v => v.ministryId === group.id).length, 5)
  for (const assignment of state.collections.assignments) {
    const volunteer = row(state, 'volunteers', assignment.volunteerId), event = row(state, 'events', assignment.eventId)
    assert.equal(volunteer.personId, assignment.personId); assert.equal(volunteer.ministryId, assignment.ministryId); assert.equal(volunteer.status, 'active')
    assert.ok(['active', 'visitor', 'catechumen'].includes(row(state, 'people', assignment.personId).status))
    assert.equal(assignment.date, ministryEventDate(event, state.settings.timezone), assignment.id)
  }
  assert.ok(state.collections.assignments.some(a => a.eventId === 'e002' && a.ministryId === 'm009'))
})

test('seeded operations reservations use original stable IDs without overlapping resource bookings', () => {
  const state = fixture()
  assert.equal(row(state, 'events', 'e001').facilityId, '101')
  assert.deepEqual(row(state, 'events', 'e001').assetIds, ['201', '203', '211'])
  assert.equal(row(state, 'events', 'e002').vendorId, '306')
  assert.ok(Object.isFrozen(eventsOperationsCatalog))
  const reservations = state.collections.reservations
  for (const r of reservations) {
    const event = row(state, 'events', r.eventId)
    assert.equal(r.start, event.start); assert.equal(r.end, event.end)
    if (r.facilityId) assert.ok(eventsOperationsCatalog.facilities.some(f => f.id === r.facilityId))
    if (r.assetId) assert.ok(eventsOperationsCatalog.assets.some(a => a.id === r.assetId))
    for (const other of reservations.filter(o => o.id > r.id && o.eventId !== r.eventId)) {
      const shared = r.facilityId && r.facilityId === other.facilityId || r.assetId && r.assetId === other.assetId
      assert.ok(!shared || Date.parse(r.start) >= Date.parse(other.end) || Date.parse(other.start) >= Date.parse(r.end), `${r.id}/${other.id}`)
    }
  }
})

test('tenant mismatch is rejected before every command and every combined projection', () => {
  const state = fixture(), foreign = { ...admin, tenantId: 'foreign' }
  for (const module of modules) for (const action of Object.keys(module.commands)) rejects(() => execute(state, action, {}, foreign), 403)
  for (const role of ROLE_IDS) rejects(() => projectState(state, modules, { ...demoContext(role), tenantId: 'foreign' }), 403)
  assert.equal(JSON.stringify(state), originalJson)
})

test('API-shared applyCommand boundary denies every capability not granted to each demo role', () => {
  const state = fixture()
  let denied = 0
  for (const role of ROLE_IDS) for (const module of modules) for (const [action, definition] of Object.entries(module.commands)) {
    const context = demoContext(role)
    if (!can(context, definition.capability)) { rejects(() => execute(state, action, {}, context), 403); denied++ }
  }
  assert.ok(denied > 100)
  for (const capability of ['people.manage', 'giving.manage', 'finance.read', 'finance.manage', 'ministries.manage', 'events.manage', 'communications.manage', 'worship.clergy', 'forms.manage', 'operations.manage']) assert.equal(can(member, capability), false)
  for (const action of ['__proto__', 'constructor', 'unimplemented.action']) rejects(() => execute(state, action, {}), 404)
  assert.equal(JSON.stringify(state), originalJson)
})

test('combined projections work for all nine roles, redact receipts, and remain detached', () => {
  const state = fixture()
  for (const role of ROLE_IDS) {
    const view = projectState(state, modules, demoContext(role))
    assert.deepEqual(view.receipts, {})
    for (const collection of Object.values(view.collections)) assert.ok(collection.every(r => r.tenantId === state.tenantId))
    if (view.collections.people[0]) view.collections.people[0].firstName = 'Must not mutate source'
  }
  const view = projectState(state, modules, member)
  assert.deepEqual(view.collections.households.map(r => r.id), ['h009'])
  assert.ok(view.collections.people.every(p => !('staffNotes' in p)))
  assert.ok(view.collections.contributions.every(g => g.personId === 'p009' || g.householdId === 'h009'))
  assert.deepEqual(view.collections.financialEntries, []); assert.deepEqual(view.collections.budgets, [])
  assert.ok(view.collections.assignments.every(a => a.personId === 'p009'))
  assert.ok(view.collections.notifications.every(n => n.personId === 'p009'))
  assert.ok(view.collections.sacramentalReferences.every(r => r.personId === 'p009' && r.visibleToFamily && !('authorizationReason' in r)))
  assert.equal(JSON.stringify(state), originalJson)
})

test('authoritative family scope rejects forged context across owner services', () => {
  const state = fixture(), forged = { ...member, householdId: 'h010' }
  const actions: [string, Record<string, any>][] = [
    ['people.preferences', { personId: 'p010', directoryVisible: true, emailConsent: true, smsConsent: false }],
    ['people.requestCorrection', { personId: 'p010', changes: { firstName: 'Forbidden' }, reason: 'Scope check' }],
    ['giving.simulatePayment', { personId: 'p010', householdId: 'h010', amount: '1.00', date: DEMO_DATE, fundId: 'f001', paymentKey: 'forged' }],
    ['events.register', { eventId: 'e001', personId: 'p010' }],
    ['orthodox.submitRequest', { personId: 'p010', type: 'memorial', names: 'Fictional name', requestedDate: '2026-11-08' }],
    ['workflows.submit', { personId: 'p010', formId: 'form-visitor', data: {} }],
    ['communications.markRead', { id: 'not001' }],
  ]
  for (const [action, payload] of actions) rejects(() => execute(state, action, payload, forged), 403)
  rejects(() => execute(state, 'ministries.respond', { id: state.collections.assignments.find(a => a.personId !== 'p009')!.id, response: 'accept' }, member), 403)
  assert.equal(JSON.stringify(state), originalJson)
})

test('workflow 01: register family with spouse and child, stable IDs and no authentication account', () => {
  const h = harness(), payload = { householdName: 'Connected fictional family', firstName: 'Parent', lastName: 'Connected', birthDate: '1980-01-01', members: [{ kind: 'spouse', firstName: 'Spouse', lastName: 'Connected', birthDate: '1982-02-02' }, { kind: 'child', firstName: 'Child', lastName: 'Connected', birthDate: '2016-03-03' }] }
  const result = h.run('people.createFamily', payload, demoContext('secretary'), 'workflow-family')
  const id = recordId(result), family = row(h.state, 'households', row(h.state, 'people', id).householdId)
  assert.equal(h.state.collections.people.length, 303); assert.equal(h.state.collections.households.length, 121)
  assert.equal(family.memberIds.length, 3)
  assert.equal(h.state.collections.relationships.filter(r => r.fromPersonId === id).length, 2)
  assert.ok(family.memberIds.every((personId: string) => !('accountId' in row(h.state, 'people', personId))))
  const revision = h.state.revision
  assert.equal(recordId(h.run('people.createFamily', payload, demoContext('secretary'), 'workflow-family')), id)
  assert.equal(h.state.revision, revision); assert.equal(h.state.audit.at(-1)!.action, 'people.createFamily')
  assert.deepEqual(referencedIds(h.state), [])
})

test('workflow 02: map CSV, review duplicates, commit clean import and approve identity reconciliation', () => {
  const h = harness(), input = parsePeopleCsv('Given,Surname,Mail,Family\r\nUnique,Imported,connected-import@example.invalid,h009\r\n')
  const payload = { rows: input, mapping: { firstName: 'Given', lastName: 'Surname', email: 'Mail', householdId: 'Family' } }
  const review = h.run('people.import', { ...payload, reviewOnly: true }, demoContext('secretary'))
  assert.equal(review.validCount, 1); assert.equal(h.state.collections.people.length, 300)
  const committed = h.run('people.import', payload, demoContext('secretary')), importedId = committed.ids![0]
  const duplicate = h.run('people.import', { ...payload, reviewOnly: true }, demoContext('secretary'))
  assert.equal(duplicate.duplicateCount, 1)
  rejects(() => h.run('people.import', payload, demoContext('secretary')), 409)
  const gift = h.run('giving.record', { personId: importedId, householdId: 'h009', fundId: 'f001', amount: '12.34', method: 'simulated_online', date: DEMO_DATE }, demoContext('treasurer'))
  const entryId = recordId(h.run('giving.post', { id: recordId(gift) }, demoContext('treasurer')))
  const amount = row(h.state, 'financialEntries', entryId).amountCents
  rejects(() => h.run('people.merge', { sourceId: importedId, targetId: 'p009', reason: 'Reviewed duplicate identity' }, demoContext('secretary')), 403)
  h.run('people.merge', { sourceId: importedId, targetId: 'p009', reason: 'Reviewed duplicate identity' })
  assert.ok(!h.state.collections.people.some(p => p.id === importedId))
  assert.equal(row(h.state, 'contributions', recordId(gift)).personId, 'p009')
  assert.equal(row(h.state, 'financialEntries', entryId).sourcePersonId, 'p009')
  assert.equal(row(h.state, 'financialEntries', entryId).amountCents, amount)
  assert.match(exportPeople(projectState(h.state, modules, member).collections.people), /p009/)
  assert.deepEqual(referencedIds(h.state), [])
})

test('workflow 03: create ministry, admit volunteer and assign actual event duty', () => {
  const h = harness(), ministryId = recordId(h.run('ministries.create', { name: 'Connected welcome team', leaderPersonId: 'p010', description: 'Fictional welcome ministry' }))
  const applicationId = recordId(h.run('ministries.apply', { ministryId, personId: 'p009', availability: 'Thursday evening' }, member))
  h.run('ministries.reviewApplication', { id: applicationId, decision: 'approve' })
  const assignmentId = recordId(h.run('ministries.assign', { ministryId, personId: 'p009', eventId: 'e016', date: '2026-11-12', roleLabel: 'Welcome', recurrence: 'none' }))
  h.run('ministries.respond', { id: assignmentId, response: 'accept', expectedResponseVersion: 0, expectedPersonId: 'p009', expectedStatus: 'pending' }, member)
  assert.equal(row(h.state, 'assignments', assignmentId).status, 'accepted')
  assert.equal(row(h.state, 'assignments', assignmentId).eventId, 'e016')
  rejects(() => h.run('ministries.update', { id: ministryId, announcement: 'Not my leadership' }, demoContext('ministry_leader')), 403)
  assert.deepEqual(referencedIds(h.state), [])
})

test('workflow 04: schedule Divine Liturgy choir, altar, reader, chanter and hospitality team', () => {
  const h = harness(), duties = [['m001', 'p001', 'Choir'], ['m002', 'p005', 'Altar server'], ['m003', 'p012', 'Reader'], ['m004', 'p017', 'Chanter'], ['m007', 'p032', 'Hospitality']]
  const ids: string[] = []
  for (const [ministryId, personId, roleLabel] of duties) {
    const id = recordId(h.run('ministries.assign', { ministryId, personId, roleLabel, eventId: 'e001', date: '2026-11-08', recurrence: 'none' }))
    h.run('ministries.respond', { id, response: 'accept', expectedResponseVersion: 0, expectedPersonId: personId, expectedStatus: 'pending' }); ids.push(id)
  }
  assert.equal(ids.length, 5)
  assert.ok(ids.every(id => row(h.state, 'assignments', id).status === 'accepted'))
  rejects(() => h.run('ministries.assign', { ministryId: 'm001', personId: 'p001', roleLabel: 'Conflict', eventId: 'e014', date: '2026-11-08' }), 409)
  const size = h.state.collections.assignments.length
  rejects(() => h.run('ministries.assign', { ministryId: 'm001', personId: 'p002', roleLabel: 'Wrong date', eventId: 'e001', date: '2026-11-09' }), 400)
  assert.equal(h.state.collections.assignments.length, size)
})

test('workflow 05: organize festival with vendor/resources/team/family fee and conflict controls', () => {
  const h = harness(), payload = { title: 'Connected fictional festival', start: '2026-11-28T16:00:00Z', end: '2026-11-28T22:00:00Z', facilityId: '102', assetIds: ['202', '203', '210'], vendorId: '306', capacity: 120, visibility: 'public', type: 'community', fee: '15.00' }
  const eventId = recordId(h.run('events.create', payload, demoContext('operations')))
  h.run('events.publish', { id: eventId }, demoContext('operations'))
  const assignmentId = recordId(h.run('ministries.assign', { ministryId: 'm009', personId: 'p041', eventId, date: '2026-11-28', roleLabel: 'Festival committee' }))
  const eligibleCount = h.state.collections.people.filter(p => p.householdId === 'h009' && ['active', 'visitor', 'catechumen'].includes(p.status)).length
  assert.equal(eligibleCount, 2, 'The seeded spouse p129 is deceased and is not an attendee')
  rejects(() => h.run('events.register', { eventId, personId: 'p009', householdId: 'h009', count: 3 }, member), 400)
  const registrationId = recordId(h.run('events.register', { eventId, personId: 'p009', householdId: 'h009', count: eligibleCount }, member))
  const ledgerCount = h.state.collections.financialEntries.length, givingCount = h.state.collections.contributions.length
  h.run('events.payRegistration', { registrationId, amount: '30.00' }, member)
  h.run('events.payRegistration', { registrationId }, member)
  assert.equal(row(h.state, 'registrations', registrationId).feeCents, 3000)
  assert.equal(eventTotals(h.state, eventId).paidCents, 3000)
  assert.equal(h.state.collections.financialEntries.length, ledgerCount); assert.equal(h.state.collections.contributions.length, givingCount)
  assert.equal(h.state.collections.reservations.filter(r => r.eventId === eventId).length, 4)
  assert.equal(row(h.state, 'assignments', assignmentId).ministryId, 'm009')
  h.run('events.invite', { eventId, personIds: ['p009'], channel: 'email' }, demoContext('secretary'))
  assert.ok(row(h.state, 'events', eventId).deliveryHistory.every((d: any) => d.mode === 'simulation'))
  const before = JSON.stringify(h.state)
  rejects(() => h.run('events.create', { ...payload, title: 'Conflicting festival' }), 409)
  assert.equal(JSON.stringify(h.state), before)
  assert.ok(JSON.parse(publicWebsiteExport(projectState(h.state, modules, member).collections.events)).events.some((e: any) => e.id === eventId))
  assert.deepEqual(referencedIds(h.state), [])
})

test('workflow 06: record Sunday cash, resolve counted discrepancy and post exact cents once', () => {
  const h = harness(), treasurer = demoContext('treasurer')
  const sundayDate = '2026-11-01'
  assert.equal(new Date(sundayDate + 'T12:00:00Z').getUTCDay(), 0)
  const batchId = recordId(h.run('giving.openBatch', { name: 'Connected Sunday count', date: sundayDate, method: 'cash' }, treasurer))
  rejects(() => h.run('giving.record', { personId: 'p129', householdId: 'h009', fundId: 'f001', method: 'cash', date: sundayDate, batchId, amount: '0.20' }, treasurer), 400)
  const gifts = ['0.10', '0.20'].map((amount, i) => recordId(h.run('giving.record', { personId: i ? '' : 'p009', householdId: 'h009', fundId: 'f001', method: 'cash', date: sundayDate, batchId, eventId: 'e011', amount }, treasurer)))
  assert.equal(h.run('giving.reconcile', { batchId, expectedAmount: '0.31' }, treasurer).record!.status, 'discrepancy')
  rejects(() => h.run('giving.post', { id: gifts[0] }, treasurer), 409)
  assert.equal(h.run('giving.reconcile', { batchId, expectedAmount: '0.30' }, treasurer).record!.status, 'reconciled')
  const count = h.state.collections.financialEntries.length
  for (const id of gifts) { const entryId = recordId(h.run('giving.post', { id }, treasurer, `post-${id}`)); h.run('giving.post', { id }, treasurer, `post-${id}`); assert.equal(recordId(h.run('giving.post', { id }, treasurer)), entryId) }
  assert.equal(h.state.collections.financialEntries.length, count + 2)
  assert.equal(exactSum(h.state.collections.financialEntries.filter(e => gifts.includes(e.sourceContributionId)).map(e => e.amountCents)), 30)
  assert.ok(contributionLedgerProjection(h.state, treasurer).filter(e => gifts.includes(e.sourceContributionId)).every(e => e.sourceEventId === 'e011' && e.sourceBatchId === batchId))
})

test('workflow 07: personal and household annual acknowledgments derive permitted current records', () => {
  const h = harness(), report = h.run('giving.statement', { personId: 'p009', year: 2026 }, member)
  const gifts = h.state.collections.contributions.filter(g => g.personId === 'p009' && g.date.startsWith('2026-') && g.status !== 'void')
  assert.equal(report.totalCents, exactSum(gifts.map(g => g.amountCents))); assert.equal(report.gifts.length, gifts.length)
  assert.equal(typeof report.csv, 'string'); assert.match(report.csv, /p009/)
  const household = h.run('giving.householdStatement', { householdId: 'h009', year: 2026 }, member)
  assert.equal(household.totalCents, exactSum(h.state.collections.contributions.filter(g => g.householdId === 'h009' && g.date.startsWith('2026-') && g.status !== 'void').map(g => g.amountCents)))
  assert.ok(household.totalCents > report.totalCents)
  rejects(() => h.run('giving.statement', { personId: 'p010', year: 2026 }, member), 403)
  rejects(() => annualStatement(h.state, demoContext('council'), 'p009', 2026), 403)
  assert.equal(personalStatement(projectState(h.state, modules, member), member, '2026').totalCents, report.totalCents)
})

test('workflow 08: memorial request persists administrative triage and priest-only decision/history', () => {
  const h = harness()
  rejects(() => h.run('orthodox.submitRequest', { type: 'memorial', personId: 'p129', requestedDate: '2026-11-08', names: 'Fictional departed Anna' }, member), 400)
  const id = recordId(h.run('orthodox.submitRequest', { type: 'memorial', personId: 'p009', requestedDate: '2026-11-08', names: ['Fictional departed Anna'], notes: 'Local test request' }, member))
  h.run('orthodox.reviewRequest', { id, expectedHistoryLength: 1, decision: 'triage', notes: 'Administrative completeness checked' }, demoContext('secretary'))
  for (const role of ROLE_IDS.filter(r => r !== 'priest')) rejects(() => h.run('orthodox.reviewRequest', { id, decision: 'approve', notes: 'Not clergy' }, demoContext(role)), 403)
  h.run('orthodox.reviewRequest', { id, expectedHistoryLength: 2, decision: 'approve', scheduleDate: '2026-11-08', notes: 'Fictional priest authorization' }, demoContext('priest'))
  assert.equal(row(h.state, 'worshipRequests', id).status, 'scheduled')
  assert.equal(row(h.state, 'worshipRequests', id).approvedBy, 'demo-chms:priest')
  assert.deepEqual(row(h.state, 'worshipRequests', id).history.map((e: any) => e.decision), ['submit', 'triage', 'approve'])
  const familyView = projectState(h.state, modules, member).collections.worshipRequests.find(r => r.id === id)!
  assert.ok(familyView.notifications.length > 0); assert.ok(familyView.history.every((e: any) => !('notes' in e)))
  rejects(() => h.run('orthodox.submitRequest', { type: 'memorial', personId: 'p010', requestedDate: '2026-11-08', names: 'Other family' }, member), 403)
})

test('workflow 09: targeted announcement uses current roster, rechecks consent and deduplicates delivery', () => {
  const h = harness(), secretary = demoContext('secretary')
  const applicationId = recordId(h.run('ministries.apply', { ministryId: 'm001', personId: 'p010', availability: 'Choir rehearsals' }))
  h.run('ministries.reviewApplication', { id: applicationId, decision: 'approve' })
  h.run('people.preferences', { personId: 'p009', expectedPreferenceVersion: 0, directoryVisible: true, emailConsent: true, smsConsent: false }, member)
  const audience = { channel: 'email', audienceKind: 'ministry', audienceId: 'm001' }
  const preview = h.run('communications.preview', audience, secretary)
  assert.ok(preview.recipients.some((r: any) => r.personId === 'p009'))
  const id = recordId(h.run('communications.compose', { ...audience, title: 'Connected choir notice', body: 'Fictional roster-specific notice.' }, secretary))
  h.run('people.preferences', { personId: 'p009', expectedPreferenceVersion: 1, directoryVisible: true, emailConsent: false, smsConsent: false }, member)
  h.run('communications.send', { id, reviewId:preview.reviewId }, secretary)
  const delivered = h.state.collections.deliveries.filter(d => d.messageId === id)
  const roster = new Set(h.state.collections.volunteers.filter(v => v.ministryId === 'm001' && v.status === 'active').map(v => v.personId))
  const expected = h.state.collections.people.filter(p => roster.has(p.id) && ['active', 'visitor', 'catechumen'].includes(p.status) && p.emailConsent && p.email).map(p => p.id).sort()
  assert.deepEqual(delivered.map(d => d.personId).sort(), expected)
  assert.ok(!delivered.some(d => d.personId === 'p009')); assert.ok(delivered.every(d => d.mode === 'SIMULATED'))
  h.run('communications.send', { id, reviewId:preview.reviewId }, secretary)
  assert.equal(h.state.collections.deliveries.filter(d => d.messageId === id).length, delivered.length)
  rejects(() => h.run('communications.compose', { ...audience, audienceId: 'm002', title: 'Denied', body: 'Denied' }, demoContext('ministry_leader')), 403)
  const localId = recordId(h.run('communications.compose', { ...audience, channel: 'ministry_announcement', title: 'Choir inbox', body: 'Fictional in-app notice.' }, secretary))
  const local = h.run('communications.preview',{ ...audience, channel:'ministry_announcement' },secretary)
  h.run('communications.send', { id:localId, reviewId:local.reviewId }, secretary)
  const view = projectState(h.state, modules, member), visible = view.collections.messages.find(m => m.id === localId)!
  assert.ok(visible); assert.ok(!('audienceId' in visible)); assert.ok(!('recipientCount' in visible))
  const notice = view.collections.notifications.find(n => n.messageId === localId)!
  h.run('communications.markRead', { id: notice.id }, member)
  assert.equal(row(h.state, 'notifications', notice.id).status, 'read')
})

test('workflow 10: monthly council management report reconciles posted totals without donor details', () => {
  const h = harness(), result = h.run('finance.councilReport', { month: '2026-10' }, demoContext('council'))
  const ledger = h.state.collections.financialEntries.filter(e => e.date.startsWith('2026-10'))
  assert.equal(result.incomeCents, exactSum(ledger.filter(e => e.direction === 'income').map(e => e.amountCents)))
  assert.equal(result.expenseCents, exactSum(ledger.filter(e => e.direction === 'expense').map(e => e.amountCents)))
  assert.equal(result.netCents, result.incomeCents - result.expenseCents)
  assert.equal(typeof result.csv, 'string')
  assert.doesNotMatch(JSON.stringify(result), /sourceContributionId|sourcePersonId|personId|fictional\.person/)
  const projected = projectState(h.state, modules, demoContext('council'))
  assert.deepEqual(projected.collections.contributions, [])
  assert.ok(projected.collections.financialEntries.every(e => e.kind === 'aggregate' && !('sourceContributionId' in e)))
  assert.equal(monthlyCouncilReport(projected, demoContext('council'), '2026-10').netCents, result.netCents)
  rejects(() => h.run('finance.councilReport', { month: '2026-10' }, member), 403)
})

test('workflow 11: approved profile correction preserves independent review and rejects stale requests', () => {
  const h = harness(), before = row(h.state, 'people', 'p129').phone
  const id = recordId(h.run('people.requestCorrection', { personId: 'p129', changes: { phone: '202-555-0199' }, reason: 'Correct family contact' }, member))
  assert.equal(row(h.state, 'people', 'p129').phone, before)
  rejects(() => h.run('people.reviewCorrection', { id, decision: 'approve', reason: 'Cannot self-review' }, { ...admin, actorId: member.actorId }), 403)
  rejects(() => h.run('people.reviewCorrection', { id, decision: 'approve', reason: 'No staff authority' }, member), 403)
  h.run('people.reviewCorrection', { id, decision: 'approve', reason: 'Independent staff confirmation' }, demoContext('secretary'))
  assert.equal(row(h.state, 'people', 'p129').phone, '202-555-0199')
  assert.equal(row(h.state, 'corrections', id).reviewedBy, 'demo-chms:secretary')
  assert.equal(row(h.state, 'corrections', id).status, 'approved')
  const staleId = recordId(h.run('people.requestCorrection', { personId: 'p129', changes: { phone: '202-555-0188' }, reason: 'Second request' }, member))
  h.run('people.savePerson', { id: 'p129', phone: '202-555-0177', reason: 'Intervening staff edit' })
  rejects(() => h.run('people.reviewCorrection', { id: staleId, decision: 'approve', reason: 'Stale approval' }, demoContext('secretary')), 409)
  assert.equal(row(h.state, 'corrections', staleId).status, 'pending')
})

test('workflow 12: OM Records reference requires priest attestation and explicitly permitted family visibility', () => {
  const h = harness(), payload = { personId: 'p009', recordSystem: 'OM Records', externalId: 'FICTIONAL-CONNECTED-REFERENCE', type: 'chrismation', authorizationReason: 'Fictional priest attestation for local verification', visibleToFamily: true }
  for (const role of ROLE_IDS.filter(r => r !== 'priest')) rejects(() => h.run('orthodox.linkReference', payload, demoContext(role)), 403)
  const id = recordId(h.run('orthodox.linkReference', payload, demoContext('priest')))
  const reference = projectState(h.state, modules, member).collections.sacramentalReferences.find(r => r.id === id)!
  assert.equal(reference.externalRecordId, payload.externalId); assert.equal(reference.recordType, 'chrismation')
  assert.ok(!('authorizationReason' in reference))
  assert.ok(!projectState(h.state, modules, personContext('p010')).collections.sacramentalReferences.some(r => r.id === id))
  rejects(() => h.run('orthodox.linkReference', payload, demoContext('priest')), 409)
  h.run('orthodox.revokeReference', { id, reason: 'Fictional authorization withdrawn' }, demoContext('priest'))
  assert.ok(!projectState(h.state, modules, member).collections.sacramentalReferences.some(r => r.id === id))
  assert.equal(row(h.state, 'sacramentalReferences', id).status, 'revoked')
})

test('posted contribution entries remain unchanged while reasoned void adds exact immutable offset', () => {
  const h = harness(), giftId = recordId(h.run('giving.simulatePayment', { personId: 'p009', householdId: 'h009', amount: '10.01', date: DEMO_DATE, fundId: 'f001', paymentKey: 'connected-void' }, member))
  const entryId = recordId(h.run('giving.post', { id: giftId }, demoContext('treasurer'))), before = structuredClone(row(h.state, 'financialEntries', entryId))
  rejects(() => h.run('giving.void', { review: giftReview(row(h.state, 'contributions', giftId)), id: giftId, reason: '' }, demoContext('treasurer')), 400)
  h.run('giving.void', { review: giftReview(row(h.state, 'contributions', giftId)), id: giftId, reason: 'Duplicate fictional receipt' }, demoContext('treasurer'))
  assert.deepEqual(row(h.state, 'financialEntries', entryId), before)
  const reversal = h.state.collections.financialEntries.find(e => e.reversesEntryId === entryId)!
  assert.equal(reversal.amountCents, -1001); assert.equal(reversal.reason, 'Duplicate fictional receipt')
  assert.equal(exactSum([before.amountCents, reversal.amountCents]), 0)
  rejects(() => h.run('giving.void', { review: giftReview(row(h.state, 'contributions', giftId)), id: giftId, reason: 'Second void' }, demoContext('treasurer')), 409)
})

test('reasoned correction retains old source and reversal; replacement is not silently posted', () => {
  const h = harness(), giftId = recordId(h.run('giving.record', { personId: 'p009', householdId: 'h009', amount: '25.01', date: DEMO_DATE, method: 'simulated_online', fundId: 'f001' }, demoContext('treasurer')))
  const entryId = recordId(h.run('giving.post', { id: giftId }, demoContext('treasurer'))), before = structuredClone(row(h.state, 'financialEntries', entryId))
  const payload = { review: giftReview(row(h.state, 'contributions', giftId)), id: giftId, personId: 'p009', householdId: 'h009', amount: '24.99', date: DEMO_DATE, method: 'simulated_online', fundId: 'f001', reason: 'Correct counted amount' }
  rejects(() => h.run('giving.correct', { ...payload, reason: '' }, demoContext('treasurer')), 400)
  const replacementId = recordId(h.run('giving.correct', payload, demoContext('treasurer')))
  assert.deepEqual(row(h.state, 'financialEntries', entryId), before)
  assert.equal(row(h.state, 'contributions', giftId).replacementContributionId, replacementId)
  assert.equal(row(h.state, 'contributions', replacementId).correctionOfId, giftId)
  assert.equal(row(h.state, 'contributions', replacementId).status, 'recorded')
  assert.ok(!h.state.collections.financialEntries.some(e => e.sourceContributionId === replacementId))
  h.run('giving.post', { id: replacementId }, demoContext('treasurer'))
  const relevant = h.state.collections.financialEntries.filter(e => e.id === entryId || e.reversesEntryId === entryId || e.sourceContributionId === replacementId)
  assert.equal(exactSum(relevant.map(e => e.amountCents)), 2499)
})

test('financial request needs independent approval; expense execution deduplicates and reasoned void preserves entry', () => {
  const h = harness(), id = recordId(h.run('finance.submitRequest', { type: 'reimbursement', fundId: 'f001', amount: '18.75', purpose: 'Fictional supplies', payee: 'Fictional member', date: DEMO_DATE, evidenceReference: 'LOCAL-TEST-RECEIPT' }, member))
  rejects(() => h.run('finance.recordExpense', { requestId: id }, demoContext('treasurer')), 409)
  rejects(() => h.run('finance.reviewRequest', { id, decision: 'approved', reason: 'Not an approver' }, demoContext('treasurer')), 403)
  rejects(() => h.run('finance.reviewRequest', { id, decision: 'approved', reason: 'Own request' }, { ...admin, personId: 'p009', householdId: 'h009' }), 403)
  h.run('finance.reviewRequest', { id, decision: 'approved', reason: 'Independent council approval' }, demoContext('council'))
  const entryId = recordId(h.run('finance.recordExpense', { requestId: id }, demoContext('treasurer'))), before = structuredClone(row(h.state, 'financialEntries', entryId))
  assert.equal(recordId(h.run('finance.recordExpense', { requestId: id }, demoContext('treasurer'))), entryId)
  assert.equal(h.state.collections.financialEntries.filter(e => e.sourceRequestId === id).length, 1)
  rejects(() => h.run('finance.voidExpense', { id: entryId, reason: '' }, demoContext('treasurer')), 400)
  h.run('finance.voidExpense', { id: entryId, reason: 'Fictional expense returned' }, demoContext('treasurer'))
  assert.deepEqual(row(h.state, 'financialEntries', entryId), before)
  assert.equal(h.state.collections.financialEntries.find(e => e.reversesEntryId === entryId)!.amountCents, -1875)
})

test('simulation payment keys and command receipts reject changed replay without hidden ledger posting', () => {
  const h = harness(), payload = { personId: 'p009', householdId: 'h009', amount: '0.30', date: DEMO_DATE, fundId: 'f001', paymentKey: 'connected-payment-key' }
  const count = h.state.collections.financialEntries.length, id = recordId(h.run('giving.simulatePayment', payload, member, 'connected-payment-command'))
  const revision = h.state.revision, audits = h.state.audit.length
  assert.equal(recordId(h.run('giving.simulatePayment', payload, member, 'connected-payment-command')), id)
  assert.equal(h.state.revision, revision); assert.equal(h.state.audit.length, audits)
  assert.equal(recordId(h.run('giving.simulatePayment', payload, member)), id)
  assert.equal(h.state.collections.contributions.filter(g => g.sourcePaymentKey === payload.paymentKey).length, 1)
  rejects(() => h.run('giving.simulatePayment', { ...payload, amount: '0.31' }, member, 'connected-payment-command'), 409)
  rejects(() => h.run('giving.simulatePayment', { ...payload, amount: '0.31' }, member), 409)
  rejects(() => h.run('giving.simulatePayment', payload, demoContext('treasurer'), 'connected-payment-command'), 409)
  assert.equal(h.state.collections.financialEntries.length, count)
  rejects(() => h.run('giving.simulatePayment', { ...payload, amount: '0.001', paymentKey: 'invalid-money' }, member), 400)
  rejects(() => h.run('giving.simulatePayment', { ...payload, amount: '900719925474099.99', paymentKey: 'overflow' }, member), 400)
})

test('recurring simulation enforces one exact successful payment per plan period independent of command IDs', () => {
  const h = harness(), plan = row(h.state, 'recurringGifts', 'recur009')
  const payload = { recurringGiftId: plan.id, date: DEMO_DATE, paymentKey: 'connected-recurring-period' }
  const id = recordId(h.run('giving.simulatePayment', payload, member))
  assert.equal(row(h.state, 'contributions', id).amountCents, plan.amountCents)
  assert.equal(recordId(h.run('giving.simulatePayment', payload, member)), id)
  rejects(() => h.run('giving.simulatePayment', { ...payload, paymentKey: 'connected-recurring-other-key' }, member), 409)
  assert.equal(row(h.state, 'recurringGifts', plan.id).paymentHistory.filter((p: any) => p.period === '2026-11').length, 1)
})

test('portal summary is computed from the combined authorized graph without a shadow collection', () => {
  const state = fixture(), view = projectState(state, modules, member), summary = portalSummary(view, member)
  assert.deepEqual(summary.family.map(p => p.id).sort(), ['p009', 'p129', 'p249'])
  assert.equal(summary.annualTotalCents, exactSum(state.collections.contributions.filter(g => g.personId === 'p009' && g.status === 'posted' && g.date.startsWith('2026')).map(g => g.amountCents)))
  assert.ok(summary.pendingAssignments.some(a => a.eventId === 'e001'))
  assert.ok(summary.notifications.every(n => n.personId === 'p009'))
  assert.ok(summary.upcoming.every(e => view.collections.events.some(v => v.id === e.id)))
})

const formAnswers: Record<string, Record<string, any>> = {
  'office-inquiry': { question: 'Is there a coffee hour after Divine Liturgy?' },
  'new-member': { firstName: 'Peter', lastName: 'Iris009', email: 'connected@example.invalid', address: 'Fictional local address', consent: true },
  visitor: { firstName: 'Peter', lastName: 'Iris009', email: 'connected@example.invalid', visitDate: '2026-11-08', interest: 'Visiting' },
  stewardship: { amount: '50.01', frequency: 'Monthly', fundId: 'f001', startDate: DEMO_DATE },
  volunteer: { ministryId: 'm001', availability: 'Sunday mornings', consent: true },
  'baptism-wedding': { requestType: 'Baptism', preferredDate: '2026-11-22', ecclesiasticalName: 'Irene', sponsorPersonId: 'p009', notes: 'Fictional preparation intake' },
  memorial: { deceasedName: 'Fictional Anna', memorialDate: '2026-11-08', observance: 'Annual' },
  'sunday-school': { ministryId: 'm005', grade: 'Elementary', schoolYear: '2026-2027', emergencyContact: 'Fictional parent 202-555-0199', consent: true },
  'facility-rental': { facilityId: '102', startDate: '2026-11-28', endDate: '2026-11-28', attendees: 10, purpose: 'Fictional request', consent: true },
  maintenance: { facilityId: '102', urgency: 'Routine', issue: 'Fictional inspection request' },
  reimbursement: { amount: '18.75', expenseDate: DEMO_DATE, category: 'Supplies', purpose: 'Fictional local supplies', receiptReference: 'LOCAL-TEST-RECEIPT' },
  'event-registration': { eventId: 'e001', attendees: 1, consent: true },
}
for (const type of WORKFLOW_TYPES) test(`reusable form ${type}: isolated persistent-ID intake/review/history, no owner side effects`, () => {
  const h = harness()
  if (['facility-rental', 'maintenance'].includes(type)) {
    // Explicit in-memory adapter fixture; this is not an operations.syncCatalog integration claim.
    h.state.settings.operationsCatalog = { facilities: eventsOperationsCatalog.facilities.map(r => ({ id: r.id, tenant_id: r.tenantId, name: r.name, status: r.status })), assets: eventsOperationsCatalog.assets.map(r => ({ id: r.id, tenant_id: r.tenantId, name: r.name, status: r.status, facility_id: r.facilityId })) }
  }
  const ownerCounts = Object.fromEntries(COLLECTION_NAMES.filter(n => !['submissions', 'workflowRuns'].includes(n)).map(n => [n, h.state.collections[n].length]))
  const applicant = type === 'sunday-school' || type === 'baptism-wedding' ? 'p249' : 'p009'
  const id = recordId(h.run('workflows.submit', { formId: `form-${type}`, personId: applicant, data: formAnswers[type] }, member))
  const submitted = row(h.state, 'submissions', id), runId = submitted.workflowRunId
  assert.equal(row(h.state, 'workflowRuns', runId).submissionId, id)
  const reviewer = ['baptism-wedding', 'memorial'].includes(type) ? demoContext('priest') : ['stewardship', 'reimbursement'].includes(type) ? demoContext('treasurer') : demoContext('secretary')
  h.run('workflows.assign', { id, assigneeRole: reviewer.role }, reviewer)
  h.run('workflows.startReview', { id }, reviewer)
  h.run('workflows.note', { id, notes: 'Private connected verification note', visibility: 'staff' }, reviewer)
  h.run('workflows.review', { id, expectedHistoryLength: 4, decision: 'approve', reason: 'Intake reviewed, domain authority remains separate' }, reviewer)
  h.run('workflows.complete', { id, expectedHistoryLength: 5, notes: 'Local intake completed; no domain mutation claimed' }, reviewer)
  assert.equal(row(h.state, 'submissions', id).status, 'completed')
  assert.equal(row(h.state, 'workflowRuns', runId).status, 'completed')
  assert.ok(row(h.state, 'workflowRuns', runId).history.length >= 6)
  assert.ok(row(h.state, 'workflowRuns', runId).notifications.length > 0)
  const view = projectState(h.state, modules, member)
  assert.ok(view.collections.submissions.some(s => s.id === id))
  assert.ok(view.collections.workflowRuns.find(r => r.id === runId)!.history.every((entry: any) => entry.visibility !== 'staff'))
  for (const [name, count] of Object.entries(ownerCounts)) assert.equal(h.state.collections[name as CollectionName].length, count)
  if (type === 'stewardship') assert.equal(row(h.state, 'submissions', id).data.amount, 5001)
  if (type === 'reimbursement') assert.equal(row(h.state, 'submissions', id).data.amount, 1875)
  assert.deepEqual(referencedIds(h.state), [])
})

test('connected intake completion links the actual ministry application as a separate explicit command', () => {
  const h = harness(), id = recordId(h.run('workflows.submit', { formId: 'form-volunteer', personId: 'p009', data: { ministryId: 'm008', availability: 'Saturday outreach', consent: true } }, member))
  h.run('workflows.review', { id, expectedHistoryLength: 1, decision: 'approve', reason: 'Intake approval only' }, demoContext('secretary'))
  const applicationId = recordId(h.run('ministries.apply', { ministryId: 'm008', personId: 'p009', availability: 'Saturday outreach' }, member))
  h.run('workflows.complete', { id, expectedHistoryLength: 2, relatedRecordId: applicationId, notes: 'Actual ministry application linked' })
  assert.equal(row(h.state, 'submissions', id).relatedRecordId, applicationId)
  assert.equal(row(h.state, 'submissions', id).relatedCollection, 'ministryApplications')
  assert.equal(row(h.state, 'ministryApplications', applicationId).status, 'pending')
})

test('integration requirement: approved person merge rewrites Events participantIds', () => {
  const h = harness(), sourceId = recordId(h.run('people.addPerson', { householdId: 'h009', firstName: 'Duplicate', lastName: 'Connected', birthDate: '1980-01-01' }))
  const registrationId = recordId(h.run('events.register', { eventId: 'e001', personId: sourceId }))
  h.run('people.merge', { sourceId, targetId: 'p009', reason: 'Approved duplicate identity reconciliation' })
  const registration = row(h.state, 'registrations', registrationId)
  assert.equal(registration.personId, 'p009')
  assert.deepEqual(registration.participantIds, ['p009'], 'Events participantIds must not retain removed person identity')
  assert.deepEqual(referencedIds(h.state), [])
})

test('integration requirement: approved person merge rewrites Communications person audienceId', () => {
  const h = harness(), sourceId = recordId(h.run('people.addPerson', { householdId: 'h009', firstName: 'Duplicate', lastName: 'Connected', birthDate: '1980-01-01' }))
  const messageId = recordId(h.run('communications.compose', { channel: 'direct', audienceKind: 'person', audienceId: sourceId, title: 'Fictional duplicate contact', body: 'Local direct-message draft' }, demoContext('secretary')))
  h.run('people.merge', { sourceId, targetId: 'p009', reason: 'Approved duplicate identity reconciliation' })
  assert.equal(row(h.state, 'messages', messageId).audienceId, 'p009', 'Person-scoped audienceId must not retain removed person identity')
  const reviewed = h.run('communications.preview',{channel:'direct',audienceKind:'person',audienceId:'p009'},demoContext('secretary'))
  h.run('communications.send', { id:messageId,reviewId:reviewed.reviewId }, demoContext('secretary'))
  assert.deepEqual(referencedIds(h.state), [])
})

test('privacy requirement: assignment projection does not expose hidden private event identity', () => {
  const state = fixture(), privateAssignment = state.collections.assignments.find(a => a.eventId === 'e009')!
  const view = projectState(state, modules, personContext(privateAssignment.personId))
  assert.ok(!view.collections.events.some(e => e.id === 'e009'), 'The council retreat is outside this volunteer invitation scope')
  assert.ok(!view.collections.assignments.some(a => a.id === privateAssignment.id && a.eventId === 'e009'), 'Hidden private event identity must not leak through ministry assignment')
})

test('privacy requirement: administrator audit must not reveal existence of clergy-only reference operations', () => {
  const h = harness(), id = recordId(h.run('orthodox.linkReference', { personId: 'p010', recordSystem: 'OM Records', externalId: 'FICTIONAL-PRIVATE-CONNECTED', type: 'certificate', authorizationReason: 'Fictional restricted priest attestation', visibleToFamily: false }, demoContext('priest')))
  const view = projectState(h.state, modules, admin)
  assert.ok(!view.collections.sacramentalReferences.some(r => r.id === id), 'Clergy-only reference row is excluded')
  assert.ok(!view.audit.some(a => a.action === 'orthodox.linkReference' && a.recordIds.includes(id)), 'Audit must not disclose hidden reference action and local ID')
})

test('seed coherence requirement: open Orthodox requests have living parish-connected applicants', () => {
  const state = fixture()
  const invalid = state.collections.worshipRequests.filter(r => !['completed', 'rejected', 'cancelled'].includes(r.status) && ['deceased', 'transferred'].includes(row(state, 'people', r.personId).status))
  assert.deepEqual(invalid.map(r => ({ id: r.id, type: r.type, status: r.status, personId: r.personId, applicantStatus: row(state, 'people', r.personId).status })), [], 'Scheduled/open requests must agree with the shared People lifecycle')
})

test('all connected scenarios leave the original assembled fixture unchanged', () => {
  assert.equal(JSON.stringify(original), originalJson)
})
