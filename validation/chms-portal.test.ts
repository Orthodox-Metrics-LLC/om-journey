import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { applyCommand, createState, demoContext, makeRow, projectState } from '../src/chms/core'
import type { ChmsState, DomainModule } from '../src/chms/core'
import { peopleModule } from '../src/chms/modules/people'
import { stewardshipModule } from '../src/chms/modules/stewardship'
import { ministriesModule } from '../src/chms/modules/ministries'
import { eventsModule } from '../src/chms/modules/events'
import { orthodoxModule } from '../src/chms/modules/orthodox'
import { workflowsModule } from '../src/chms/modules/workflows'
import { communicationsModule } from '../src/chms/modules/communications'
import { eventStart, exactTotal, personalStatement, PORTAL_DEMO_CONTEXT, portalApplicationPayload, portalAssignmentPayload, portalCalendar, portalContactPayload, portalFormPayload, portalIdentity, portalModule, portalPaymentPayload, portalRegistrationPayload, portalRequestPayload, portalSummary } from '../src/chms/modules/portal'

const member = demoContext('parishioner')
const seedModule: DomainModule = {
  id: 'portal-fixture', collections: ['people', 'households', 'contributions', 'events', 'registrations', 'volunteers', 'assignments', 'ministryApplications', 'notifications', 'worshipRequests', 'submissions'], commands: {}, project: () => ({}),
  seed: () => ({
    people: [
      makeRow('p009', { householdId: 'h009', firstName: 'Fictional', lastName: 'Member', status: 'active', birthDate: '1980-01-01', email: 'fictional.member@example.invalid', phone: '', directoryVisible: false, emailConsent: false, smsConsent: false }),
      makeRow('p129', { householdId: 'h009', firstName: 'Family', lastName: 'Member', status: 'active', birthDate: '1982-01-01' }),
      makeRow('p010', { householdId: 'h010', firstName: 'Private', lastName: 'Other', status: 'active', directoryVisible: false, staffNotes: 'Never disclose' }),
    ],
    households: [makeRow('h009', { name: 'Member family', memberIds: ['p009', 'p129'], anchorPersonId: 'p009' }), makeRow('h010', { name: 'Private family', memberIds: ['p010'] })],
    contributions: [
      makeRow('c1', { personId: 'p009', householdId: 'h009', amountCents: 1001, date: '2026-01-02', status: 'posted' }),
      makeRow('c2', { personId: 'p009', amountCents: 2002, date: '2026-11-01', status: 'posted' }),
      makeRow('c3', { personId: 'p009', amountCents: 9999, date: '2026-11-01', status: 'pending' }),
      makeRow('c4', { personId: 'p009', amountCents: 8888, date: '2025-11-01', status: 'posted' }),
      makeRow('c5', { personId: 'p129', householdId: 'h009', amountCents: 7777, date: '2026-11-01', status: 'posted' }),
      makeRow('c6', { personId: 'p010', amountCents: 6666, date: '2026-11-01', status: 'posted' }),
    ],
    events: [makeRow('e1', { title: 'Past', startAt: '2026-11-03T15:00:00Z', status: 'published' }), makeRow('e2', { title: 'Liturgy, fellowship', startAt: '2026-11-08T14:00:00Z', status: 'published', description: 'One\nTwo; three' }), makeRow('e3', { title: 'Cancelled', startAt: '2026-11-07T15:00:00Z', status: 'cancelled' }), makeRow('e4', { title: 'Draft', startAt: '2026-11-06T15:00:00Z', status: 'draft' }), makeRow('e5', { title: 'Feast', date: '2026-11-05', status: 'published' })],
    registrations: [makeRow('r1', { eventId: 'e2', personId: 'p009', status: 'confirmed' }), makeRow('r2', { eventId: 'e2', personIds: ['p129'], status: 'confirmed' }), makeRow('r3', { eventId: 'e2', personId: 'p010', status: 'confirmed' })],
    volunteers: [makeRow('v1', { personId: 'p009', ministryId: 'm001' }), makeRow('v2', { personId: 'p010', ministryId: 'm001' })],
    assignments: [makeRow('a1', { personId: 'p009', volunteerId: 'v1', eventId: 'e2', status: 'pending' }), makeRow('a2', { volunteerId: 'v1', eventId: 'e5', status: 'pending' }), makeRow('a3', { personId: 'p010', volunteerId: 'v1', status: 'pending' })],
    ministryApplications: [makeRow('ma1', { personId: 'p009', status: 'pending' }), makeRow('ma2', { personId: 'p010', status: 'pending' })],
    notifications: [makeRow('n1', { personId: 'p009', title: 'Own notification' }), makeRow('n2', { personId: 'p010', title: 'Private notification' })],
    worshipRequests: [makeRow('w1', { personId: 'p009', status: 'submitted' }), makeRow('w2', { personId: 'p010', status: 'submitted' })],
    submissions: [makeRow('s1', { personId: 'p009', status: 'submitted' }), makeRow('s2', { personId: 'p010', status: 'submitted' })],
  }),
}
const fixture = (): ChmsState => createState([seedModule])

