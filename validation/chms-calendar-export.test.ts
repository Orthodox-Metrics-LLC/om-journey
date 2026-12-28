import assert from 'node:assert/strict'
import test from 'node:test'
import { applyCommand, createState, demoContext, makeRow, projectState, type ChmsState } from '../src/chms/core'
import { CHMS_MODULES } from '../src/chms/registry'
import { calendarEventFile, memberCalendar, personalScheduleFile, upcomingCalendarFile, visibleCalendarFile, type CalendarFile } from '../src/chms/calendar-export/calendar'

const member = demoContext('parishioner'), office = demoContext('administrator')
const fixture = () => createState(CHMS_MODULES)
const projected = (state: ChmsState, context = member) => projectState(state, CHMS_MODULES, context)
const event = (state: ChmsState, id: string) => state.collections.events.find(row => row.id === id)!
const unfold = (value: string) => value.replaceAll('\r\n ', '')
const values = (file: CalendarFile, key: string) => unfold(file.content).split('\r\n').filter(line => line.startsWith(key + ':')).map(line => line.slice(key.length + 1))

function registration(state: ChmsState, eventId: string, status = 'confirmed', people = [member.personId]) {
  const row = makeRow('reg-fixture-' + eventId, {
    status, eventId, personId: people[0], count: people.length, participantIds: people,
    householdId: people.length > 1 ? member.householdId : '', paymentReference: 'Do not export payment references',
  })
  state.collections.registrations.push(row)
  return row
}

test('a published occurrence downloads as a local, timezone-safe snapshot with a stable opaque UID', () => {
  const state = projected(fixture())
  const file = calendarEventFile(state, member, 'e001')!
  assert.equal(file.filename, '2026-11-08-divine-liturgy.ics')
  assert.equal(file.count, 1)
  assert.match(file.content, /^BEGIN:VCALENDAR\r\nVERSION:2.0\r\n/)
  assert.match(file.content, /END:VEVENT\r\nEND:VCALENDAR\r\n$/)
  assert.deepEqual(values(file, 'X-WR-TIMEZONE'), ['America/New_York'])
  assert.deepEqual(values(file, 'DTSTART'), ['20261108T140000Z'])
  assert.deepEqual(values(file, 'DTEND'), ['20261108T160000Z'])
  assert.deepEqual(values(file, 'STATUS'), ['CONFIRMED'])
  assert.deepEqual(values(file, 'SUMMARY'), ['Divine Liturgy'])
  assert.deepEqual(values(file, 'LOCATION'), ['Church'])
  assert.deepEqual(values(file, 'CLASS'), ['PUBLIC'])
  assert.match(values(file, 'UID')[0], /^[a-f0-9]{64}$/)
  assert.doesNotMatch(file.content, /RRULE|METHOD|DESCRIPTION|ATTENDEE|ORGANIZER|CONTACT|URL:|@|\be001\b|demo-chms/)
  const officeFile = calendarEventFile(projected(fixture(), office), office, 'e001')!
  assert.deepEqual(officeFile, file)
  assert.notDeepEqual(values(file, 'UID'), values(calendarEventFile(state, member, 'e002')!, 'UID'))
})

test('private invitations survive projection without exposing invitation or administration fields', () => {
  const state = fixture(), source = event(state, 'e015')
  Object.assign(source, {
    description: 'Priest note • https://private.example.invalid/secret • private@example.invalid • 212-555-0191',
    guestNames: ['Hidden Guest'], roleLabel: 'Secret volunteer', attendees: ['Hidden attendee'],
    deliveryHistory: [{ destination: 'unlisted@example.invalid' }], familyNotes: 'Confidential family request',
  })
  const view = projected(state), file = calendarEventFile(view, member, source.id)!
  assert.deepEqual(values(file, 'CLASS'), ['PRIVATE'])
  assert.deepEqual(values(file, 'SUMMARY'), ['Catechumen class'])
  assert.equal(file.filename, '2026-11-10-parish-event.ics')
  assert.doesNotMatch(file.content, /private\.example|@|212-555|Hidden|Secret|Confidential|Priest|parishioner|p009|m009|h009|\be015\b/)
  assert.equal(calendarEventFile(view, member, 'e020'), null)
  assert.equal(calendarEventFile(state, member, 'e020'), null)
  assert.ok(calendarEventFile(projected(state, office), office, 'e020'))
  assert.equal(calendarEventFile(view, { ...member, tenantId: 'elsewhere' }, 'e001'), null)
  for (const status of ['cancelled', 'draft', 'unpublished']) {
    source.status = status
    assert.equal(calendarEventFile(state, office, source.id), null)
  }
  source.status = 'published'
  source.tenantId = 'elsewhere'
  assert.equal(calendarEventFile(state, office, source.id), null)
})

