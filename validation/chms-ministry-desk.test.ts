import test from 'node:test'
import assert from 'node:assert/strict'
import { createState, demoContext, makeRow, projectState, type ChmsRole } from '../src/chms/core'
import { CHMS_MODULES } from '../src/chms/registry'
import { coverage, filterVolunteers, ministryDesk, previewAssignments } from '../src/chms/ministries/desk'

function fixture(role: ChmsRole = 'administrator') {
  const context = demoContext(role)
  const state = projectState(createState(CHMS_MODULES), CHMS_MODULES, context)
  return { context, state, desk: ministryDesk(state, context) }
}

test('coverage counts only upcoming roles, separating declines from pending replies', () => {
  const { state, context } = fixture()
  const initial = state.collections.assignments.find(row => row.id === 'as001')!
  initial.status = 'declined'
  const event = state.collections.events.find(row => row.id === 'e001')!
  for (const status of ['substitute_requested', 'cancelled', 'substituted', 'completed']) {
    state.collections.assignments.push({ ...initial, id: status, status })
  }
  const { duties } = ministryDesk(state, context)
  const plan = coverage(duties, 'week')
  assert.equal(plan.gaps, 2)
  assert.equal(plan.active.length, plan.confirmed + plan.waiting + plan.gaps)
  assert.ok(plan.active.every(({row}) => row.date >= '2026-11-04' && row.date <= '2026-11-10'))
  assert.ok(!plan.active.some(({row}) => ['substituted', 'completed', 'cancelled'].includes(row.status)))
  event.status = 'cancelled'
  assert.equal(coverage(ministryDesk(state, context).duties, 'week').gaps, 0)
})

test('search combines private availability and duty history and stays inside the ministry projection', () => {
  const { desk } = fixture()
  assert.deepEqual(filterVolunteers(desk, 'm001', 'Míra', 'weekends', 'choir practice', 'active').map(v => v.personId), ['p002'])
  assert.deepEqual(filterVolunteers(desk, 'm001', '', 'sunday', 'Choir practice', 'active'), [])
  const leader = fixture('ministry_leader').desk
  assert.deepEqual(leader.groups.map(row => row.id), ['m001'])
  assert.deepEqual(filterVolunteers(leader, '', '', '', 'festival', 'all'), [])
  const member = fixture('parishioner').desk
  assert.deepEqual(member.volunteers.map(row => row.personId), ['p009'])
  assert.deepEqual(member.duties.map(item => item.row.personId), ['p009'])
  assert.ok(!member.manager)
})

test('date preview catches the exact later date in another ministry and excludes retired assignments', () => {
  const { state, context } = fixture()
  const other = makeRow('other', { eventId: 'e016', ministryId: 'm002', date: '2026-11-15', personId: 'p002', status: 'pending' })
  state.collections.assignments.push(other)
  const preview = () => {
    const desk = ministryDesk(state, context)
    return previewAssignments(desk, 'p002', desk.events.find(row => row.id === 'e001'), '2026-11-08', 'weekly', '2026-11-29')
  }
  assert.deepEqual(preview().dates, ['2026-11-08', '2026-11-15', '2026-11-22', '2026-11-29'])
  assert.deepEqual(preview().conflicts.map(duty => duty.row.id), ['other'])
  for (const status of ['declined', 'cancelled', 'substituted']) {
    other.status = status
    assert.deepEqual(preview().conflicts, [])
  }
  other.status = 'pending'
  other.tenantId = 'another'
  assert.deepEqual(preview().conflicts, [])
})

test('parish dates drive monthly previews and recurring duties are not assigned an invented service time', () => {
  const { state, context } = fixture()
  const event = state.collections.events.find(row => row.id === 'e025')!
  event.start = '2027-01-01T00:45:00Z'
  state.collections.assignments.push(makeRow('repeat', { eventId: event.id, ministryId: 'm001', date: '2027-01-31', personId: 'p002', status: 'accepted' }))
  const desk = ministryDesk(state, context)
  const preview = previewAssignments(desk, 'p002', event, '2026-12-31', 'monthly', '2027-03-31')
  assert.deepEqual(preview.dates, ['2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31'])
  assert.deepEqual(preview.conflicts.map(duty => duty.time), [''])
  assert.match(previewAssignments(desk, 'p002', event, '2027-01-01', 'none', '').error, /parish event date/)
  assert.match(previewAssignments(desk, 'p002', event, '2026-12-31', 'weekly', '').error, /end date/)
})
