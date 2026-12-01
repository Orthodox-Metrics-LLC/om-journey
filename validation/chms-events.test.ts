import test from 'node:test'
import assert from 'node:assert/strict'
import { applyCommand, createState, demoContext, makeRow, projectState, DEMO_NOW } from '../src/chms/core'
import type { ChmsContext, ChmsState } from '../src/chms/core'
import { eventsModule, eventsOperationsCatalog, eventsProjection, eventTotals, eventsCsv, eventsIcs, publicWebsiteExport } from '../src/chms/modules/events'

const admin = demoContext('administrator'), parish = demoContext('parishioner'), operations = demoContext('operations')
let sequence = 0
const pid = (n: number) => `p${String(n).padStart(3, '0')}`, hid = (n: number) => `h${String(n).padStart(3, '0')}`
function fixture(): ChmsState {
  const state = createState([eventsModule])
  // Isolated identities: no imported People seed, no runtime persistence and no IndexedDB.
  state.collections.people = Array.from({ length: 300 }, (_, i) => { const n = i + 1, h = n <= 120 ? n : n <= 240 ? n - 120 : n - 240; return makeRow(pid(n), { firstName: `Person ${n}`, lastName: 'Fixture', householdId: hid(h), status: 'active', email: `${n}@example.invalid`, phone: '202-555-0123', emailConsent: n % 2 === 1, smsConsent: false }) })
  state.collections.households = Array.from({ length: 120 }, (_, i) => makeRow(hid(i + 1), { name: `Fixture family ${i + 1}`, status: 'active', memberIds: [pid(i + 1), pid(i + 121), ...(i < 60 ? [pid(i + 241)] : [])] }))
  state.collections.ministries = [makeRow('m012', { name: 'Festival committee', status: 'active' })]
  state.collections.volunteers = [makeRow('v009', { personId: 'p009', ministryId: 'm012', status: 'active' })]
  state.collections.events = [makeRow('fixture-event', { title: 'Fixture gathering', description: 'Fixture only', start: '2026-11-04T14:00:00.000Z', end: '2026-11-04T17:00:00.000Z', facilityId: '102', assetIds: ['202'], vendorId: '', capacity: 3, visibility: 'public', type: 'community', recurrence: { frequency: 'none', interval: 1, until: '' }, seriesId: 'fixture-event', feeCents: 1500, status: 'published', invitedPersonIds: [], invitedHouseholdIds: [], ministryIds: [], allowedRoles: [], deliveryHistory: [], websiteAdapter: { mode: 'simulation', status: 'not_exported' } })]
  state.collections.registrations = []; state.collections.attendance = []
  state.collections.reservations = [makeRow('fixture-room', { eventId: 'fixture-event', facilityId: '102', assetId: '', start: '2026-11-04T14:00:00.000Z', end: '2026-11-04T17:00:00.000Z', status: 'active' }), makeRow('fixture-equipment', { eventId: 'fixture-event', facilityId: '', assetId: '202', start: '2026-11-04T14:00:00.000Z', end: '2026-11-04T17:00:00.000Z', status: 'active' })]
  return state
}
function execute(state: ChmsState, action: string, payload: Record<string, any>, context = admin, id = `events-test-${++sequence}`) { return applyCommand(state, [eventsModule], context, action, payload, id) }
function registration(state: ChmsState, personId: string, householdId = '', count = 1, context = admin) { return execute(state, 'events.register', { eventId: 'fixture-event', personId, householdId, count }, context) }
function newEvent(overrides: Record<string, any> = {}) { return { title: 'Created fixture', start: '2026-11-10T14:00:00Z', end: '2026-11-10T16:00:00Z', facilityId: '105', assetIds: ['209'], vendorId: '303', capacity: 20, visibility: 'public', type: 'community', recurrence: 'none', fee: '12.34', ...overrides } }
function rejects(fn: () => unknown, pattern: RegExp) { assert.throws(fn, pattern) }