test('portal has canonical p009/h009 context and no competing collections, commands, seed or projection', () => {
  assert.equal(PORTAL_DEMO_CONTEXT.personId, 'p009')
  assert.equal(PORTAL_DEMO_CONTEXT.householdId, 'h009')
  assert.equal(PORTAL_DEMO_CONTEXT.role, 'parishioner')
  assert.ok(Object.isFrozen(PORTAL_DEMO_CONTEXT))
  assert.deepEqual(portalModule.collections, [])
  assert.deepEqual(portalModule.commands, {})
  assert.deepEqual(portalModule.seed(), {})
  assert.deepEqual(portalModule.project(fixture(), member), {})
})

test('summary derives personal totals, family registrations, upcoming events and own assignments without mutation', () => {
  const state = fixture(), original = structuredClone(state)
  const summary = portalSummary(state, member)
  assert.equal(summary.annualTotalCents, 3003)
  assert.deepEqual(summary.annualGifts.map(row => row.id), ['c1', 'c2'])
  assert.deepEqual(summary.family.map(row => row.id), ['p009', 'p129'])
  assert.deepEqual(summary.upcoming.map(row => row.id), ['e5', 'e2'])
  assert.deepEqual(summary.registrations.map(row => row.id), ['r1', 'r2'])
  assert.deepEqual(summary.assignments.map(row => row.id), ['a2', 'a1'])
  assert.deepEqual(summary.applications.map(row => row.id), ['ma1'])
  assert.deepEqual(summary.notifications.map(row => row.id), ['n1'])
  assert.deepEqual(summary.requests.map(row => row.id), ['w1'])
  assert.deepEqual(summary.submissions.map(row => row.id), ['s1'])
  assert.equal(summary.contributions.some(row => row.personId === 'p129'), false)
  assert.deepEqual(state, original)
})

test('identity validation rejects tenant, unavailable identity and forged household even for staff preview', () => {
  const state = fixture()
  assert.throws(() => portalIdentity(state, { ...member, tenantId: 'other' }), /Parish scope/)
  assert.throws(() => portalIdentity(state, { ...member, personId: 'missing' }), /unavailable/)
  assert.throws(() => portalIdentity(state, { ...member, householdId: 'h010' }), /does not match/)
  assert.throws(() => portalIdentity(state, { ...demoContext('administrator'), personId: 'p009', householdId: 'h010' }), /does not match/)
  state.collections.households[0].memberIds = ['p129']
  assert.throws(() => portalIdentity(state, member), /does not match/)
})

test('summary filters cross-tenant records and validates date and exact cents', () => {
  const state = fixture()
  state.collections.contributions.push({ ...makeRow('foreign', { personId: 'p009', amountCents: 99999, date: '2026-11-01', status: 'posted' }), tenantId: 'other' })
  assert.equal(portalSummary(state, member).annualTotalCents, 3003)
  assert.throws(() => portalSummary(state, member, '2026-02-30'), /valid calendar date/)
  assert.throws(() => exactTotal([makeRow('bad', { amountCents: 0.1 })]), /exact-money/)
  assert.throws(() => exactTotal([makeRow('bad', { amountCents: -1 })]), /exact-money/)
  assert.throws(() => exactTotal([makeRow('a', { amountCents: Number.MAX_SAFE_INTEGER }), makeRow('b', { amountCents: 1 })]), /exact-money/)
  assert.equal(exactTotal([]), 0)
})