test('the personal file follows live registration and cancellation, retaining the actor as a secondary attendee', () => {
  const state = fixture()
  assert.equal(personalScheduleFile(projected(state), member), null)
  const registered = applyCommand(state, CHMS_MODULES, member, 'events.register', {
    eventId: 'e001', personId: 'p249', householdId: 'h009', participantIds: ['p249', 'p009'], count: 2,
  }, 'calendar-registration')
  const view = projected(registered.state)
  const personal = personalScheduleFile(view, member)!
  assert.equal(personal.filename, 'my-parish-schedule.ics')
  assert.equal(personal.count, 1)
  assert.equal(personal.content, calendarEventFile(view, member, 'e001')!.content)
  const cancelled = applyCommand(registered.state, CHMS_MODULES, member, 'events.cancelRegistration', {
    id: registered.result.record!.id,
  }, 'calendar-cancellation')
  assert.equal(personalScheduleFile(projected(cancelled.state), member), null)
})

test('only my upcoming confirmed events and accepted matching shifts are deduplicated in start order', () => {
  const view = projected(fixture())
  registration(view, 'e002')
  registration(view, 'e012')
  registration(view, 'e001')
  registration(view, 'e014', 'confirmed', ['p129', 'p249']) // Same home, actor absent
  registration(view, 'e015', 'waitlisted')
  registration(view, 'e016', 'cancelled')
  registration(view, 'e017', 'checked_in')
  registration(view, 'e010') // Already underway
  registration(view, 'e003') // Ended
  registration(view, 'e020') // Invisible
  registration(view, 'e022').tenantId = 'elsewhere'
  registration(view, 'e024').householdId = 'h010'
  registration(view, 'e025').count = 2 // Cannot infer who the unnamed guest is
  const shift = view.collections.assignments[0]
  Object.assign(shift, { status: 'accepted', roleLabel: 'Unlisted duty', response: 'secret phone 555-555-0191' })
  view.collections.assignments.push(
    { ...shift, id: 'valid', eventId: 'e013', date: '2026-11-07' },
    { ...shift, id: 'repeat', eventId: 'e013', date: '2026-11-14' },
    { ...shift, id: 'different-date', eventId: 'e016', date: '2026-11-19' },
    { ...shift, id: 'declined', status: 'declined', eventId: 'e017', date: '2026-11-13' },
    { ...shift, id: 'pending', status: 'pending', eventId: 'e018', date: '2026-11-22' },
    { ...shift, id: 'other', personId: 'p129', eventId: 'e019', date: '2026-11-21' },
    { ...shift, id: 'other-tenant', tenantId: 'elsewhere', eventId: 'e022', date: '2026-12-06' },
    { ...shift, id: 'gone', eventId: 'e020', date: '2026-11-24' },
  )
  const file = personalScheduleFile(view, member)!
  assert.equal(file.count, 4)
  assert.deepEqual(values(file, 'SUMMARY'), ['Festival committee briefing', 'Great Vespers', 'Divine Liturgy', 'Parish festival'])
  assert.equal(new Set(values(file, 'UID')).size, file.count)
  assert.doesNotMatch(file.content, /Unlisted|secret|Do not export|p129|p009|h009|parishioner|reg-fixture|RRULE|ATTENDEE|DESCRIPTION/)
  assert.equal(personalScheduleFile(view, { ...member, householdId: 'h004' }), null)
  assert.equal(personalScheduleFile(view, { ...member, tenantId: 'elsewhere' }), null)
})

test('office permissions never pull the rest of the guest list or ministry roster into a personal file', () => {
  const view = projected(fixture(), office)
  view.collections.registrations = view.collections.registrations.filter(row => row.personId !== office.personId)
  view.collections.assignments = view.collections.assignments.filter(row => row.personId !== office.personId)
  assert.ok(view.collections.registrations.length > 0 && view.collections.assignments.length > 0)
  assert.equal(personalScheduleFile(view, office), null)
  registration(view, 'e002', 'confirmed', [office.personId])
  const file = personalScheduleFile(view, office)!
  assert.deepEqual(values(file, 'SUMMARY'), ['Parish festival'])
})