test('exactly 25 stable seed events with past/upcoming dates and real original catalog links', () => {
  const seeded = createState([eventsModule]); assert.equal(seeded.collections.events.length, 25)
  assert.deepEqual(seeded.collections.events.map(e => e.id), Array.from({ length: 25 }, (_, i) => `e${String(i + 1).padStart(3, '0')}`))
  assert.equal(seeded.collections.events[0].title, 'Divine Liturgy'); assert.equal(seeded.collections.events[1].title, 'Parish festival')
  assert.equal(seeded.collections.events[0].facilityId, '101'); assert.deepEqual(seeded.collections.events[0].assetIds, ['201', '203', '211'])
  assert.equal(seeded.collections.events[1].facilityId, '102'); assert.deepEqual(seeded.collections.events[1].assetIds, ['202', '203', '210'])
  assert.ok(seeded.collections.events.some(e => e.end < DEMO_NOW)); assert.ok(seeded.collections.events.some(e => e.start > DEMO_NOW))
  for (const e of seeded.collections.events) { assert.ok(eventsOperationsCatalog.facilities.some(f => f.id === e.facilityId)); for (const id of e.assetIds) assert.ok(eventsOperationsCatalog.assets.some(a => a.id === id)); if (e.vendorId) assert.ok(eventsOperationsCatalog.vendors.some(v => v.id === e.vendorId)); assert.ok(eventTotals(seeded, e.id).occupied <= e.capacity) }
  assert.ok(Object.isFrozen(eventsOperationsCatalog)); assert.ok(Object.isFrozen(eventsOperationsCatalog.facilities[0]))
  const bookings = seeded.collections.reservations
  for (let i = 0; i < bookings.length; i++) for (let j = i + 1; j < bookings.length; j++) { const a = bookings[i], b = bookings[j]; assert.equal(Boolean(a.eventId !== b.eventId && a.start < b.end && b.start < a.end && (a.facilityId && a.facilityId === b.facilityId || a.assetId && a.assetId === b.assetId)), false, `Seed conflict ${a.id}/${b.id}`) }
})

test('create validates exact-money, roles, tenant, dates, resources, inactive vendors and recurrence', () => {
  const state = fixture(), created = execute(state, 'events.create', newEvent())
  assert.equal(created.result.record?.feeCents, 1234); assert.equal(created.result.record?.status, 'draft'); assert.equal(created.state.collections.reservations.length, 4); assert.equal(state.collections.events.length, 1)
  const invalid = [newEvent({ capacity: 0 }), newEvent({ capacity: 1.5 }), newEvent({ fee: '1.001' }), newEvent({ fee: '-1' }), newEvent({ start: '2026-02-30T14:00:00Z' }), newEvent({ start: '2026-11-10T25:00:00Z' }), newEvent({ end: '2026-11-10T13:00:00Z' }), newEvent({ start: '2026-11-10T14:00' }), newEvent({ facilityId: 'f001' }), newEvent({ assetIds: ['a001'] }), newEvent({ assetIds: ['209', '209'] }), newEvent({ vendorId: '308' }), newEvent({ recurrence: 'daily' }), newEvent({ visibility: 'secret' }), newEvent({ type: 'unknown' })]
  for (const payload of invalid) assert.throws(() => execute(state, 'events.create', payload))
  rejects(() => execute(state, 'events.create', newEvent(), parish), /parish role/)
  rejects(() => eventsModule.commands['events.create'].run(state, parish, newEvent()), /parish role/)
  rejects(() => eventsModule.commands['events.create'].run(state, { ...admin, tenantId: 'other' }, newEvent()), /Parish scope/)
})