test('calendar export contains actual permitted dates, escaped text and CRLF folding', () => {
  const events = portalSummary(fixture(), member).upcoming
  const content = portalCalendar(events)
  assert.match(content, /DTSTART;VALUE=DATE:20261105/)
  assert.match(content, /DTSTART:20261108T140000Z/)
  assert.match(content, /SUMMARY:Liturgy\\, fellowship/)
  assert.match(content, /DESCRIPTION:One\\nTwo\\; three/)
  assert.doesNotMatch(content, /Cancelled|Draft|SUMMARY:Past/)
  assert.ok(content.endsWith('END:VCALENDAR\r\n'))
  const folded = portalCalendar([makeRow('long', { date: '2026-11-05', title: 'é'.repeat(120) })])
  assert.ok(folded.split('\r\n').every(line => new TextEncoder().encode(line).length <= 75))
  assert.throws(() => portalCalendar([makeRow('bad', { startAt: 'not a date' })]), /valid calendar start/)
  assert.equal(eventStart(makeRow('fallback', { date: '2026-11-05' })), '2026-11-05')
})

test('family corrections are persistent delegated requests, idempotent, scoped and do not immediately edit profiles', () => {
  const original = fixture(), payload = { personId: 'p129', changes: { firstName: 'Corrected' }, reason: 'Spelling correction' }
  const first = applyCommand(original, [peopleModule, portalModule], member, 'people.requestCorrection', payload, 'portal-correction-1')
  assert.equal(first.state.collections.corrections.length, 1)
  assert.equal(first.state.collections.people[1].firstName, 'Family')
  assert.equal(first.state.collections.corrections[0].status, 'pending')
  assert.equal(first.state.audit[0].action, 'people.requestCorrection')
  assert.equal(original.collections.corrections.length, 0)
  const retry = applyCommand(first.state, [peopleModule, portalModule], member, 'people.requestCorrection', payload, 'portal-correction-1')
  assert.equal(retry.state.revision, first.state.revision)
  assert.equal(retry.state.collections.corrections.length, 1)
  assert.throws(() => applyCommand(original, [peopleModule], member, 'people.requestCorrection', { ...payload, personId: 'p010' }, 'not-own'), /outside your permitted family/)
  assert.throws(() => applyCommand(original, [peopleModule], { ...member, householdId: 'h010' }, 'people.requestCorrection', { ...payload, personId: 'p010' }, 'forged'), /identity does not match/)
  assert.throws(() => applyCommand(original, [peopleModule], member, 'people.requestCorrection', { ...payload, changes: { staffNotes: 'Escalation' } }, 'unsafe'), /Unsupported/)
  const projected = projectState(first.state, [peopleModule, portalModule], member)
  assert.equal(projected.collections.people.some(row => row.id === 'p010'), false)
  assert.equal(projected.collections.people.some(row => 'staffNotes' in row), false)
  assert.equal(projected.collections.corrections[0].before, undefined)
  assert.equal(portalSummary(projected, member).corrections.length, 1)
})

test('preferences persist booleans through owner service and cannot elevate member access', () => {
  const state = fixture(), payload = { personId: 'p009', expectedPreferenceVersion: 0, directoryVisible: true, emailConsent: true, smsConsent: false }
  const result = applyCommand(state, [peopleModule, portalModule], member, 'people.preferences', payload, 'portal-preferences')
  assert.equal(result.state.collections.people[0].directoryVisible, true)
  assert.equal(result.state.collections.people[0].emailConsent, true)
  assert.equal(state.collections.people[0].directoryVisible, false)
  assert.throws(() => applyCommand(state, [peopleModule], member, 'people.preferences', { ...payload, personId: 'p010' }, 'outside'), /outside your permitted family/)
  assert.throws(() => applyCommand(state, [peopleModule], member, 'people.preferences', { ...payload, emailConsent: 'true' }, 'bad-boolean'), /true or false/)
  assert.throws(() => applyCommand(state, [peopleModule], member, 'people.savePerson', { id: 'p009', firstName: 'Bypass' }, 'not-admin'), /not available/)
})

