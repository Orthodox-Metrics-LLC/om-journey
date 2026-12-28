import assert from 'node:assert/strict'
import test from 'node:test'
import { applyCommand, createState, demoContext, findRow, makeRow, projectState, type ChmsContext, type ChmsState } from '../src/chms/core'
import { CHMS_MODULES } from '../src/chms/registry'
import { personalScheduleFile, upcomingCalendarFile } from '../src/chms/calendar-export/calendar'
import { portalSummary } from '../src/chms/modules/portal'
import { scheduledServices } from '../src/chms/member/request-history'

const member = demoContext('parishioner'), admin = demoContext('administrator')
const modules = CHMS_MODULES.filter(module => ['people','events','ministries','workflows','orthodox'].includes(module.id))
const initial = () => createState(modules)
const view = (state: ChmsState, context = member) => projectState(state, modules, context)
const action = (state: ChmsState, name: string, payload: Record<string, unknown>, context: ChmsContext = member) =>
  applyCommand(state, modules, context, name, payload, name + '-' + state.revision)
const party = { eventId: 'e002', personId: 'p009', participantIds: ['p009','p249'], count: 2, householdId: 'h009' }

test('My Parish requires both sides of the current family roster even for a staff member with queue access', () => {
  for (const role of ['administrator','priest','secretary','parishioner'] as const) {
    const context = demoContext(role), state = initial()
    const home = findRow(state, 'households', context.householdId)
    const id = home.memberIds[2]
    state.collections.worshipRequests.push(makeRow('private-service', {
      householdId: home.id, personId: id, status: 'scheduled', scheduleDate: '2026-11-08', type: 'clergy_appointment',
    }))
    const visible = (projected: ChmsState) => scheduledServices(portalSummary(projected, context)).some(row => row.id === 'private-service')
    const projected = view(state, context)
    assert.equal(visible(projected), true, role)
    const stale = portalSummary(projected, context)
    stale.household.memberIds.pop()
    assert.ok(!scheduledServices(stale).some(row => row.id === 'private-service'))
    for (const change of ['unlisted','moved','transferred','inactive','deceased']) {
      const sample = structuredClone(state)
      const person = findRow(sample, 'people', id)
      if (change === 'unlisted') findRow(sample, 'households', home.id).memberIds.pop()
      else if (change === 'moved') person.householdId = 'h011'
      else person.status = change
      const projected = view(sample, context)
      assert.equal(visible(projected), false, role + ' ' + change)
      assert.equal(projected.collections.worshipRequests.some(row => row.id === 'private-service'), role !== 'parishioner')
      if (role === 'parishioner' && change !== 'deceased') {
        assert.ok(!projected.collections.people.some(row => row.id === id && row.projection === 'family'))
        assert.ok(!findRow(projected, 'households', home.id).memberIds.includes(id))
      }
    }
  }
})

test('changing the requesting adult’s eligibility removes access to family requests, new bookings and member calendars', () => {
  const state = action(initial(), 'events.register', party).state
  assert.equal(personalScheduleFile(view(state), member)?.count, 1)
  for (const change of ['unlisted','malformed','household','transferred','inactive','deceased']) {
    const sample = structuredClone(state)
    const household = findRow(sample, 'households', member.householdId)
    if (change === 'unlisted') household.memberIds.shift()
    else if (change === 'malformed') household.memberIds = 'p009'
    else if (change === 'household') household.status = 'inactive'
    else findRow(sample, 'people', member.personId).status = change
    const projected = view(sample)
    assert.throws(() => portalSummary(projected, member))
    assert.equal(personalScheduleFile(projected, member), null)
    assert.equal(upcomingCalendarFile(projected, member), null)
    assert.equal(projected.collections.registrations.length, 0)
    assert.equal(projected.collections.worshipRequests.length, 0)
    assert.equal(projected.collections.submissions.length, 0)
    assert.throws(() => action(sample, 'events.register', {eventId:'e001', personId:'p249'}), {status:403})
    assert.throws(() => action(sample, 'orthodox.submitRequest', {
      type:'certificate', personId:'p249', requestedDate:'2026-11-08',
    }), {status:403})
  }
})

test('a removed household member cannot be booked individually or retained on a private form, even with an old selection', () => {
  const payload = {formId:'form-office-inquiry', personId:'p249', data:{question:'A fictional family question'}}
  const {state, result} = action(initial(), 'workflows.submit', payload)
  const id = result.record!.id
  assert.equal(findRow(view(state), 'submissions', id).personId, 'p249')
  findRow(state, 'households', member.householdId).memberIds.pop()
  assert.ok(!view(state).collections.submissions.some(row => row.id === id))
  assert.ok(view(state, admin).collections.submissions.some(row => row.id === id))
  assert.throws(() => action(state, 'workflows.submit', payload), {status:403})
  assert.throws(() => action(state, 'workflows.cancel', {id, reason:'Stale request'}), {status:403})
  assert.throws(() => action(state, 'events.register', {eventId:'e001', personId:'p249'}), {status:403})
  assert.throws(() => action(state, 'people.requestCorrection', {personId:'p249', changes:{firstName:'Test'}, reason:'Stale request'}), {status:403})
})