test('facility and portable equipment overlap conflicts; adjacent bookings succeed and are atomic', () => {
  const state = fixture()
  rejects(() => execute(state, 'events.create', newEvent({ start: '2026-11-04T16:00:00Z', end: '2026-11-04T18:00:00Z', facilityId: '102', assetIds: [] })), /already reserved/)
  rejects(() => execute(state, 'events.create', newEvent({ start: '2026-11-04T16:00:00Z', end: '2026-11-04T18:00:00Z', facilityId: '101', assetIds: ['202'] })), /already reserved/)
  const adjacent = execute(state, 'events.create', newEvent({ start: '2026-11-04T17:00:00Z', end: '2026-11-04T19:00:00Z', facilityId: '102', assetIds: ['202'] }))
  assert.equal(adjacent.state.collections.events.length, 2); assert.equal(state.collections.events.length, 1)
})

test('publish opens registrations and website adapter strips private events and fields', () => {
  let state = execute(fixture(), 'events.create', newEvent({ visibility: 'private' })).state
  const event = state.collections.events[1]
  rejects(() => execute(state, 'events.register', { eventId: event.id, personId: 'p009', count: 1 }, parish), /invitation scope/)
  state = execute(state, 'events.publish', { id: event.id }).state
  assert.equal(state.collections.events[1].websiteAdapter.status, 'private_not_exported'); assert.equal(state.collections.events[1].websiteAdapter.payload, null)
  assert.equal(JSON.parse(publicWebsiteExport(state.collections.events)).events.some((e: any) => e.id === event.id), false)
  state.collections.events[1].visibility = 'public'; state = execute(state, 'events.publish', { id: event.id }).state
  const payload = state.collections.events[1].websiteAdapter.payload
  assert.equal(payload.fee, '12.34'); assert.equal(payload.invitedPersonIds, undefined); assert.equal(payload.vendorId, undefined)
})

test('individual/family registration enforces canonical household, eligibility, counts and duplicate attendees', () => {
  let state = fixture(); state.collections.events[0].capacity = 20
  rejects(() => registration(state, 'p010', 'h009', 1, parish), /must belong/)
  rejects(() => registration(state, 'p010', '', 1, parish), /family scope/)
  rejects(() => registration(state, 'p009', '', 2, parish), /household reference/)
  rejects(() => registration(state, 'p009', 'h009', 4, parish), /eligible members/)
  rejects(() => registration(state, 'p009', 'h009', 1, { ...parish, householdId: 'h010' }), /identity does not match/)
  state = registration(state, 'p009', 'h009', 3, parish).state
  assert.deepEqual(state.collections.registrations[0].participantIds, ['p009', 'p129', 'p249']); assert.equal(eventTotals(state).occupied, 3)
  rejects(() => registration(state, 'p129', '', 1, parish), /already has/)
  state.collections.people.find(p => p.id === 'p010')!.status = 'deceased'; rejects(() => registration(state, 'p010'), /not eligible/)
  state.collections.people.find(p => p.id === 'p011')!.tenantId = 'other'; rejects(() => registration(state, 'p011'), /unavailable/)
})

test('capacity counts actual seats, defers waitlist fees and promotes FIFO whole parties on cancellation', () => {
  let state = fixture(); let out = registration(state, 'p001', 'h001', 3); state = out.state; const first = out.result.record!.id
  out = registration(state, 'p002', 'h002', 2); state = out.state; const second = out.result.record!.id
  out = registration(state, 'p003'); state = out.state; const third = out.result.record!.id
  assert.deepEqual([eventTotals(state).occupied, eventTotals(state).waitlisted], [3, 3]); assert.equal(state.collections.registrations[1].paymentStatus, 'deferred')
  state = execute(state, 'events.cancelRegistration', { id: first }).state
  assert.deepEqual([eventTotals(state).occupied, eventTotals(state).waitlisted], [3, 0]); assert.deepEqual(state.collections.registrations.filter(r => r.status === 'confirmed').map(r => r.id), [second, third]); assert.equal(state.collections.registrations[1].paymentStatus, 'due')
  const repeat = execute(state, 'events.cancelRegistration', { id: first }); assert.equal(eventTotals(repeat.state).occupied, 3)
})