const modules = [peopleModule, stewardshipModule, ministriesModule, eventsModule, orthodoxModule, workflowsModule, communicationsModule, portalModule]
function connectedFixture() {
  const state = fixture()
  state.collections.people[1].email = 'fictional.family@example.invalid'
  state.collections.households.forEach(row => { row.status = 'active' })
  state.collections.funds = [makeRow('fund1', { name: 'Parish fund', status: 'active' })]
  state.collections.ministries = [makeRow('m001', { name: 'Choir', status: 'active', leaderPersonId: 'p010' }), makeRow('m002', { name: 'Hospitality', status: 'active', leaderPersonId: 'p010' })]
  state.collections.volunteers.forEach(row => { row.status = 'active'; row.availability = 'Sundays' })
  state.collections.assignments.forEach(row => { row.present = null; row.ministryId = 'm001'; row.date = '2026-11-08'; row.response = ''; row.eventId = 'open-event' })
  state.collections.events = [makeRow('open-event', { title: 'Parish meal', start: '2026-11-08T17:00:00Z', end: '2026-11-08T19:00:00Z', status: 'published', visibility: 'public', capacity: 2, feeCents: 1250, invitedPersonIds: [], invitedHouseholdIds: [], ministryIds: [], allowedRoles: [] }), makeRow('private-event', { title: 'Restricted council meeting', start: '2026-11-08T17:00:00Z', end: '2026-11-08T19:00:00Z', status: 'published', visibility: 'private', capacity: 20, feeCents: 0, invitedPersonIds: [], invitedHouseholdIds: [], ministryIds: [], allowedRoles: ['council'] })]
  state.collections.registrations = []
  state.collections.forms = [makeRow('office-inquiry', { type: 'visitor', title: 'Visitor welcome / office inquiry', status: 'published', isPublic: true, version: 1, assigneeRole: 'secretary', fields: [{ key: 'firstName', label: 'First name', type: 'text', required: true }, { key: 'lastName', label: 'Last name', type: 'text', required: true }, { key: 'email', label: 'Contact email', type: 'email', required: true }, { key: 'visitDate', label: 'Visit date', type: 'date', required: true }, { key: 'interest', label: 'Interest', type: 'select', required: true, options: ['Visiting', 'Membership'] }, { key: 'notes', label: 'How may we help?', type: 'textarea', required: false }] })]
  state.collections.messages = [makeRow('direct1', { title: 'Own message', body: 'Private hello', channel: 'direct', audienceKind: 'person', audienceId: 'p009', status: 'sent' }), makeRow('direct2', { title: 'Other private message', body: 'Secret', channel: 'direct', audienceKind: 'person', audienceId: 'p010', status: 'sent' })]
  state.collections.deliveries = [makeRow('delivery1', { messageId: 'direct1', personId: 'p009', status: 'simulated', channel: 'direct' }), makeRow('delivery2', { messageId: 'direct2', personId: 'p010', status: 'simulated', channel: 'direct' })]
  state.collections.notifications = [makeRow('notice1', { messageId: 'direct1', deliveryId: 'delivery1', personId: 'p009', title: 'Own message', body: 'Private hello', status: 'unread' }), makeRow('notice2', { messageId: 'direct2', deliveryId: 'delivery2', personId: 'p010', title: 'Secret', status: 'unread' })]
  for (const row of state.collections.contributions) { row.fundId = 'fund1'; row.receiptNumber = `receipt-${row.id}`; row.method = 'cash' }
  state.collections.contributions = state.collections.contributions.filter(row => ['posted', 'pending'].includes(row.status))
  state.collections.contributions.find(row => row.id === 'c3')!.status = 'recorded'
  return state
}