test('a party awaiting review can release its seats, but cannot pay or count as a confirmed calendar entry', () => {
  const state = initial()
  const event = findRow(state, 'events', party.eventId)
  Object.assign(event, {visibility:'private', invitedPersonIds:party.participantIds})
  const booked = action(state, 'events.register', party)
  const id = booked.result.record!.id
  assert.equal(personalScheduleFile(view(booked.state), member)?.count, 1)
  for (const change of ['inactive','transferred','invitation']) {
    const changed = change === 'invitation' ? structuredClone(booked.state) : action(booked.state, 'people.savePerson', {
      id:'p249', status:change, ...(change === 'transferred' ? {transferParish:'Fictional parish'} : {}),
    }, admin).state
    if (change === 'invitation') findRow(changed, 'events', party.eventId).invitedPersonIds = [member.personId]
    const projected = view(changed)
    const booking = portalSummary(projected, member).registrations.find(row => row.id === id)!
    assert.equal(booking.requiresParticipantReview, true)
    assert.equal(booking.participantIds, undefined)
    assert.equal(booking.personId, undefined)
    assert.equal(personalScheduleFile(projected, member), null)
    assert.ok(!portalSummary(view(changed,admin),admin).registrations.some(row => row.id === id))
    for (const actor of [member, admin]) assert.throws(() => action(changed, 'events.payRegistration', {registrationId:id}, actor), {status:409})
    const closed = action(changed, 'events.cancelRegistration', {id}).state
    const history = portalSummary(view(closed), member).registrations.find(row => row.id === id)!
    assert.equal(history.status, 'cancelled')
    assert.equal(history.requiresParticipantReview, true)
    assert.equal(history.participantIds, undefined)
    assert.equal(history.personId, undefined)
    assert.equal(history.householdId, undefined)
    findRow(changed, 'events', party.eventId).invitedPersonIds = []
    assert.ok(!view(changed).collections.registrations.some(row => row.id === id))
    assert.throws(() => action(changed, 'events.cancelRegistration', {id}), {status:403})
  }
  const moved = action(booked.state,'people.savePerson',{id:'p249',householdId:'h010'},admin).state
  assert.ok(!view(moved).collections.registrations.some(row => row.id === id))
  assert.throws(() => action(moved, 'events.cancelRegistration', {id}), {status:403})
})

test('a current duty requires the same active volunteer, ministry and invitation, while completed history survives a roster change', () => {
  const state = action(initial(), 'ministries.respond', {id:'as001',response:'accept',expectedResponseVersion:0,expectedPersonId:'p009',expectedStatus:'pending'}).state
  state.collections.assignments.push({...findRow(state, 'assignments', 'as001'), id:'prior', date:'2026-10-04', eventId:'e006', status:'completed'})
  assert.equal(personalScheduleFile(view(state),member)?.count, 1)
  for (const change of ['volunteer','ministry','mismatch','person','invitation']) {
    const changed = structuredClone(state)
    if (change === 'volunteer') findRow(changed, 'volunteers', 'v009').status = 'inactive'
    if (change === 'ministry') findRow(changed, 'ministries', 'm001').status = 'inactive'
    if (change === 'mismatch') findRow(changed, 'assignments', 'as001').volunteerId = 'v001'
    if (change === 'person') findRow(changed, 'people', 'p009').status = 'inactive'
    if (change === 'invitation') findRow(changed, 'events', 'e001').visibility = 'private'
    const projected = view(changed)
    assert.ok(!projected.collections.assignments.some(row => row.id === 'as001'))
    assert.equal(personalScheduleFile(projected,member), null)
    assert.throws(() => action(changed, 'ministries.respond', {id:'as001',response:'decline',expectedResponseVersion:1,expectedPersonId:'p009',expectedStatus:'accepted'}))
    assert.ok(view(changed, admin).collections.assignments.some(row => row.id === 'as001'))
    if (change === 'volunteer') assert.ok(portalSummary(projected,member).assignments.some(row => row.id === 'prior'))
  }
})

test('the new household does not inherit earlier membership, transfers or a family booking, even after cancellation', () => {
  const state = initial()
  state.collections.transfers.push(makeRow('prior-transfer',{personId:'p249',householdId:'h009',direction:'in'}))
  const first = action(state, 'events.register', party)
  const closed = action(first.state, 'events.cancelRegistration', {id:first.result.record!.id})
  const moved = action(closed.state, 'people.savePerson', {id:'p249',householdId:'h010'}, admin).state
  const current = {...member,personId:'p010',householdId:'h010'}
  for (const actor of [member, current, {...current,personId:'p249'}]) {
    const projected = view(moved, actor)
    assert.ok(!projected.collections.registrations.some(row => row.id === first.result.record!.id))
    for (const key of ['memberships','transfers'] as const) {
      assert.ok(!projected.collections[key].some(row => row.personId === 'p249' && row.householdId === 'h009'))
    }
  }
  assert.ok(view(moved,admin).collections.transfers.some(row => row.id === 'prior-transfer'))
})