test('FIFO does not bypass a family that cannot fit; cancelled waitlisted party unlocks the queue', () => {
  let state = fixture(); state.collections.events[0].capacity = 2
  state = registration(state, 'p001').state
  const waitingFamily = registration(state, 'p002', 'h002', 2); state = waitingFamily.state
  state = registration(state, 'p003').state
  assert.deepEqual(state.collections.registrations.map(r => r.status), ['confirmed', 'waitlisted', 'waitlisted'])
  state = execute(state, 'events.cancelRegistration', { id: waitingFamily.result.record!.id }).state
  assert.deepEqual(state.collections.registrations.map(r => r.status), ['confirmed', 'cancelled', 'confirmed']); assert.equal(eventTotals(state).occupied, 2)
})

test('exact simulated fee links, idempotency, own-family refund and no finance mutations', () => {
  let state = fixture(); const registered = registration(state, 'p009', '', 1, parish); state = registered.state; const id = registered.result.record!.id
  rejects(() => execute(state, 'events.payRegistration', { registrationId: id, amount: '14.99' }, parish), /exactly match/)
  state = execute(state, 'events.payRegistration', { registrationId: id, amount: '15.00' }, parish, 'fee-idempotency').state
  assert.equal(state.collections.registrations[0].paymentReference, `SIM-${id}`); assert.equal(eventTotals(state).paidCents, 1500)
  const replay = execute(state, 'events.payRegistration', { registrationId: id, amount: '15.00' }, parish, 'fee-idempotency'); assert.equal(replay.state, state)
  assert.equal(state.collections.financialEntries.length, 0); assert.equal(state.collections.contributions.length, 0)
  const cancelled = execute(state, 'events.cancelRegistration', { id }, parish); state = cancelled.state
  assert.equal(state.collections.registrations[0].paymentStatus, 'refunded_simulated'); assert.equal(eventTotals(state).refundedCents, 1500); assert.equal(cancelled.result.promotedIds, undefined)
  rejects(() => execute(state, 'events.payRegistration', { registrationId: id }, parish), /payable/)
})

test('cancellation and payment deny other-family IDs even with known registration IDs', () => {
  const out = registration(fixture(), 'p001'), state = out.state, id = out.result.record!.id
  rejects(() => execute(state, 'events.cancelRegistration', { id }, parish), /family scope/)
  rejects(() => execute(state, 'events.payRegistration', { registrationId: id }, parish), /family scope/)
})

test('check-in is staff-only, attendance is linked and repeated check-in does not double-count', () => {
  const out = registration(fixture(), 'p009', 'h009', 3, parish); let state = out.state; const id = out.result.record!.id
  rejects(() => execute(state, 'events.checkIn', { registrationId: id }, parish), /parish role/)
  state = execute(state, 'events.checkIn', { registrationId: id }, operations).state
  assert.equal(eventTotals(state).occupied, 3); assert.equal(eventTotals(state).checkedIn, 3); assert.equal(state.collections.attendance[0].registrationId, id)
  state = execute(state, 'events.checkIn', { registrationId: id }, operations).state; assert.equal(state.collections.attendance.length, 1)
  rejects(() => execute(state, 'events.cancelRegistration', { id }, parish), /Attended/)
  const wait = registration(state, 'p010'); rejects(() => execute(wait.state, 'events.checkIn', { registrationId: wait.result.record!.id }), /Only confirmed/)
})

test('check-in timing and closed event registration transitions are validated', () => {
  let state = fixture(); state.collections.events[0].start = '2026-11-10T14:00:00Z'; state.collections.events[0].end = '2026-11-10T16:00:00Z'
  const out = registration(state, 'p009', '', 1, parish); state = out.state
  rejects(() => execute(state, 'events.checkIn', { registrationId: out.result.record!.id }), /two hours/)
  state.collections.events[0].end = '2026-11-03T17:00:00Z'; rejects(() => registration(state, 'p010'), /closed/)
})