test('actual simulation adapter records an exact gift without ledger posting; retries and role bypass are controlled', () => {
  const state = connectedFixture(), projected = projectState(state, modules, member)
  const payload = portalPaymentPayload(projected, member, { amount: '31.17', fundId: 'fund1' }, 'portal-payment-key')
  const first = applyCommand(state, modules, member, 'giving.simulatePayment', payload, 'portal-payment-command')
  const gift = first.state.collections.contributions.find(row => row.sourcePaymentKey === 'portal-payment-key')!
  assert.equal(gift.personId, 'p009')
  assert.equal(gift.amountCents, 3117)
  assert.equal(gift.status, 'recorded')
  assert.equal(gift.simulated, true)
  assert.equal(first.state.collections.financialEntries.length, 0)
  const repeated = applyCommand(first.state, modules, member, 'giving.simulatePayment', payload, 'portal-payment-retry')
  assert.equal(repeated.state.collections.contributions.filter(row => row.sourcePaymentKey === 'portal-payment-key').length, 1)
  assert.throws(() => applyCommand(first.state, modules, member, 'giving.simulatePayment', { ...payload, amount: '32.17' }, 'portal-key-conflict'), /different payment|changed payment details/)
  assert.throws(() => portalPaymentPayload(state, demoContext('council'), { amount: '1.00', fundId: 'fund1' }, 'no-grant'), /unavailable|not available/)
  assert.throws(() => applyCommand(state, modules, member, 'giving.post', { id: gift.id }, 'not-staff'), /not available|not implemented/)
})

test('personal statement delegates to stewardship, includes non-void recorded gifts, and never includes another adult', () => {
  const state = connectedFixture(), projected = projectState(state, modules, member)
  const statement = personalStatement(projected, member, '2026')
  assert.equal(statement.personId, 'p009')
  assert.equal(statement.totalCents, 13002)
  assert.ok(statement.gifts.every(row => row.personId === 'p009'))
  assert.doesNotMatch(statement.csv, /receipt-c5|receipt-c6/)
  assert.match(statement.csv, /"130.02"/)
  assert.equal(portalSummary(projected, member).annualTotalCents, 3003)
  assert.throws(() => personalStatement(state, { ...member, tenantId: 'other' }, '2026'), /Parish scope/)
  assert.throws(() => personalStatement(state, member, '2027'), /supported statement year/)
  const denied = { ...demoContext('council'), personId: 'p009', householdId: 'h009' }
  assert.throws(() => personalStatement(state, denied, '2026'), /not available/)
})

test('actual event adapter registers the eligible household count, enforces duplicates/private scope, pays and cancels in simulation', () => {
  const state = connectedFixture(), projected = projectState(state, modules, member)
  const payload = portalRegistrationPayload(projected, member, 'open-event', true)
  assert.deepEqual(payload, { eventId: 'open-event', personId: 'p009', householdId: 'h009', count: 2 })
  const registered = applyCommand(state, modules, member, 'events.register', payload, 'portal-family-event')
  const registration = registered.result.record!
  assert.equal(registration.count, 2)
  assert.equal(registration.feeCents, 2500)
  assert.equal(registration.status, 'confirmed')
  assert.deepEqual(registration.participantIds, ['p009', 'p129'])
  assert.throws(() => applyCommand(registered.state, modules, member, 'events.register', payload, 'duplicate-family'), /already has an active registration/)
  assert.throws(() => applyCommand(state, modules, member, 'events.register', { ...payload, eventId: 'private-event' }, 'private'), /invitation scope/)
  const paid = applyCommand(registered.state, modules, member, 'events.payRegistration', { registrationId: registration.id }, 'portal-event-pay')
  assert.equal(paid.state.collections.registrations[0].paymentStatus, 'paid_simulated')
  const cancelled = applyCommand(paid.state, modules, member, 'events.cancelRegistration', { id: registration.id }, 'portal-event-cancel')
  assert.equal(cancelled.state.collections.registrations[0].status, 'cancelled')
  assert.equal(cancelled.state.collections.registrations[0].paymentStatus, 'refunded_simulated')
})