test('all upcoming events respect publication, current invitations and timezone, including events with no personal commitment', () => {
  const state = fixture()
  event(state, 'e002').status = 'draft'
  event(state, 'e013').status = 'cancelled'
  const ordinary = upcomingCalendarFile(projected(state), member)!
  assert.equal(ordinary.privateCount,0)
  assert.doesNotMatch(ordinary.content,/Festival committee briefing|Catechumen class|PRIVATE/)
  const file = upcomingCalendarFile(projected(state), member, true)!
  assert.equal(file.privateCount,2)
  assert.equal(values(file,'STATUS').filter(status => status === 'TENTATIVE').length,2)
  assert.deepEqual(values(file,'TRANSP'),['TRANSPARENT','TRANSPARENT'])
  assert.doesNotMatch(ordinary.content,/TENTATIVE|TRANSPARENT/)
  assert.equal(file.filename, 'parish-calendar.ics')
  assert.deepEqual(file, upcomingCalendarFile(state, member, true))
  assert.deepEqual(values(file, 'DTSTART'), [...values(file, 'DTSTART')].sort())
  assert.equal(file.count, values(file, 'SUMMARY').length)
  assert.ok(values(file, 'SUMMARY').includes('Festival committee briefing'))
  assert.ok(values(file, 'SUMMARY').includes('Catechumen class'))
  assert.doesNotMatch(file.content, /Parish festival|Great Vespers|Parish council meeting|September|Wednesday parish gathering|DESCRIPTION/)
  assert.equal(personalScheduleFile(projected(state), member), null)
  state.collections.events = []
  assert.equal(upcomingCalendarFile(state, member), null)
})

test('calendar filters can narrow the visible dates without adding drafts or inaccessible events', () => {
  const state = fixture()
  event(state, 'e002').status = 'draft'
  const view = projected(state)
  const all = visibleCalendarFile(view, member)!
  assert.equal(all.filename, 'parish-events.ics')
  assert.ok(values(all, 'SUMMARY').includes('September Divine Liturgy'))
  assert.ok(values(all, 'SUMMARY').includes('Catechumen class'))
  assert.doesNotMatch(all.content, /DESCRIPTION|ATTENDEE|@|demo-chms|Parish council meeting|Parish festival/)
  const ids = ['e001', 'e001', 'e015', 'e002', 'e020', 'absent']
  const filtered = visibleCalendarFile(view, member, ids)!
  assert.equal(filtered.filename, 'parish-events-view.ics')
  assert.equal(filtered.count, 2)
  assert.deepEqual(values(filtered, 'SUMMARY'), ['Divine Liturgy', 'Catechumen class'])
  assert.deepEqual(visibleCalendarFile(state, member, ids), filtered)
  assert.equal(visibleCalendarFile(view, member, []), null)
  assert.equal(visibleCalendarFile(state, office, ['e002']), null)
  assert.equal(visibleCalendarFile(state, { ...member, tenantId: 'other' }), null)
})

test('a shift uses the parish day when UTC rolls into tomorrow and the actual instants across DST', () => {
  const state = projected(fixture()), service = event(state, 'e001'), shift = state.collections.assignments[0]
  Object.assign(service, { start: '2027-03-14T04:30:00.000Z', end: '2027-03-14T07:30:00.000Z' })
  Object.assign(shift, { status: 'accepted', date: '2027-03-14' })
  assert.equal(personalScheduleFile(state, member), null)
  shift.date = '2027-03-13'
  const file = personalScheduleFile(state, member)!
  assert.deepEqual(values(file, 'DTSTART'), ['20270314T043000Z'])
  assert.deepEqual(values(file, 'DTEND'), ['20270314T073000Z'])
  assert.match(calendarEventFile(state, member, service.id)!.filename, /^2027-03-13-/)
  state.settings.timezone = 'Europe/Athens'
  assert.equal(personalScheduleFile(state, member), null)
  shift.date = '2027-03-14'
  assert.deepEqual(values(personalScheduleFile(state, member)!, 'X-WR-TIMEZONE'), ['Europe/Athens'])
  state.settings.timezone = 'Asia/Seoul\r\nURL:secret'
  assert.equal(calendarEventFile(state, member, service.id), null)
})

test('long Greek and supplementary characters stay whole at 75 octets, and newlines never create properties', () => {
  const view = projected(fixture()), source = event(view, 'e001')
  const prefix = 'Θεία Λειτουργία 🕯️ '.repeat(8)
  source.title = prefix + 'North, East; West\\Hall\r\nX-INJECT:test'
  view.settings.operationsCatalog = { facilities: [{ id: '101', tenant_id: member.tenantId, name: 'Church; Hall, North\\East\rChoir' }] }
  const file = calendarEventFile(view, member, source.id)!
  assert.match(file.content, /\r\n /)
  assert.doesNotMatch(file.content, /\r\nX-INJECT:|\uFFFD|(?<!\r)\n|\r(?!\n)/)
  for (const line of file.content.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line)
  assert.deepEqual(values(file, 'SUMMARY'), [prefix + 'North\\, East\\; West\\\\Hall\\nX-INJECT:test'])
  assert.deepEqual(values(file, 'LOCATION'), ['Church\\; Hall\\, North\\\\East\\nChoir'])
  assert.match(file.filename, /^[a-z0-9-]{1,70}\.ics$/)
})

