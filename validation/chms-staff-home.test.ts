import test from 'node:test'
import assert from 'node:assert/strict'
import { createState, demoContext, projectState, type ChmsRole } from '../src/chms/core'
import { CHMS_MODULES } from '../src/chms/registry'
import { comingSunday, parishTasks, requestBreakdown, serviceSection, shiftSection, sundayGroups, sundayPlan } from '../src/chms/home/day'

function view(role: ChmsRole) {
  const context = demoContext(role)
  const state = projectState(createState(CHMS_MODULES), CHMS_MODULES, context)
  return { state, context }
}

test('staff can distinguish a memorial service and its separate intake form without quoting the form', () => {
  const { state, context } = view('administrator')
  const row = state.collections.submissions.find(row => row.formType === 'memorial')!
  row.data.notes = 'Private family instructions'
  const tasks = parishTasks(state, context)
  assert.equal(requestBreakdown(tasks), '6 services · 3 forms')
  const memorial = tasks.find(task => task.href === '/orthodox/wr-demo-001')!
  const form = tasks.find(task => task.href === '/forms/' + row.id)!
  assert.equal(memorial.title, 'Memorial service')
  assert.equal(memorial.date, '2026-11-08')
  assert.equal(form.action, 'Review form')
  assert.equal(form.detail, 'Peter Iris009 · Assigned to priest')
  assert.doesNotMatch(JSON.stringify(tasks), /Private family instructions|Fictional departed parishioner/)
  // No applicant in the projected directory means no alternative identity
  // lookup, form-body fallback or raw person ID.
  state.collections.people = state.collections.people.filter(person => person.id !== row.personId)
  assert.equal(parishTasks(state, context).find(task => task.href === form.href)?.detail, 'Priest')
  row.status = 'completed'
  assert.equal(requestBreakdown(parishTasks(state, context)), '6 services · 2 forms')
})

test('the staff summary counts only actionable work for the selected role', () => {
  const summaries = { secretary: '6 services · 1 form', treasurer: '1 form', council: '', parishioner: '' }
  for (const [role, expected] of Object.entries(summaries)) {
    const { state, context } = view(role as ChmsRole)
    const tasks = parishTasks(state, context)
    assert.equal(requestBreakdown(tasks), expected, role)
    if (role === 'treasurer') assert.equal(tasks.find(task => task.requestType === 'form')?.detail, 'Treasurer')
    if (role === 'secretary') assert.ok(!tasks.some(task => task.href === '/forms/sub0002'))
  }
})

test('Sunday links correspond to visible rows with the same response state, excluding closed work', () => {
  const { state, context } = view('administrator')
  const day = comingSunday()
  const team = sundayPlan(state, context, day).team
  for (const [index, status] of ['pending', 'declined', 'substitute_requested', 'accepted', 'substituted', 'cancelled'].entries()) {
    team[index].status = status
  }
  const request = state.collections.worshipRequests.find(row => row.id === 'wr-demo-001')!
  request.status = 'information_requested'
  const groups = sundayGroups(sundayPlan(state, context, day), context)
  assert.deepEqual(groups.shifts.map(shiftSection), ['pending', 'cover', 'cover', 'confirmed'])
  assert.deepEqual(groups.waiting.map(serviceSection), ['waiting'])
  assert.equal(groups.review.length, 0)
  assert.equal(groups.confirmed.length, 1)
  assert.equal(groups.pending.length, 1)
  assert.equal(groups.cover.length, 2)
  for (const role of ['secretary', 'ministry_leader', 'parishioner'] as const) {
    const { state, context } = view(role)
    const visible = sundayGroups(sundayPlan(state, context, day), context)
    if (role !== 'ministry_leader') assert.equal(visible.shifts.length, 0, role)
    if (role !== 'secretary') assert.equal(visible.review.length + visible.waiting.length + visible.approved.length, 0, role)
  }
})