test('actual ministry application and response payloads commit and protect other volunteers', () => {
  const state = connectedFixture(), projected = projectState(state, modules, member)
  const payload = portalApplicationPayload(projected, member, { ministryId: 'm002', availability: 'Saturday mornings', notes: 'Ignored unsupported input' })
  assert.deepEqual(Object.keys(payload).sort(), ['availability', 'ministryId', 'personId'])
  const applied = applyCommand(state, modules, member, 'ministries.apply', payload, 'portal-apply')
  assert.equal(applied.result.record!.status, 'pending')
  assert.throws(() => applyCommand(applied.state, modules, member, 'ministries.apply', payload, 'portal-apply-again'), /already awaiting review/)
  const response = portalAssignmentPayload(projected, member, 'a1', 'accept')
  assert.deepEqual(response, { id: 'a1', response: 'accept', expectedResponseVersion: 0, expectedPersonId: 'p009', expectedStatus: 'pending' })
  const accepted = applyCommand(state, modules, member, 'ministries.respond', response, 'portal-accept')
  assert.equal(accepted.state.collections.assignments.find(row => row.id === 'a1')!.status, 'accepted')
  const declined = applyCommand(accepted.state, modules, member, 'ministries.respond', portalAssignmentPayload(projectState(accepted.state, modules, member), member, 'a1', 'decline'), 'portal-decline')
  assert.equal(declined.state.collections.assignments.find(row => row.id === 'a1')!.status, 'declined')
  assert.throws(() => portalAssignmentPayload(state, member, 'a3', 'accept'), /Only your own assignment/)
  assert.throws(() => applyCommand(state, modules, member, 'ministries.respond', { id: 'a3', response: 'accept' }, 'other-volunteer'), /own volunteer record/)
})

test('actual memorial adapter submits a family request without clergy elevation and requires memorial names', () => {
  const state = connectedFixture(), projected = projectState(state, modules, member)
  const payload = portalRequestPayload(projected, member, { personId: 'p129', type: 'memorial', requestedDate: '2026-11-08', names: 'Fictional departed Anna', notes: 'Please review' })
  assert.deepEqual(Object.keys(payload).sort(), ['names', 'notes', 'personId', 'requestedDate', 'type'])
  const result = applyCommand(state, modules, member, 'orthodox.submitRequest', payload, 'portal-memorial')
  assert.equal(result.result.record!.status, 'submitted')
  assert.deepEqual(result.result.record!.names, ['Fictional departed Anna'])
  assert.ok(portalSummary(projectState(result.state, modules, member), member).requests.some(row => row.id === result.result.record!.id))
  assert.throws(() => applyCommand(state, modules, member, 'orthodox.submitRequest', { ...payload, names: '' }, 'no-names'), /at least one memorial name/)
  assert.throws(() => portalRequestPayload(state, member, { ...payload, personId: 'p010' }), /own family/)
  assert.throws(() => applyCommand(result.state, modules, member, 'orthodox.reviewRequest', { id: result.result.record!.id, decision: 'approve' }, 'no-clergy'), /Only parish queue staff|Only the priest/)
})