test('unsafe labels, unknown venues, bad timestamps and malformed intervals fail closed', () => {
  const view = projected(fixture()), source = event(view, 'e001')
  source.facilityId = 'secret-venue-id'
  for (const label of ['https://private.example/guest', 'Vespers priest@example.org', 'Call (212) 555-0101', 'Guest p019', '/people/p107', 'demo-chms:priest']) {
    source.title = label
    const file = calendarEventFile(view, member, source.id)!
    assert.deepEqual(values(file, 'SUMMARY'), ['Parish event'])
    assert.equal(file.filename, '2026-11-08-parish-event.ics')
    assert.doesNotMatch(file.content, /LOCATION:|secret-venue-id/)
  }
  source.title = '../../NUL:../CON?*•; ' + 'a'.repeat(200)
  assert.match(calendarEventFile(view, member, source.id)!.filename, /^[a-z0-9-]{1,70}\.ics$/)
  source.start = '2026-11-08T09:00:00'
  assert.equal(calendarEventFile(view, member, source.id), null)
  source.start = '2026-11-31T09:00:00Z'
  assert.equal(calendarEventFile(view, member, source.id), null)
  source.start = source.end
  assert.equal(calendarEventFile(view, member, source.id), null)
})

test('staff personal calendar respects invitations even when their office can schedule the event', () => {
  const state = fixture()
  const meeting = event(state, 'e002')
  Object.assign(meeting, { visibility:'private', invitedPersonIds:[member.personId], invitedHouseholdIds:[], allowedRoles:[], ministryIds:[] })
  const staff = projected(state,office)
  registration(staff,meeting.id,'confirmed',[office.personId])
  assert.ok(calendarEventFile(staff,office,meeting.id))
  assert.ok(!values(upcomingCalendarFile(staff,office,true)!, 'SUMMARY').includes(meeting.title))
  assert.ok(!personalScheduleFile(staff,office)?.content.includes(meeting.title))
  assert.ok(values(upcomingCalendarFile(projected(state),member,true)!, 'SUMMARY').includes(meeting.title))
  meeting.invitedPersonIds.push(office.personId)
  assert.ok(values(upcomingCalendarFile(projected(state,office),office,true)!, 'SUMMARY').includes(meeting.title))
})


test('only a current personal commitment brings a private date into the default parish file', () => {
  const view = projected(fixture())
  const invitation = registration(view, 'e015', 'waitlisted')
  const shift = view.collections.assignments[0]
  Object.assign(shift, {status:'accepted', eventId:'e012', date:'2026-11-12'})
  assert.equal(memberCalendar(view,member,'parish').invitations,2)
  assert.equal(upcomingCalendarFile(view,member)!.privateCount,0)
  invitation.status = 'confirmed'
  const ordinary = memberCalendar(view, member,'parish')
  assert.equal(ordinary.invitations,1)
  assert.equal(ordinary.file!.privateCount,1)
  assert.match(ordinary.file!.content,/Catechumen class/)
  assert.doesNotMatch(ordinary.file!.content,/Festival committee/)
  shift.date = '2026-11-05'
  const both = upcomingCalendarFile(view,member)!
  assert.equal(both.privateCount,2)
  assert.doesNotMatch(both.content,/TENTATIVE|TRANSPARENT/)
  assert.deepEqual(both,upcomingCalendarFile(view,member,true))
  assert.equal(memberCalendar(view,member,'parish').invitations,0)
  invitation.requiresParticipantReview = true
  shift.status = 'substitute_requested'
  assert.equal(upcomingCalendarFile(view,member)!.privateCount,0)
  assert.equal(personalScheduleFile(view,member),null)
})

test('a single member download requires a current identity and an explicit projected private invitation', () => {
  const view = projected(fixture())
  const privateDate = event(view,'e015')
  delete privateDate.personallyInvited
  assert.equal(calendarEventFile(view,member,'e015'),null)
  assert.doesNotMatch(visibleCalendarFile(view,member)!.content,/Catechumen class/)
  privateDate.personallyInvited = false
  assert.equal(calendarEventFile(view,member,'e015'),null)
  privateDate.personallyInvited = true
  assert.equal(calendarEventFile(view,member,'e015')!.privateCount,1)
  for (const change of ['inactive','transferred','removed','inactive household']) {
    const next = structuredClone(view)
    const home = next.collections.households.find(row => row.id === member.householdId)!
    if (change === 'inactive household') home.status = 'inactive'
    else if (change === 'removed') home.memberIds = ['p249']
    else next.collections.people.find(row => row.id === member.personId)!.status = change
    assert.equal(calendarEventFile(next,member,'e001'),null)
    assert.equal(calendarEventFile(next,member,'e015'),null)
    assert.equal(upcomingCalendarFile(next,member,true),null)
  }
})