test('private invitations apply in command and projection, including each family participant', () => {
  let state = fixture(); state.collections.events[0].visibility = 'private'
  assert.equal(eventsProjection(state, parish).events!.length, 0); rejects(() => registration(state, 'p009', '', 1, parish), /invitation scope/)
  state = execute(state, 'events.invite', { eventId: 'fixture-event', personIds: ['p009'], channel: 'in_app' }).state
  assert.equal(eventsProjection(state, parish).events!.length, 1); rejects(() => registration(state, 'p009', 'h009', 3, parish), /Every family attendee/)
  state = execute(state, 'events.invite', { eventId: 'fixture-event', householdIds: ['h009'], channel: 'email' }).state
  state = registration(state, 'p009', 'h009', 3, parish).state; assert.equal(eventTotals(state).occupied, 3)
  const e = eventsProjection(state, parish).events![0]; for (const field of ['invitedPersonIds', 'invitedHouseholdIds', 'deliveryHistory', 'vendorId', 'websiteAdapter', 'finances']) assert.equal(Object.hasOwn(e, field), false, field)
})

test('private role and ministry scopes are enforced; draft public events remain hidden', () => {
  const state = fixture(), event = state.collections.events[0]; event.visibility = 'private'; event.allowedRoles = ['council']
  assert.equal(eventsProjection(state, demoContext('council')).events!.length, 1); assert.equal(eventsProjection(state, parish).events!.length, 0)
  event.allowedRoles = []; event.ministryIds = ['m012']; assert.equal(eventsProjection(state, parish).events!.length, 1)
  state.collections.volunteers[0].status = 'inactive'; assert.equal(eventsProjection(state, parish).events!.length, 0)
  event.visibility = 'public'; event.status = 'draft'; assert.equal(eventsProjection(state, parish).events!.length, 0)
})

test('projection owns four collections, hides all other-family details and removes unknown private fields', () => {
  let state = fixture(); state.collections.events[0].capacity = 20; state = registration(state, 'p001').state; state = registration(state, 'p009', '', 1, parish).state
  state.collections.events[0].secretPastoralField = 'secret'; state.collections.registrations[1].secret = 'secret'; state.collections.registrations[1].paymentCard = 'not-a-card'
  const own = eventsProjection(state, parish), projected = projectState(state, [eventsModule], parish)
  assert.deepEqual(Object.keys(own).sort(), ['attendance', 'events', 'registrations', 'reservations']); assert.equal(own.registrations!.length, 1); assert.equal(own.registrations![0].personId, 'p009'); assert.equal(own.reservations!.length, 0)
  assert.equal(own.events![0].occupied, 2); assert.equal(own.events![0].secretPastoralField, undefined); assert.equal(own.registrations![0].secret, undefined); assert.equal(own.registrations![0].paymentCard, undefined)
  assert.equal(projected.receipts && Object.keys(projected.receipts).length, 0)
  rejects(() => eventsProjection(state, { ...parish, tenantId: 'other' }), /Parish scope/)
})

test('reservation validates resources, event containment and idempotent duplicates', () => {
  const state = fixture(), payload = { eventId: 'fixture-event', facilityId: '', assetId: '203', start: '2026-11-04T14:00:00Z', end: '2026-11-04T16:00:00Z' }
  const first = execute(state, 'events.reserve', payload), again = execute(first.state, 'events.reserve', payload)
  assert.equal(first.state.collections.reservations.length, again.state.collections.reservations.length)
  rejects(() => execute(state, 'events.reserve', { ...payload, assetId: '' }), /Choose a facility/)
  rejects(() => execute(state, 'events.reserve', { ...payload, start: '2026-11-04T13:00:00Z' }), /within the event/)
  rejects(() => execute(state, 'events.reserve', { ...payload, assetId: 'no-equipment' }), /unavailable/)
  rejects(() => execute(state, 'events.reserve', payload, parish), /parish role/)
})