test('restricted member contacts persist as an actual published form submission rather than compose elevation', () => {
  const state = connectedFixture(), projected = projectState(state, modules, member)
  const data = { firstName: 'Fictional', lastName: 'Member', email: 'fictional.member@example.invalid', visitDate: '2026-11-04', interest: 'Membership', notes: 'Parish office inquiry: please correct contact details.' }
  const payload = portalFormPayload(projected, member, 'office-inquiry', 'p009', data)
  const result = applyCommand(state, modules, member, 'workflows.submit', payload, 'portal-contact-form')
  assert.equal(result.result.record!.status, 'submitted')
  assert.equal(result.result.record!.assigneeRole, 'secretary')
  assert.equal(result.state.collections.workflowRuns.length, 1)
  assert.equal(result.state.collections.messages.length, state.collections.messages.length)
  assert.throws(() => portalContactPayload(projected, member, { recipientId: 'p129', title: 'Hello', body: 'Do not elevate' }), /not available/)
  assert.throws(() => applyCommand(state, modules, member, 'communications.compose', { channel: 'direct', audienceKind: 'person', audienceId: 'p129', title: 'Hello', body: 'No elevation' }, 'member-compose'), /not available/)
  assert.throws(() => applyCommand(state, modules, member, 'workflows.submit', { ...payload, data: { details: 'Invented field' } }, 'invented-field'), /Unsupported action field/)
  assert.throws(() => portalFormPayload(state, member, 'office-inquiry', 'p010', data), /outside your family scope/)
  state.collections.forms[0].status = 'draft'
  assert.throws(() => portalFormPayload(state, member, 'office-inquiry', 'p009', data), /published parishioner forms/)
})

test('communications owner command marks own notification persistently and keeps private messages out of projection', () => {
  const state = connectedFixture(), projected = projectState(state, modules, member)
  assert.deepEqual(projected.collections.messages.map(row => row.id), ['direct1'])
  assert.deepEqual(projected.collections.notifications.map(row => row.id), ['notice1'])
  const result = applyCommand(state, modules, member, 'communications.markRead', { id: 'notice1' }, 'portal-mark-read')
  assert.equal(result.state.collections.notifications.find(row => row.id === 'notice1')!.status, 'read')
  assert.throws(() => applyCommand(state, modules, member, 'communications.markRead', { id: 'notice2' }, 'not-own-notice'), /Only your own/)
})

test('upcoming metrics exclude already-started events on the injected business day', () => {
  const state = fixture()
  state.collections.events.push(makeRow('earlier-today', { title: 'Earlier today', start: '2026-11-04T14:00:00Z', status: 'published' }), makeRow('later-today', { title: 'Later today', start: '2026-11-04T16:00:00Z', status: 'published' }))
  const summary = portalSummary(state, member)
  assert.equal(summary.upcoming.some(row => row.id === 'earlier-today'), false)
  assert.equal(summary.upcoming[0].id, 'later-today')
})

test('every literal portal command targets a registered owner action and the page has no operations links or role elevation', () => {
  const files = ['modules/PortalPage.tsx', 'modules/EventRoster.tsx']
  for (const folder of ['member', 'member-family', 'member-giving', 'calendar-export']) {
    const entries = readdirSync(new URL('../src/chms/' + folder + '/', import.meta.url))
    files.push(...entries.filter(filename => /\.tsx?$/.test(filename)).map(filename => folder + '/' + filename))
  }
  const source = files.map(path => readFileSync(new URL('../src/chms/' + path, import.meta.url), 'utf8')).join('\n')
  const commands = [...source.matchAll(/command\('([^']+)'/g)].map(match => match[1])
  assert.ok(commands.includes('communications.markRead'))
  for (const action of commands) assert.ok(modules.some(module => Object.hasOwn(module.commands, action)), `${action} must be implemented by an owner`)
  assert.doesNotMatch(source, /setRole\(|localStorage|indexedDB|\/api\/chms|href=["']\/(?:assets|maintenance|finances|stewardship|people)/)
  assert.equal(portalModule.collections.length, 0)
})

test('staff personal view excludes bookings mixing households, moved participants or incomplete parties', () => {
  const state = fixture()
  const staff = { ...member, role:'administrator' as const }
  const registration = state.collections.registrations[0]
  for (const unverified of [
    {householdId:'h010', participantIds:['p009']},
    {householdId:'h009', participantIds:['p009','p010']},
    {householdId:'h009', participantIds:['p129'], count:2},
    {householdId:'h009', participantIds:['p009','p009']},
  ]) {
    state.collections.registrations = [{...registration, ...unverified}]
    assert.deepEqual(portalSummary(state,staff).registrations,[])
  }
  state.collections.registrations = [{ ...registration, householdId:'h009', participantIds:['p009','p129'], count:2 }]
  assert.equal(portalSummary(state,staff).registrations.length,1)
})
