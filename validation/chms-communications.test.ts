import test from 'node:test'
import assert from 'node:assert/strict'
import { applyCommand, ChmsError, createState, demoContext, DEMO_NOW, makeRow, projectState } from '../src/chms/core'
import type { ChmsContext, ChmsState } from '../src/chms/core'
import { communicationsHistoryCsv, communicationsModule, omCommunicationServiceAdapter } from '../src/chms/modules/communications'

const modules = [communicationsModule]
function fixture(): ChmsState {
  const state = createState([])
  state.collections.households = ['h002', 'h004', 'h006', 'h009', 'h010'].map(id => makeRow(id, { name: id, status: 'active', memberIds: [] }))
  state.collections.people = [
    makeRow('p002', { firstName: 'Admin', lastName: 'Example', householdId: 'h002', status: 'active', tags: ['Volunteer'], email: 'admin@example.invalid', phone: '202-555-0101', emailConsent: true, smsConsent: true }),
    makeRow('p004', { firstName: 'Opted', lastName: 'Out', householdId: 'h004', status: 'active', tags: ['Volunteer'], email: 'out@example.invalid', phone: '202-555-0104', emailConsent: false, smsConsent: false }),
    makeRow('p006', { firstName: 'Leader', lastName: 'Example', householdId: 'h006', status: 'active', tags: ['Choir'], email: 'leader@example.invalid', phone: '202-555-0106', emailConsent: true, smsConsent: false }),
    makeRow('p009', { firstName: 'Member', lastName: 'Example', householdId: 'h009', status: 'active', tags: ['Choir'], email: 'member@example.invalid', phone: '202-555-0109', emailConsent: true, smsConsent: true }),
    makeRow('p010', { firstName: 'Other', lastName: 'Household', householdId: 'h010', status: 'visitor', tags: ['Visitor'], email: 'other@example.invalid', phone: '202-555-0110', emailConsent: true, smsConsent: true }),
    makeRow('p011', { firstName: 'Inactive', householdId: 'h010', status: 'inactive', tags: ['Choir'], email: 'inactive@example.invalid', phone: '202-555-0111', emailConsent: true, smsConsent: true }),
    makeRow('p012', { firstName: 'Deceased', householdId: 'h010', status: 'deceased', tags: ['Choir'], email: 'deceased@example.invalid', phone: '202-555-0112', emailConsent: true, smsConsent: true }),
    makeRow('p013', { firstName: 'Transferred', householdId: 'h010', status: 'transferred', tags: ['Choir'], email: 'transferred@example.invalid', phone: '202-555-0113', emailConsent: true, smsConsent: true }),
    makeRow('p014', { firstName: 'No contact', householdId: 'h010', status: 'catechumen', tags: ['Catechumen'], email: '', phone: '', emailConsent: true, smsConsent: true }),
  ]
  state.collections.ministries = [makeRow('m001', { name: 'Choir', status: 'active', leaderPersonId: 'p006' }), makeRow('m002', { name: 'Hospitality', status: 'active', leaderPersonId: 'p010' })]
  state.collections.volunteers = [makeRow('v001', { ministryId: 'm001', personId: 'p004', status: 'active' }), makeRow('v002', { ministryId: 'm001', personId: 'p010', status: 'inactive' }), makeRow('v003', { ministryId: 'm001', personId: 'p006', status: 'active' }), makeRow('v004', { ministryId: 'm001', personId: 'p009', status: 'active' }), makeRow('v005', { ministryId: 'm002', personId: 'p010', status: 'active' })]
  return state
}
let sequence = 0
function execute(state: ChmsState, action: string, payload: Record<string, any> = {}, context = demoContext(), id = `test-${++sequence}`) {
  return applyCommand(state, modules, context, action, payload, id)
}
function compose(state: ChmsState, changes: Record<string, any> = {}, context = demoContext()) {
  return execute(state, 'communications.compose', { title: 'Fictional update', body: 'A plain text fictional message', channel: 'email', audienceKind: 'all', audienceId: '', sendAt: '', ...changes }, context)
}
function errorStatus(fn: () => unknown, status: number) {
  assert.throws(fn, error => error instanceof ChmsError && error.status === status)
}
function send(state: ChmsState, id: string, context = demoContext()) {
  const {channel,audienceKind,audienceId} = state.collections.messages.find(row => row.id === id)!
  const preview = execute(state,'communications.preview',{channel,audienceKind,audienceId},context)
  return execute(preview.state,'communications.send',{id,reviewId:preview.result.reviewId},context)
}
function processDue(state: ChmsState) {
  const preview = execute(state,'communications.previewDue')
  return execute(preview.state,'communications.deliverDue',{reviewId:preview.result.reviewId})
}