test('invitation/reminder simulations respect channel consent and never create messages or live sends', () => {
  let state = fixture(); state.collections.events[0].capacity = 20
  state = registration(state, 'p001').state; state = registration(state, 'p002').state
  const out = execute(state, 'events.remind', { eventId: 'fixture-event', channel: 'email' }); state = out.state
  assert.equal(out.result.simulated, true); assert.deepEqual(state.collections.events[0].deliveryHistory.map((r: any) => r.status), ['simulated', 'skipped_no_consent'])
  assert.equal(state.collections.messages.length, 0); assert.equal(state.collections.deliveries.length, 0)
  rejects(() => execute(state, 'events.invite', { eventId: 'fixture-event', personIds: ['p999'] }), /unavailable/)
  rejects(() => execute(state, 'events.invite', { eventId: 'fixture-event', householdIds: ['h999'] }), /unavailable/)
  rejects(() => execute(state, 'events.remind', { eventId: 'fixture-event', channel: 'fax' }), /Choose in-app/)
  rejects(() => execute(state, 'events.remind', { eventId: 'fixture-event' }, parish), /parish role/)
})

test('weekly recurring occurrence gets independent IDs, reservations, no copied registrations and no duplicate', () => {
  let state = fixture(); state.collections.events[0].recurrence = { frequency: 'weekly', interval: 1, until: '2026-12-01' }
  const out = execute(state, 'events.scheduleNext', { id: 'fixture-event' }); state = out.state
  assert.equal(out.result.record!.start, '2026-11-11T14:00:00.000Z'); assert.equal(out.result.record!.status, 'draft'); assert.equal(out.result.record!.seriesId, 'fixture-event'); assert.equal(state.collections.reservations.length, 4); assert.equal(state.collections.registrations.length, 0)
  rejects(() => execute(state, 'events.scheduleNext', { id: 'fixture-event' }), /already exists/)
  state = execute(state, 'events.publish', { id: out.result.record!.id }).state
  assert.equal(state.collections.events[1].status, 'published')
  state.collections.events[1].recurrence.until = '2026-11-12'; rejects(() => execute(state, 'events.scheduleNext', { id: state.collections.events[1].id }), /end date/)
})

test('monthly recurrence refuses invalid rollover dates and recurring conflicts', () => {
  const state = fixture(), e = state.collections.events[0]; e.start = '2026-01-31T14:00:00Z'; e.end = '2026-01-31T16:00:00Z'; e.recurrence = { frequency: 'monthly', interval: 1, until: '' }
  rejects(() => execute(state, 'events.scheduleNext', { id: e.id }), /does not contain this day/)
  e.start = '2026-10-28T14:00:00.000Z'; e.end = '2026-10-28T16:00:00.000Z'; e.recurrence.frequency = 'weekly'
  state.collections.events.push(makeRow('conflicting-event', { ...e, seriesId: 'other-series', start: '2026-11-04T14:00:00.000Z', end: '2026-11-04T16:00:00.000Z' }))
  state.collections.reservations[0].eventId = 'conflicting-event'
  rejects(() => execute(state, 'events.scheduleNext', { id: e.id }), /already reserved/)
})

test('computed CSV, ICS and public website exports use only projected input with safe Unicode folding', () => {
  const state = fixture(); const event = state.collections.events[0]; event.title = '=Formula, "parish"'; event.description = 'Ω'.repeat(100)
  const projected = eventsProjection(state, parish).events!, csv = eventsCsv(projected), ics = eventsIcs(projected), website = JSON.parse(publicWebsiteExport(projected))
  assert.match(csv, /'=Formula/); assert.match(csv, /""parish""/); assert.match(ics, /BEGIN:VCALENDAR/); assert.match(ics, /DTSTART:20261104T140000Z/)
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line, 'utf8') <= 75)
  assert.equal(website.events.length, 1); assert.equal(website.events[0].fee, '15.00'); assert.equal(website.events[0].invitedPersonIds, undefined)
  event.visibility = 'private'; assert.equal(JSON.parse(publicWebsiteExport(state.collections.events)).events.length, 0)
})

