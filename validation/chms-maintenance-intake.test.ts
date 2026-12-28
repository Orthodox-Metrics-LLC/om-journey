import test from 'node:test'
import assert from 'node:assert/strict'
import { applyCommand, createState, demoContext, projectState, type ChmsRole } from '../src/chms/core'
import { CHMS_MODULES } from '../src/chms/registry'
import { canOpenHandoff, handoffFor, maintenanceSummary, nextAction } from '../src/chms/intake/requests'
import { parishTasks } from '../src/chms/home/day'

function fixture() {
  let state = createState(CHMS_MODULES)
  let sequence = 0
  const perform = (role: ChmsRole, action: string, payload: Record<string, unknown>) => {
    const applied = applyCommand(state, CHMS_MODULES, demoContext(role), action, payload, 'maintenance-review-' + ++sequence)
    state = applied.state
    return applied.result.record!
  }
  const view = (role: ChmsRole) => {
    const context = demoContext(role)
    const visible = projectState(state, CHMS_MODULES, context)
    return { context, visible, tasks: parishTasks(visible, context) }
  }
  perform('operations', 'operations.syncCatalog', {
    facilities: [{ id: '105', tenant_id: state.tenantId, name: 'Cemetery', status: 'active' }],
    assets: [{ id: '209', tenant_id: state.tenantId, name: 'Cemetery gate', facility_id: '105', status: 'active', notes: 'Private repair details' }],
    vendors: [],
  })
  const submit = (urgency: string, assetId = '209') => perform('parishioner', 'workflows.submit', {
    formId: 'form-maintenance', personId: 'p009', data: { facilityId: '105', assetId, urgency, issue: 'Private family report' },
  })
  return { perform, view, submit }
}

test('the default coordinator can check repairs while the volunteer needs an explicit assignment', () => {
  const { submit, view, perform } = fixture()
  const { id } = submit('Urgent')
  const row = view('operations').visible.collections.submissions.find(record => record.id === id)!
  assert.equal(row.assigneeRole, 'operations')
  assert.equal(handoffFor(row).href, '/maintenance')
  for (const role of ['administrator', 'operations'] as const) assert.equal(canOpenHandoff(demoContext(role), row), true)
  for (const role of ['maintenance', 'secretary', 'treasurer', 'priest', 'council', 'parishioner', 'ministry_leader'] as const) {
    assert.equal(canOpenHandoff(demoContext(role), row), false, role)
  }
  assert.ok(!view('maintenance').visible.collections.submissions.some(record => record.id === id))
  perform('operations', 'workflows.assign', { id, assigneeRole: 'maintenance' })
  perform('maintenance', 'workflows.review', { id, decision: 'approve', reason: 'Review with the grounds team', expectedHistoryLength: 2 })
  const volunteer = view('maintenance')
  const assigned = volunteer.visible.collections.submissions.find(record => record.id === id)!
  assert.equal(nextAction(volunteer.context, assigned), 'Check maintenance tasks')
  assert.equal(nextAction(demoContext('operations'), assigned), 'Check maintenance tasks')
  assert.equal(nextAction(demoContext('secretary'), assigned), 'Coordinate follow-up')
  assert.equal(nextAction(demoContext('parishioner'), assigned), 'Await staff follow-up')
  assert.equal(canOpenHandoff(volunteer.context, { ...assigned, assigneeRole: 'operations' }), false)
  assert.equal(canOpenHandoff(volunteer.context, { ...assigned, tenantId: 'elsewhere' }), false)
  assert.throws(() => perform('maintenance', 'workflows.complete', {
    id, expectedHistoryLength: 3, relatedRecordId: '506', notes: 'No artificial link',
  }), /separate operations repository/)
  perform('maintenance', 'workflows.complete', { id, expectedHistoryLength: 3, notes: 'The team is checking the gate.' })
  const done = view('parishioner').visible.collections.submissions.find(record => record.id === id)!
  assert.equal(done.status, 'completed')
  assert.equal(done.relatedRecordId, '')
  assert.ok(!view('operations').tasks.some(task => task.href === '/forms/' + id))
})

test('home prioritizes urgent maintenance with a scoped resource name and no private description', () => {
  const { submit, view } = fixture()
  const routine = submit('Routine', '')
  const urgent = submit('Urgent')
  const { tasks, visible, context } = view('operations')
  const requests = tasks.filter(task => task.category === 'Requests')
  assert.deepEqual(requests.map(task => task.href), ['/forms/' + urgent.id, '/forms/' + routine.id])
  assert.match(requests[0].detail, /^Urgent · Cemetery gate · #\d+$/)
  assert.match(requests[1].detail, /^Routine · Cemetery · #\d+$/)
  assert.doesNotMatch(JSON.stringify(tasks), /Private|Peter Iris009|p009/)
  assert.ok(!view('maintenance').tasks.length)
  const row = visible.collections.submissions.find(item => item.id === urgent.id)!
  assert.equal(maintenanceSummary(visible, demoContext('parishioner'), row), undefined)
  assert.equal(maintenanceSummary(visible, { ...context, tenantId: 'elsewhere' }, row), undefined)
  const catalog = visible.settings.operationsCatalog
  catalog.assets[0].facility_id = 'elsewhere'
  assert.doesNotMatch(maintenanceSummary(visible, context, row)!.detail, /gate/)
  catalog.facilities[0].tenant_id = 'elsewhere'
  row.data.urgency = 'Private description'
  assert.doesNotMatch(maintenanceSummary(visible, context, row)!.detail, /Cemetery|Private/)
  row.schemaSnapshot = [{key:'urgency',type:'textarea'}]
  row.data.urgency = 'Urgent'
  assert.equal(maintenanceSummary(visible, context, row)!.urgent, false)
  delete visible.settings.operationsCatalog
  assert.doesNotMatch(maintenanceSummary(visible, context, row)!.detail, /Cemetery|105|209/)
})
