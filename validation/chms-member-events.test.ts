import test from 'node:test'
import assert from 'node:assert/strict'
import { applyCommand, createState, demoContext, DEMO_NOW, makeRow, projectState, type ChmsState } from '../src/chms/core.ts'
import { CHMS_MODULES as modules } from '../src/chms/registry.ts'
import { eventInProgress, portalSummary } from '../src/chms/modules/portal.ts'
import { invitationFor } from '../src/chms/modules/registration.ts'
import { memberCalendar } from '../src/chms/calendar-export/calendar.ts'
import { bookingState, familyBookingLabel } from '../src/chms/member/member-week.ts'

const member = demoContext('parishioner')
const project = (state:ChmsState) => projectState(state,modules,member)
const book = (state:ChmsState,eventId:string,personId:string) => applyCommand(state,modules,member,'events.register',
  {eventId,personId,participantIds:[personId],count:1},'booking-'+eventId+'-'+personId).state

test('a parent with the last seat cannot make a child on the waitlist look confirmed', () => {
  const state = createState(modules)
  state.collections.events.find(event => event.id === 'e014')!.capacity = 7
  const first = book(state,'e014','p009')
  const second = book(first,'e014','p249')
  const parties = portalSummary(project(second),member).registrations.filter(row => row.eventId === 'e014')
  assert.deepEqual(parties.map(row => row.status),['confirmed','waitlisted'])
  assert.equal(bookingState(parties),'mixed')
  assert.equal(familyBookingLabel(parties),'1 confirmed · 1 waitlisted')
  assert.equal(familyBookingLabel(parties.slice(0,1)),'Family registration confirmed')
  assert.equal(familyBookingLabel(parties.slice(1)),'On the waitlist')
})

test('seats span parties, with office review ahead of all other booking labels', () => {
  const arrived = makeRow('a',{status:'checked_in',count:2})
  const waiting = makeRow('b',{status:'waitlisted',count:3})
  const closed = makeRow('c',{status:'cancelled',count:8,requiresParticipantReview:true})
  assert.equal(familyBookingLabel([closed]),'')
  assert.equal(familyBookingLabel([arrived,closed,waiting]),'2 confirmed · 3 waitlisted')
  for (const status of ['waitlisted','confirmed','checked_in']) {
    const masked = makeRow('d',{status,count:1,requiresParticipantReview:true})
    assert.equal(bookingState([arrived,masked,waiting]),'review')
    assert.equal(familyBookingLabel([arrived,masked,waiting]),'Ask the office to review your booking')
  }
})

test('the finder includes a service already underway until its end, without changing future calendar downloads', () => {
  const state = createState(modules)
  const gathering = state.collections.events.find(row => row.id === 'e010')!
  assert.ok(eventInProgress(gathering))
  assert.equal(eventInProgress(gathering,Date.parse(gathering.start)),true)
  assert.equal(eventInProgress(gathering,Date.parse(gathering.end)),false)
  const view = project(book(state,'e010','p009'))
  const summary = portalSummary(view,member)
  assert.equal(summary.openEvents[0].id,'e010')
  assert.ok(!summary.upcoming.some(row => row.id === 'e010'))
  assert.ok(summary.registrations.some(row => row.eventId === 'e010' && row.status === 'confirmed'))
  assert.equal(memberCalendar(view,member,'personal').file,null)
  const listing = view.collections.events.find(row => row.id === 'e010')!
  listing.start = DEMO_NOW
  assert.equal(portalSummary(view,member).openEvents.filter(row => row.id === 'e010').length,1)
  listing.start = gathering.start
  listing.end = DEMO_NOW
  assert.ok(!portalSummary(view,member).openEvents.some(row => row.id === 'e010'))
})

test('a private event in progress still needs a personal invitation, even in the office view', () => {
  const state = createState(modules)
  const current = state.collections.events.find(row => row.id === 'e010')!
  for (const event of state.collections.events.filter(row => ['e015','e020'].includes(row.id))) {
    event.start = current.start
    event.end = current.end
  }
  const summary = portalSummary(project(state),member)
  const personal = summary.openEvents.find(row => row.id === 'e015')!
  assert.deepEqual(invitationFor(personal,member,[]),{personal:true,available:true})
  assert.ok(!summary.openEvents.some(row => row.id === 'e020'))
  const office = demoContext('secretary')
  const officeView = projectState(state,modules,office)
  assert.ok(officeView.collections.events.some(row => row.id === 'e015'))
  assert.ok(!portalSummary(officeView,office).openEvents.some(row => row.id === 'e015'))
  const booked = portalSummary(project(book(state,'e015','p009')),member)
  assert.equal(invitationFor(personal,member,booked.registrations).available,false)
})

test('legacy participant lists count only after family verification and never fill in a masked party', () => {
  const view = project(createState(modules))
  const legacy = makeRow('legacy',{eventId:'e012',householdId:member.householdId,personIds:['p009','p249'],status:'confirmed',count:2})
  const hidden = makeRow('hidden',{eventId:'e012',requiresParticipantReview:true,familyReview:true,status:'confirmed',count:1})
  view.collections.registrations.push(legacy,hidden,{...legacy,id:'other',personIds:['p009','p010']})
  const summary = portalSummary(view,member)
  const parties = summary.registrations.filter(row => row.eventId === 'e012')
  assert.equal(parties.length,2)
  assert.deepEqual(parties[0].participantIds,['p009','p249'])
  assert.equal(parties[1].participantIds,undefined)
  assert.equal(legacy.participantIds,undefined)
  assert.equal(invitationFor(summary.openEvents.find(row => row.id === 'e012')!,member,parties).available,false)
  assert.equal(familyBookingLabel(parties),'Ask the office to review your booking')
})