test('command idempotency records audit once and rejects mismatched replay', () => {
  const state = fixture(), payload = newEvent(); const first = execute(state, 'events.create', payload, admin, 'create-replay'), replay = execute(first.state, 'events.create', payload, admin, 'create-replay')
  assert.equal(replay.state, first.state); assert.equal(replay.state.audit.length, 1); assert.equal(replay.state.revision, 2)
  rejects(() => execute(first.state, 'events.create', { ...payload, title: 'Changed' }, admin, 'create-replay'), /already used/)
})

test('private audience editor validates role/ministry references and inactive ministry does not grant access', () => {
  let state = fixture(); state.collections.events[0].visibility = 'private'
  state = execute(state, 'events.setScope', { eventId: 'fixture-event', allowedRoles: ['council'], ministryIds: ['m012'] }).state
  assert.equal(eventsProjection(state, parish).events!.length, 1); assert.equal(eventsProjection(state, demoContext('council')).events!.length, 1)
  rejects(() => execute(state, 'events.setScope', { eventId: 'fixture-event', allowedRoles: ['superuser'] }), /valid parish roles/)
  rejects(() => execute(state, 'events.setScope', { eventId: 'fixture-event', ministryIds: ['m999'] }), /unavailable/)
  rejects(() => execute(state, 'events.setScope', { eventId: 'fixture-event' }, parish), /parish role/)
  state.collections.ministries[0].status = 'inactive'; assert.equal(eventsProjection(state, parish).events!.length, 0)
  rejects(() => execute(state, 'events.setScope', { eventId: 'fixture-event', ministryIds: ['m012'] }), /active ministries/)
  state.collections.events[0].visibility = 'public'; rejects(() => execute(state, 'events.setScope', { eventId: 'fixture-event' }), /only to private/)
})

test('foreign tenant rows do not contribute to projected occupancy or attendance totals', () => {
  const state = registration(fixture(), 'p009', '', 1, parish).state
  const foreignRegistration = makeRow('foreign-registration', { eventId: 'fixture-event', personId: 'p001', count: 100, status: 'confirmed', feeCents: 10000, paymentStatus: 'paid_simulated' }); foreignRegistration.tenantId = 'foreign'
  const foreignAttendance = makeRow('foreign-attendance', { eventId: 'fixture-event', count: 100, status: 'present' }); foreignAttendance.tenantId = 'foreign'
  state.collections.registrations.push(foreignRegistration); state.collections.attendance.push(foreignAttendance)
  assert.equal(eventsProjection(state, parish).events![0].occupied, 1); assert.equal(eventTotals(state).checkedIn, 0); assert.equal(eventTotals(state).paidCents, 0)
})

test('original seeded booking boundaries permit adjacent offset-equivalent reservations', () => {
  const state = createState([eventsModule])
  const out = execute(state, 'events.create', newEvent({ start: '2026-11-08T11:00:00-05:00', end: '2026-11-08T12:00:00-05:00', facilityId: '101', assetIds: ['203'] }))
  assert.equal(out.result.record!.start, '2026-11-08T16:00:00.000Z'); assert.equal(out.state.collections.events.length, 26)
})

test('promotion revalidates current attendee status instead of confirming an ineligible waiting party', () => {
  let state = fixture(); const first = registration(state, 'p001', 'h001', 3); state = first.state
  const waiting = registration(state, 'p002'); state = waiting.state
  const next = registration(state, 'p003'); state = next.state
  state.collections.people.find(p => p.id === 'p002')!.status = 'deceased'
  state = execute(state, 'events.cancelRegistration', { id: first.result.record!.id }).state
  assert.equal(state.collections.registrations.find(r => r.id === waiting.result.record!.id)!.status, 'cancelled')
  assert.equal(state.collections.registrations.find(r => r.id === next.result.record!.id)!.status, 'confirmed')
  assert.equal(eventTotals(state).occupied, 1)
  state.collections.people.find(p => p.id === 'p003')!.status = 'inactive'
  rejects(() => execute(state, 'events.checkIn', { registrationId: next.result.record!.id }), /no longer eligible/)
})
