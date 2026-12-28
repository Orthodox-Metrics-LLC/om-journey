import test from 'node:test'
import assert from 'node:assert/strict'
import { createState, demoContext, projectState, type ChmsRole } from '../src/chms/core'
import { CHMS_MODULES } from '../src/chms/registry'
import { matchesWorkspace, openDesks, workspaceActions } from '../src/chms/home/search'

function view(role: ChmsRole) {
  const context = demoContext(role)
  const state = projectState(createState(CHMS_MODULES), CHMS_MODULES, context)
  const paths = (query: string) => workspaceActions(state, context, query).map(row => row.path)
  return { state, context, paths }
}

test('active check-in follows the selected agenda day and projected role', () => {
  const { state, context, paths } = view('administrator')
  const [event] = openDesks(state, context)
  assert.match(event.title, /Wednesday/)
  state.collections.events.push({ ...event, id: 'hidden', tenantId: 'elsewhere' },
    { ...event, id: 'canceled', status: 'cancelled' }, { ...event, id: 'old', end: '2026-11-01T00:00:00Z' })
  for (const query of ['check in', 'check-in', 'Check‑In', 'CHECKIN', 'attendance', 'check in Wednesday']) {
    assert.deepEqual(paths(query), ['/events/' + event.id + '/check-in'])
  }
  assert.deepEqual(paths('Wednesday'), [])
  assert.deepEqual(openDesks(state, context, '2026-11-08'), [])
  assert.deepEqual(openDesks(state, demoContext('maintenance')), [])
  assert.deepEqual(workspaceActions(state, { ...context, tenantId: 'elsewhere' }, 'check in'), [])
  state.collections.events = []
  assert.deepEqual(paths('check-in'), ['/events'])
})

test('action search respects financial access and only offers explicit shortcuts', () => {
  const { paths } = view('administrator')
  assert.deepEqual(paths(''), [])
  assert.deepEqual(paths('baptism'), ['/orthodox/submit'])
  assert.deepEqual(paths('clergy appointment'), ['/orthodox/submit'])
  assert.deepEqual(paths('gift'), ['/stewardship/give'])
  assert.deepEqual(paths('deposit'), ['/stewardship/deposits'])
  assert.deepEqual(view('treasurer').paths('donation'), ['/stewardship/give'])
  const clergy = view('priest')
  assert.deepEqual(clergy.paths('gift'), ['/stewardship/giving'])
  assert.deepEqual(clergy.paths('deposit'), [])
  const office = view('secretary')
  assert.deepEqual(office.paths('gift'), [])
  assert.deepEqual(office.paths('deposit'), [])
  assert.deepEqual(view('maintenance').paths('check in'), [])
})

test('member aliases select existing member routes without adding staff actions', () => {
  const { paths } = view('parishioner')
  for (const query of ['donation', 'gift', 'baptism', 'check in', 'deposit']) assert.deepEqual(paths(query), [])
  const matches = (path: string, query: string) => matchesWorkspace({ path, label: '', group: '' }, query)
  assert.ok(matches('/my-parish/giving', 'donation'))
  assert.ok(matches('/my-parish/requests/service', 'baptism'))
  assert.ok(matches('/ministries', 'assignment'))
  assert.ok(matches('/remembrance', 'OM Cemetery'))
  assert.ok(!matches('/my-parish/giving', 'deposit'))
})
