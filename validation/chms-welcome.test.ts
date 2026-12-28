import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { applyCommand, ChmsError, makeRow, createState, DEMO_DATE, demoContext, projectState, type ChmsState } from '../src/chms/core.ts'
import { orthodoxModule } from '../src/chms/modules/orthodox.ts'
import { portalSummary } from '../src/chms/modules/portal.ts'
import { peopleModule } from '../src/chms/modules/people.ts'
import { workflowsModule } from '../src/chms/modules/workflows.ts'
import { daysAfter, possibleMatches, WELCOME_TASKS } from '../src/chms/family/welcome.ts'
import { createChmsService } from '../server/chms-api.ts'

const modules = [peopleModule, workflowsModule]
const staff = demoContext('secretary')
const reminder = { title: WELCOME_TASKS[0], dueDate: DEMO_DATE, assigneeRole: 'priest' }
const primary = { householdName: 'Lebedev household', firstName: 'Maria', lastName: 'Lebedev', status: 'visitor', birthDate: '1989-12-16' }
const child = { kind: 'child', firstName: 'Max', lastName: 'Lebedev', birthDate: '2018-05-04' }
const existing = { personId: 'p009', householdId: 'h009' }
const registration = { ...primary, members: [child], welcomeTask: reminder }

function run(state: ChmsState, action: string, payload: Record<string, unknown>, id = action, user = staff) {
  return applyCommand(state, modules, user, action, payload, id)
}
function rejects(fn: () => unknown, status: number) {
  assert.throws(fn, (reason: unknown) => reason instanceof ChmsError && reason.status === status)
}
test('a single family command persists relatives, private defaults and a reminder, including replay after restart', async () => {
  const root = await mkdtemp(join(tmpdir(), 'journey-welcome-'))
  const storagePath = join(root, 'state.json')
  try {
    const service = createChmsService({ storagePath, modules })
    const first = await service.execute(staff, 'people.createFamily', registration, 'new-family')
    const second = await createChmsService({ storagePath, modules }).execute(staff, 'people.createFamily', registration, 'new-family')
    assert.deepEqual(first, second)
    const { people, households, relationships } = second.state.collections
    assert.equal(people.length, 302)
    assert.equal(households.length, 121)
    const contact = first.result.record!, household = households.at(-1)!
    assert.equal(household.anchorPersonId, contact.id)
    assert.equal(household.memberIds.length, 2)
    assert.equal(household.welcomeTask.personId, contact.id)
    assert.equal(household.welcomeTask.status, 'open')
    assert.equal(relationships.at(-1)?.toPersonId, household.memberIds[1])
    for (const member of people.slice(-2)) {
      for (const flag of ['directoryVisible', 'directoryContactVisible', 'emailConsent', 'smsConsent']) assert.equal(member[flag], false)
      assert.ok(!('accountId' in member))
    }
    assert.equal(second.state.audit.length, 1)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('duplicate review rechecks identity candidates, accents, shared phones, draft repeats and stale matches', () => {
  const state = createState(modules)
  const source = state.collections.people[0]
  const fields = { ...primary, firstName: 'Álexis ', lastName: ' alder001', phone: '+1 (202) 555-0102' }
  const matches = possibleMatches(state.collections.people, fields)
  assert.deepEqual(matches.map(match => match.person.id), [source.id, 'p002'])
  for (const reviewedMatchIds of [undefined, [], ['p001'], ['p002', 'p002'], ['p001', 'p002', 'p003']]) {
    rejects(() => run(state, 'people.createFamily', { ...fields, reviewedMatchIds }), 409)
  }
  const final = run(state, 'people.createFamily', { ...fields, reviewedMatchIds: ['p002', 'p001'] })
  assert.notEqual(final.result.record!.id, source.id)
  assert.deepEqual(final.state.collections.people[0], source)
  rejects(() => run(final.state, 'people.createFamily', { ...fields, reviewedMatchIds: ['p001', 'p002'] }, 'other'), 409)
  rejects(() => run(state, 'people.createFamily', { ...primary, members: [child, child] }), 409)
  assert.equal(state.collections.people.length, 300)
})

test('existing family gains a linked relative and staff-only follow-up without editing profile or broadening consent', () => {
  const source = createState(modules)
  const { state } = run(source, 'people.welcomeHousehold', { ...existing, members: [child], welcomeTask: reminder })
  assert.equal(state.collections.people.length, 301)
  assert.equal(state.collections.households.length, 120)
  assert.deepEqual(state.collections.people[8], source.collections.people[8])
  assert.equal(state.collections.relationships.at(-1)!.fromPersonId, existing.personId)
  const member = projectState(state, modules, demoContext('parishioner'))
  assert.equal(member.collections.households[0].id, existing.householdId)
  for (const role of ['parishioner', 'council', 'treasurer', 'operations', 'maintenance', 'ministry_leader'] as const) {
    assert.ok(projectState(state, modules, demoContext(role)).collections.households.every(h => !h.welcomeTask))
    rejects(() => run(source, 'people.welcomeHousehold', { ...existing, welcomeTask: reminder }, 'manual', demoContext(role)), 403)
  }
  rejects(() => run(state, 'people.welcomeHousehold', { ...existing, welcomeTask: reminder }, 'duplicate'), 409)
  rejects(() => run(source, 'people.welcomeHousehold', { ...existing, welcomeTask: reminder, emailConsent: true }), 400)
  rejects(() => run(source, 'people.welcomeHousehold', { ...existing, householdId: 'h001', welcomeTask: reminder }), 409)
  rejects(() => run(source, 'people.welcomeHousehold', { ...existing, welcomeTask: reminder }, 'other-tenant', { ...staff, tenantId: '9' }), 403)
})

test('invalid reminders and inappropriate contacts roll back all changes', () => {
  const state = createState(modules)
  const before = structuredClone(state)
  for (const changes of [{ dueDate: '2026-02-30' }, { dueDate: '2026-11-03' }, { assigneeRole: 'parishioner' }, { title: 'Arbitrary text' }, { status: 'completed' }]) {
    rejects(() => run(state, 'people.createFamily', { ...registration, welcomeTask: { ...reminder, ...changes } }), 400)
  }
  rejects(() => run(state, 'people.welcomeHousehold', { personId: 'p043', householdId: 'h043', welcomeTask: reminder }), 409)
  assert.deepEqual(state, before)
})

test('staff can reassign, reschedule, finish and reopen with optimistic version checks', () => {
  const first = run(createState(modules), 'people.welcomeHousehold', { ...existing, welcomeTask: reminder })
  const update = (state: ChmsState, action: string, version: number, plan?: Record<string, string>) =>
    run(state, 'people.updateWelcomeTask', { householdId: 'h009', version, action, plan }, action + version)
  const next = update(first.state, 'reschedule', 1, { ...reminder, dueDate: daysAfter(DEMO_DATE, 7), assigneeRole: 'administrator' })
  assert.equal(next.state.collections.households[8].welcomeTask.dueDate, '2026-11-11')
  assert.equal(next.state.collections.households[8].welcomeTask.assigneeRole, 'administrator')
  rejects(() => update(next.state, 'complete', 1), 409)
  rejects(() => update(next.state, 'reopen', 2), 409)
  const done = update(next.state, 'complete', 2)
  assert.equal(done.state.collections.households[8].welcomeTask.status, 'completed')
  assert.equal(update(done.state, 'reopen', 3).state.collections.households[8].welcomeTask.status, 'open')
  rejects(() => run(next.state, 'people.updateWelcomeTask', { householdId: 'h009', version: 2, action: 'complete' }, 'attempt', demoContext('operations')), 403)
})

test('a move or change to deceased status retires pending outreach', () => {
  const first = run(createState(modules), 'people.welcomeHousehold', { personId: 'p011', householdId: 'h011', welcomeTask: reminder })
  for (const change of [{ householdId: 'h012' }, { status: 'deceased', deceasedDate: DEMO_DATE }]) {
    const { state } = run(first.state, 'people.savePerson', { id: 'p011', ...change })
    assert.equal(state.collections.households[10].welcomeTask.status, 'cancelled')
  }
})

test('approved intake links the actual family, closes the workflow and schedules follow-up atomically', () => {
  const source = createState(modules)
  const intake = { ...existing, submissionId: 'sub0001', expectedHistoryLength: 2, welcomeTask: reminder, members: [child], completionNotes: 'Your family registration is complete.' }
  rejects(() => run(source, 'people.welcomeHousehold', intake), 409)
  assert.equal(source.collections.people.length, 300)
  const review = run(source, 'workflows.review', { id: intake.submissionId, expectedHistoryLength: 1, decision: 'approve', reason: 'Confirmed by staff' })
  rejects(() => run(review.state, 'people.welcomeHousehold', { ...intake, completionNotes: '' }), 400)
  rejects(() => run(review.state, 'people.welcomeHousehold', { ...intake, personId: 'p129' }), 409)
  assert.equal(review.state.collections.people.length, 300)
  assert.ok(!review.state.collections.households[8].welcomeTask)
  const { state } = run(review.state, 'people.welcomeHousehold', intake)
  const result = state.collections.submissions[0]
  assert.equal(result.status, 'completed')
  assert.equal(result.relatedRecordId, 'p009')
  assert.equal(result.relatedCollection, 'people')
  assert.equal(state.collections.workflowRuns[0].history.at(-1).notes, intake.completionNotes)
  assert.equal(state.collections.people.length, 301)
  assert.equal(state.collections.households[8].welcomeTask.title, reminder.title)
  assert.equal(state.collections.notifications.length, 0)
  // The original completion route also validates and links the canonical target.
  const legacy = run(review.state, 'workflows.complete', { id: intake.submissionId, expectedHistoryLength: 2, notes: intake.completionNotes })
  assert.equal(legacy.state.collections.submissions[0].relatedRecordId, 'p009')
  assert.ok(!projectState(review.state, modules, demoContext('operations')).collections.submissions.some(r => r.id === intake.submissionId))
})

test('missing ages keep visitors and children out of prospective donor and directory views without breaking real donor links', () => {
  const { state, result } = run(createState(modules), 'people.createFamily', {
    householdName: 'Welcome household', firstName: 'Anna', lastName: 'Bell', status: 'visitor', email: 'anna@example.invalid',
    members: [
      { firstName: 'Alex', lastName: 'Bell', kind: 'child', status: 'visitor', phone: '202-555-0500' },
      { firstName: 'Philip', lastName: 'Bell', kind: 'extended_family', status: 'active', directoryVisible: true, directoryContactVisible: true, email: 'philip@example.invalid' },
    ],
  })
  const [, contactId, childId, relativeId] = result.ids!
  const treasury = () => projectState(state, modules, demoContext('treasurer')).collections.people
  assert.ok(!treasury().some(row => [contactId, childId, relativeId].includes(row.id)))
  assert.ok(!projectState(state, modules, demoContext('parishioner')).collections.people.some(row => row.id === relativeId))
  for (const key of ['contributions', 'pledges', 'recurringGifts'] as const) {
    state.collections[key].push(makeRow('linked', { personId: contactId }))
    const donor = treasury().find(row => row.id === contactId)!
    assert.equal(donor.projection, 'donor_contact')
    assert.equal(donor.email, 'anna@example.invalid')
    assert.ok(!('birthDate' in donor) && !('staffNotes' in donor))
    assert.ok(!treasury().some(row => row.id === childId))
    state.collections[key].pop()
  }
  const adult = state.collections.people.find(row => row.id === contactId)!
  for (const birthDate of ['2008-11-05', '2000-02-31', 'unknown']) {
    adult.birthDate = birthDate
    assert.ok(!treasury().some(row => row.id === contactId))
  }
  adult.birthDate = '2008-11-04'
  assert.equal(treasury().find(row => row.id === contactId)?.projection, 'donor_contact')
})

test('My Parish keeps prior household requests out of the new home for members and staff', () => {
  const services = [...modules, orthodoxModule]
  for (const viewer of [demoContext('parishioner'), staff]) {
    const state = createState(services)
    const record = {
      personId: 'p011', householdId: 'h011', requestedBy: viewer.actorId, requesterActorId: viewer.actorId,
      requesterPersonId: viewer.personId, formType: 'new-member', status: 'submitted',
    }
    for (const key of ['worshipRequests', 'corrections', 'submissions'] as const) {
      state.collections[key].push(makeRow('previous', record))
      if (key !== 'corrections') state.collections[key].push(makeRow('current', { ...record, householdId: viewer.householdId }))
    }
    const moved = run(state, 'people.savePerson', { id: 'p011', householdId: viewer.householdId }).state
    // The new household must submit its own request after the move.
    moved.collections.corrections.push(makeRow('current',{...record,householdId:viewer.householdId}))
    const projected = projectState(moved, services, viewer)
    // Staff have access in their work queues. The personal view is still scoped to the current household.
    for (const key of ['worshipRequests', 'corrections', 'submissions'] as const) {
      assert.equal(projected.collections[key].some(row => row.id === 'previous'), viewer === staff, key)
    }
    const summary = portalSummary(projected, viewer)
    assert.ok(summary.family.some(row => row.id === 'p011'))
    for (const items of [summary.requests, summary.corrections, summary.submissions]) {
      assert.ok(items.some(row => row.id === 'current'))
      assert.ok(!items.some(row => row.id === 'previous'))
    }
  }
})

test('a family reply after approval blocks a stale registration and all household changes', () => {
  const id = 'sub0001'
  const submitted = createState(modules)
  const approved = run(submitted, 'workflows.review', { id, expectedHistoryLength: 1, decision: 'approve', reason: 'Ready to register.' }).state
  const state = run(approved, 'workflows.note', { id, notes: 'Update from the family' }, 'late', demoContext('parishioner')).state
  const payload = { ...existing, submissionId: id, members: [child], welcomeTask: reminder, completionNotes: 'Registration complete.' }
  const before = structuredClone(state)
  rejects(() => run(state, 'people.welcomeHousehold', payload), 400)
  rejects(() => run(state, 'people.welcomeHousehold', { ...payload, expectedHistoryLength: 2 }), 409)
  assert.deepEqual(state, before)
  const result = run(state, 'people.welcomeHousehold', { ...payload, expectedHistoryLength: 3 }).state
  assert.equal(result.collections.submissions[0].status, 'completed')
  assert.equal(result.collections.people.length, 301)
})