test('module owns only its declared collections; seed is fresh and SIMULATED', () => {
  assert.deepEqual(communicationsModule.collections, ['messages', 'templates', 'deliveries', 'notifications'])
  const one = communicationsModule.seed(), two = communicationsModule.seed()
  one.messages![0].title = 'mutated'
  assert.notEqual(one.messages![0].title, two.messages![0].title)
  assert.equal(two.deliveries![0].messageId, 'msg002')
  assert.equal(two.deliveries![0].tenantId, '1')
  assert.equal(two.deliveries![0].mode, 'SIMULATED')
  assert.equal(omCommunicationServiceAdapter.connected, false)
})
test('compose creates persistent drafts with validated fields and no deliveries', () => {
  const source = fixture(), created = compose(source)
  assert.equal(created.result.record!.status, 'draft')
  assert.equal(created.state.collections.messages.length, 1)
  assert.equal(created.state.collections.deliveries.length, 0)
  assert.equal(source.collections.messages.length, 0)
  assert.equal(created.state.audit[0].action, 'communications.compose')
  assert.equal(created.result.record!.mode, 'SIMULATED')
  errorStatus(() => compose(source, { title: '' }), 400)
  errorStatus(() => compose(source, { body: '' }), 400)
  errorStatus(() => compose(source, { body: 'a'.repeat(12001) }), 400)
  errorStatus(() => compose(source, { channel: 'real-email' }), 400)
  errorStatus(() => compose(source, { audienceKind: 'arbitrary' }), 400)
})
test('email and newsletter send exclude opted-out, absent-contact, and noncontactable people', () => {
  for (const channel of ['email', 'newsletter']) {
    const created = compose(fixture(), { channel }), delivered = send(created.state, created.result.record!.id)
    assert.deepEqual(delivered.state.collections.deliveries.map(row => row.personId).sort(), ['p002', 'p006', 'p009', 'p010'])
    assert.equal(delivered.state.collections.notifications.length, 4)
    assert.equal(delivered.result.record!.excludedCount, 5)
    assert.match(delivered.result.message, /SIMULATED/)
    assert.ok(delivered.state.collections.deliveries.every(row => row.tenantId === '1' && row.messageId === created.result.record!.id && row.mode === 'SIMULATED'))
    assert.ok(delivered.state.collections.deliveries.every(row => !('email' in row) && !('phone' in row) && !('address' in row)))
  }
})
test('SMS uses SMS consent rather than email consent', () => {
  const created = compose(fixture(), { channel: 'sms' }), delivered = send(created.state, created.result.record!.id)
  assert.deepEqual(delivered.state.collections.deliveries.map(row => row.personId).sort(), ['p002', 'p009', 'p010'])
})
test('in-app announcement does not use email or SMS transports and still excludes invalid status', () => {
  const created = compose(fixture(), { channel: 'announcement' }), delivered = send(created.state, created.result.record!.id)
  assert.deepEqual(delivered.state.collections.deliveries.map(row => row.personId).sort(), ['p002', 'p004', 'p006', 'p009', 'p010', 'p014'])
})
test('consent is rechecked between compose/preview and execution', () => {
  const created = compose(fixture(), { audienceKind: 'person', audienceId: 'p009' })
  const preview = execute(created.state, 'communications.preview', { channel: 'email', audienceKind: 'person', audienceId: 'p009' })
  assert.equal(preview.result.eligibleCount, 1)
  preview.state.collections.people.find(row => row.id === 'p009')!.emailConsent = false
  errorStatus(() => execute(preview.state,'communications.send',{id:created.result.record!.id,reviewId:preview.result.reviewId}), 409)
  assert.equal(preview.state.collections.messages[0].status, 'draft')
  assert.equal(preview.state.collections.deliveries.length, 0)
})
test('command receipt retry and repeated send with a new receipt never duplicate deliveries', () => {
  const source = fixture(), payload = { title: 'Idempotent', body: 'Test', channel: 'direct', audienceKind: 'person', audienceId: 'p009', sendAt: '' }
  const created = execute(source, 'communications.compose', payload, demoContext(), 'compose-same')
  const retry = execute(created.state, 'communications.compose', payload, demoContext(), 'compose-same')
  assert.equal(retry.state.revision, created.state.revision)
  assert.equal(retry.state.collections.messages.length, 1)
  const preview = execute(created.state,'communications.preview',{ channel:'direct', audienceKind:'person', audienceId:'p009' })
  const confirm = {id:created.result.record!.id,reviewId:preview.result.reviewId}
  const sent = execute(preview.state,'communications.send',confirm,demoContext(),'send-same')
  const sentRetry = execute(sent.state,'communications.send',confirm,demoContext(),'send-same')
  assert.equal(sentRetry.state.revision, sent.state.revision)
  const another = send(sentRetry.state, created.result.record!.id)
  assert.equal(another.state.collections.deliveries.length, 1)
  assert.equal(another.state.collections.notifications.length, 1)
  assert.equal(another.result.deliveredCount, 0)
  errorStatus(() => execute(created.state, 'communications.compose', { ...payload, title: 'changed' }, demoContext(), 'compose-same'), 409)
})
test('pre-existing message/person/channel tuple is not redelivered', () => {
  const created = compose(fixture(), { channel: 'direct', audienceKind: 'person', audienceId: 'p009' })
  created.state.collections.deliveries.push(makeRow('partial-delivery', { messageId: created.result.record!.id, personId: 'p009', channel: 'direct', mode: 'SIMULATED', status: 'simulated' }))
  const sent = send(created.state, created.result.record!.id)
  assert.equal(sent.state.collections.deliveries.length, 1)
  assert.equal(sent.result.deliveredCount, 0)
})
test('schedule has strict dates/timezones, rejects new past schedules, and cannot send future items', () => {
  const source = fixture()
  for (const sendAt of ['2026-02-30T15:00:00Z', '2026-11-05T24:00:00Z', '2026-11-05T15:00', 'not-a-date', '2026-11-05T15:00:00+05:99', '2026-11-03T15:00:00Z']) errorStatus(() => compose(source, { sendAt }), 400)
  const created = compose(source, { sendAt: '2026-11-05T10:00:00-05:00' })
  assert.equal(created.result.record!.sendAt, '2026-11-05T15:00:00.000Z')
  assert.equal(created.result.record!.status, 'scheduled')
  errorStatus(() => send(created.state, created.result.record!.id), 409)
  assert.equal(processDue(created.state).result.deliveredCount, 0)
})
test('due queue processes due records once, leaves future and blocked records scheduled', () => {
  let current = fixture()
  for (const input of [{ audienceId: 'p009', sendAt: DEMO_NOW }, { audienceId: 'p004', sendAt: DEMO_NOW }, { audienceId: 'p010', sendAt: '2026-11-05T15:00:00Z' }]) current = compose(current, { audienceKind: 'person', ...input }).state
  const result = processDue(current)
  assert.equal(result.result.ids!.length, 1)
  assert.equal(result.result.failures.length, 1)
  assert.equal(result.state.collections.messages.filter(row => row.status === 'scheduled').length, 2)
  const retry = processDue(result.state)
  assert.equal(retry.state.collections.deliveries.length, 1)
  assert.equal(retry.result.deliveredCount, 0)
})
test('all segment kinds resolve shared tenant references and return computed previews', () => {
  const source = fixture()
  const previews = [{ audienceKind: 'household', audienceId: 'h010', eligible: 1 }, { audienceKind: 'tag', audienceId: 'Choir', eligible: 2 }, { audienceKind: 'status', audienceId: 'visitor', eligible: 1 }, { audienceKind: 'ministry', audienceId: 'm001', eligible: 2 }]
  for (const item of previews) {
    const result = execute(source, 'communications.preview', { channel: 'email', ...item })
    assert.equal(result.result.eligibleCount, item.eligible)
    assert.ok(result.result.recipients.every((row: any) => !('email' in row) && !('phone' in row)))
  }
  for (const input of [{ audienceKind: 'household', audienceId: 'missing' }, { audienceKind: 'tag', audienceId: 'missing' }, { audienceKind: 'ministry', audienceId: 'missing' }, { audienceKind: 'person', audienceId: 'missing' }]) errorStatus(() => compose(source, input), 404)
  errorStatus(() => compose(source, { audienceKind: 'status', audienceId: 'deceased' }), 400)
  errorStatus(() => compose(source, { audienceKind: 'person', audienceId: 'p012' }), 409)
  errorStatus(() => compose(source, { channel: 'direct', audienceKind: 'all' }), 400)
  errorStatus(() => compose(source, { channel: 'ministry_announcement', audienceKind: 'all' }), 400)
  errorStatus(() => compose(source, { audienceKind: 'all', audienceId: 'p009' }), 400)
})
test('tenant mismatch is rejected even if command definitions are called directly', () => {
  const source = fixture(), foreign = { ...demoContext(), tenantId: '2' }
  errorStatus(() => compose(source, {}, foreign), 403)
  errorStatus(() => communicationsModule.commands['communications.compose'].run(source, foreign, { title: 'Title', body: 'Body', channel: 'email', audienceKind: 'all' }), 403)
  source.collections.people.push({ ...makeRow('foreign-person', { status: 'active', email: 'foreign@example.invalid', emailConsent: true }), tenantId: '2' })
  errorStatus(() => communicationsModule.commands['communications.compose'].run(source, demoContext(), { title: 'Title', body: 'Body', channel: 'email', audienceKind: 'person', audienceId: 'foreign-person' }), 404)
  assert.deepEqual(communicationsModule.project(source, foreign), { messages: [], templates: [], deliveries: [], notifications: [] })
})
test('non-manager roles cannot compose, preview, send, cancel, templates, or run due queue', () => {
  for (const role of ['parishioner', 'treasurer', 'council', 'maintenance', 'operations'] as const) {
    const context = demoContext(role)
    for (const action of ['communications.compose', 'communications.preview', 'communications.send', 'communications.cancel', 'communications.saveTemplate', 'communications.previewDue', 'communications.deliverDue']) {
      errorStatus(() => execute(fixture(), action, {}, context), 403)
      errorStatus(() => communicationsModule.commands[action].run(fixture(), context, {}), 403)
    }
  }
})
test('ministry leader is restricted to own m001 roster and owns ministry campaign mutations', () => {
  const context = demoContext('ministry_leader'), source = fixture()
  for (const input of [{ audienceKind: 'all', audienceId: '' }, { audienceKind: 'ministry', audienceId: 'm002' }, { audienceKind: 'person', audienceId: 'p010' }, { audienceKind: 'household', audienceId: 'h009' }, { audienceKind: 'tag', audienceId: 'Choir' }]) errorStatus(() => compose(source, input, context), 403)
  const created = compose(source, { channel: 'ministry_announcement', audienceKind: 'ministry', audienceId: 'm001' }, context)
  const sent = send(created.state, created.result.record!.id, context)
  assert.deepEqual(sent.state.collections.deliveries.map(row => row.personId).sort(), ['p004', 'p006', 'p009'])
  assert.equal(compose(source, { channel: 'direct', audienceKind: 'person', audienceId: 'p009' }, context).result.record!.ministryId, 'm001')
  const staff = compose(source, { audienceKind: 'ministry', audienceId: 'm001' })
  errorStatus(() => execute(staff.state,'communications.send',{id:staff.result.record!.id}, context), 403)
  errorStatus(() => compose(source, { audienceKind: 'ministry', audienceId: 'm001' }, { ...context, ministryId: 'm002' }), 403)
})
test('inactive or removed ministry roster cannot receive scheduled ministry campaigns', () => {
  const context = demoContext('ministry_leader'), created = compose(fixture(), { channel: 'direct', audienceKind: 'person', audienceId: 'p009', sendAt: DEMO_NOW }, context)
  created.state.collections.volunteers.find(row => row.personId === 'p009')!.status = 'inactive'
  errorStatus(() => execute(created.state,'communications.send',{id:created.result.record!.id}, context), 403)
  const ministryMessage = compose(fixture(), { channel: 'ministry_announcement', audienceKind: 'ministry', audienceId: 'm001' }, context)
  ministryMessage.state.collections.ministries[0].status = 'inactive'
  errorStatus(() => execute(ministryMessage.state,'communications.send',{id:ministryMessage.result.record!.id}, context), 409)
})
test('member projection exposes only sent public/addressed messages, own history, and no campaign fields', () => {
  let current = fixture()
  const publicCreated = compose(current, { channel: 'announcement' }); current = send(publicCreated.state, publicCreated.result.record!.id).state
  const addressedCreated = compose(current, { channel: 'direct', audienceKind: 'person', audienceId: 'p009' }); current = send(addressedCreated.state, addressedCreated.result.record!.id).state
  const otherCreated = compose(current, { channel: 'direct', audienceKind: 'person', audienceId: 'p010', title: 'Secret campaign' }); current = send(otherCreated.state, otherCreated.result.record!.id).state
  const draft = compose(current, { channel: 'announcement', title: 'Private draft' }); current = draft.state
  current.collections.messages[0].staffNotes = 'private'; current.collections.messages[0].recipientPersonIds = ['p010']
  current.collections.deliveries[0].address = 'private contact'
  current.collections.templates.push(makeRow('private-template', { name: 'Secret', body: 'private', status: 'active' }))
  const projected = projectState(current, modules, demoContext('parishioner'))
  assert.equal(projected.collections.messages.length, 2)
  assert.ok(projected.collections.messages.every(row => !('audienceId' in row) && !('audienceKind' in row) && !('ownerActorId' in row) && !('recipientPersonIds' in row) && !('recipientCount' in row) && !('staffNotes' in row)))
  assert.ok(projected.collections.deliveries.every(row => row.personId === 'p009' && !('address' in row)))
  assert.ok(projected.collections.notifications.every(row => row.personId === 'p009'))
  assert.equal(projected.collections.templates.length, 0)
  assert.equal(projected.collections.people.length, 0)
  const csv = communicationsHistoryCsv(projected.collections.deliveries)
  assert.ok(!csv.includes('p010'))
  assert.ok(!csv.includes('Secret campaign'))
})
test('targeted announcements are not made public just because they are announcements', () => {
  const created = compose(fixture(), { channel: 'announcement', audienceKind: 'person', audienceId: 'p010' }), sent = send(created.state, created.result.record!.id)
  assert.equal(communicationsModule.project(sent.state, demoContext('parishioner')).messages!.length, 0)
})
test('leader projection contains only own permitted campaigns and own or own-roster history', () => {
  const context = demoContext('ministry_leader')
  const staff = compose(fixture(), { audienceKind: 'person', audienceId: 'p010' }), staffSent = send(staff.state, staff.result.record!.id)
  const own = compose(staffSent.state, { channel: 'ministry_announcement', audienceKind: 'ministry', audienceId: 'm001' }, context), ownSent = send(own.state, own.result.record!.id, context)
  const projection = communicationsModule.project(ownSent.state, context)
  assert.equal(projection.messages!.length, 1)
  assert.ok(projection.deliveries!.every(row => row.messageId === own.result.record!.id))
  assert.ok(projection.notifications!.every(row => row.personId === 'p006'))
})
test('markRead is persistent, idempotent, and never permits another person history', () => {
  const created = compose(fixture(), { channel: 'direct', audienceKind: 'person', audienceId: 'p009' }), sent = send(created.state, created.result.record!.id), context = demoContext('parishioner')
  const read = execute(sent.state, 'communications.markRead', { id: sent.state.collections.notifications[0].id }, context)
  assert.equal(read.state.collections.notifications[0].status, 'read')
  assert.equal(read.state.collections.deliveries[0].readAt, DEMO_NOW)
  const readAgain = execute(read.state, 'communications.markRead', { id: created.result.record!.id }, context)
  assert.equal(readAgain.state.collections.notifications.length, 1)
  errorStatus(() => execute(sent.state, 'communications.markRead', { id: sent.state.collections.deliveries[0].id }), 403)
  errorStatus(() => execute(sent.state, 'communications.markRead', { id: 'missing' }, context), 404)
  const wrongIdentity = { ...context, householdId: 'h010' }
  errorStatus(() => execute(sent.state, 'communications.markRead', { id: sent.state.collections.notifications[0].id }, wrongIdentity), 403)
})
test('reading seeded public announcement creates at most one own read marker without recipient list exposure', () => {
  const source = fixture(); source.collections.messages = communicationsModule.seed().messages!
  const context = demoContext('parishioner'), once = execute(source, 'communications.markRead', { id: 'msg001' }, context), twice = execute(once.state, 'communications.markRead', { id: 'msg001' }, context)
  assert.equal(twice.state.collections.notifications.length, 1)
  assert.equal(twice.state.collections.notifications[0].personId, 'p009')
  assert.equal(twice.state.collections.notifications[0].status, 'read')
  assert.equal(twice.state.collections.deliveries.length, 0)
  errorStatus(() => execute(source, 'communications.markRead', { id: 'msg003' }, context), 403)
})
test('template persistence, permitted edits, and copies never send messages', () => {
  const source = fixture(), context = demoContext('ministry_leader')
  const saved = execute(source, 'communications.saveTemplate', { name: 'Choir', title: 'Rehearsal', body: 'Details', channel: 'ministry_announcement' }, context)
  assert.equal(saved.result.record!.scope, 'ministry')
  assert.equal(saved.result.record!.ministryId, 'm001')
  const edited = execute(saved.state, 'communications.saveTemplate', { id: saved.result.record!.id, name: 'Choir edited', title: 'Updated', body: 'Details', channel: 'ministry_announcement' }, context)
  assert.equal(edited.state.collections.templates[0].title, 'Updated')
  assert.equal(edited.state.collections.messages.length, 0)
  const parish = execute(saved.state, 'communications.saveTemplate', { name: 'Parish', title: 'Parish', body: 'Body', channel: 'announcement' })
  errorStatus(() => execute(parish.state, 'communications.saveTemplate', { id: parish.result.record!.id, name: 'Hijack', title: 'Title', body: 'Body', channel: 'announcement' }, context), 403)
  const memberProjection = communicationsModule.project(parish.state, demoContext('parishioner'))
  assert.equal(memberProjection.templates!.length, 0)
})
test('cancel stops scheduled delivery, is idempotent, and cannot recall sent records', () => {
  const created = compose(fixture(), { sendAt: DEMO_NOW }), cancelled = execute(created.state, 'communications.cancel', { id: created.result.record!.id })
  assert.equal(cancelled.result.record!.status, 'cancelled')
  errorStatus(() => send(cancelled.state, created.result.record!.id), 409)
  assert.equal(processDue(cancelled.state).result.deliveredCount, 0)
  assert.equal(execute(cancelled.state, 'communications.cancel', { id: created.result.record!.id }).state.collections.messages.length, 1)
  const other = compose(fixture()), delivered = send(other.state, other.result.record!.id)
  errorStatus(() => execute(delivered.state, 'communications.cancel', { id: other.result.record!.id }), 409)
})
test('CSV exports use projected data and neutralize spreadsheet formula injection', () => {
  const csv = communicationsHistoryCsv([makeRow('=bad', { messageId: '+bad', personId: '@bad', channel: 'email', mode: 'SIMULATED', status: 'simulated', deliveredAt: DEMO_NOW, readAt: '' })])
  assert.ok(csv.includes('"\'=bad"'))
  assert.ok(csv.includes('"\'+bad"'))
  assert.ok(csv.includes('"\'@bad"'))
})

test('revoked or forged ministry leadership cannot manage campaigns or see private templates', () => {
  const context = demoContext('ministry_leader')
  const saved = execute(fixture(), 'communications.saveTemplate', { name: 'Private choir template', title: 'Choir', body: 'Private rehearsal planning', channel: 'ministry_announcement' }, context)
  const drafted = compose(saved.state, { channel: 'ministry_announcement', audienceKind: 'ministry', audienceId: 'm001' }, context)
  drafted.state.collections.ministries[0].leaderPersonId = 'p010'
  errorStatus(() => execute(drafted.state,'communications.send',{id:drafted.result.record!.id}, context), 403)
  errorStatus(() => compose(drafted.state, { channel: 'ministry_announcement', audienceKind: 'ministry', audienceId: 'm001' }, context), 403)
  const projection = communicationsModule.project(drafted.state, context)
  assert.equal(projection.templates!.length, 0)
  assert.equal(projection.messages!.length, 0)
  assert.equal(projection.deliveries!.length, 0)
})
