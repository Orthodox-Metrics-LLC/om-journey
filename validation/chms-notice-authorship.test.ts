import test from 'node:test'
import assert from 'node:assert/strict'
import { applyCommand, createState, demoContext, projectState, type ChmsContext, type ChmsRow } from '../src/chms/core.ts'
import { peopleModule } from '../src/chms/modules/people.ts'
import { orthodoxModule } from '../src/chms/modules/orthodox.ts'
import { workflowsModule } from '../src/chms/modules/workflows.ts'
import { blankFilters, requestQueue } from '../src/chms/intake/requests.ts'
import { unreadUpdates } from '../src/chms/member/updates.ts'

const member = demoContext('parishioner'), priest = demoContext('priest'), office = demoContext('secretary')
const colleague = { ...office, actorId: 'other-office-reviewer' }
const modules = [peopleModule, workflowsModule, orthodoxModule]
const question = { formId: 'form-office-inquiry', personId: member.personId, data: { question: 'When is coffee hour?' } }
const service = { type: 'clergy_appointment', personId: member.personId, requestedDate: '2026-11-25' }

function fixture() {
  let state = createState(modules)
  return {
    send(actor: ChmsContext, action: string, payload: Record<string, unknown>) {
      const output = applyCommand(state, modules, actor, action, payload, 'notice-' + state.revision)
      state = output.state
      return output.result.record
    },
    view: (actor: ChmsContext) => projectState(state, modules, actor),
    get data() { return state.collections },
  }
}

function reads(row: ChmsRow) {
  for (const item of row.notifications) {
    for (const key of ['authorActorId', 'actorId', 'readBy', 'readByActorIds']) assert.ok(!(key in item), key)
  }
  return row.notifications.map((notice: ChmsRow) => notice.read)
}

test('office work keeps all history but reports new activity only to other actors', () => {
  const f = fixture()
  const { id, workflowRunId } = f.send(member, 'workflows.submit', question)!
  const run = (actor: ChmsContext) => f.view(actor).collections.workflowRuns.find(row => row.id === workflowRunId)!
  const unread = (actor: ChmsContext) => requestQueue(f.view(actor), actor, blankFilters).unread.get(id)
  assert.deepEqual(reads(run(member)), [true])
  assert.equal(unread(office), 1)
  const notice = run(office).notifications[0]
  f.send(office, 'workflows.acknowledge', { id, notificationId: notice.id })
  f.send(office, 'workflows.note', { id, visibility: 'staff', notes: 'Keep this staff note private.' })
  f.send(member, 'workflows.note', { id, notes: 'Please also confirm the meeting place.' })
  f.send(office, 'workflows.review', { id, decision: 'answer', expectedHistoryLength: 3, reason: 'In the hall at noon.' })

  assert.equal(unread(office), 1)
  assert.equal(unread(colleague), 4)
  assert.equal(unread(member), 1)
  assert.deepEqual(reads(run(office)), [true, true, false, true])
  assert.deepEqual(reads(run(member)), [true, true, false])
  assert.deepEqual(unreadUpdates(run(member)).map(row => row.event), ['completed'])
  assert.doesNotMatch(JSON.stringify(run(member)), /private|actorId|actorRole|recipientRole|demo-chms:secretary/i)
  assert.deepEqual(run(office).history.map((entry: ChmsRow) => entry.sequence), [1, 2, 3, 4])
  const saved = f.data.workflowRuns.find(row => row.id === workflowRunId)!
  assert.equal(saved.notifications.length, 7)
  assert.ok(saved.notifications.every((item: ChmsRow) => item.authorActorId))
  assert.deepEqual(saved.notifications.find((row:ChmsRow) => row.id === notice.id).readByActorIds, [office.actorId])
  assert.deepEqual(saved.notifications.at(-1).readByActorIds, [])
})

test('legacy workflow notices need an exact ordered match and retain explicit read acknowledgements', () => {
  const f = fixture()
  const { id } = f.send(member, 'workflows.submit', question)!
  f.send(office, 'workflows.note', { id, notes: 'Reply to the household' })
  f.send(member, 'workflows.note', { id, notes: 'Reply to the office' })
  f.send(office, 'workflows.note', { id, notes: 'Internal note', visibility: 'staff' })
  const source = f.data.workflowRuns.find(row => row.submissionId === id)!
  for (const notice of source.notifications) delete notice.authorActorId
  source.notifications[1].readByActorIds.push(office.actorId)
  const view = (actor: ChmsContext) => f.view(actor).collections.workflowRuns.find(row => row.id === source.id)!
  const original = structuredClone(source)
  assert.deepEqual(reads(view(office)), [true, true, false, true])
  assert.deepEqual(reads(view(member)), [true, false, true])
  assert.deepEqual(source, original)
  for (const disturb of [
    () => { source.history[0].actorId = '' },
    () => { source.history[1].sequence = 55 },
    () => { source.notifications[0].event = 'other' },
    () => { source.notifications[2].at = 'unmatched' },
    () => { source.notifications[4].recipientPersonId = 'p001' },
    () => { source.notifications[5].id = 'unmatched' },
    () => { source.history.pop() },
    () => { source.notifications[3].authorActorId = priest.actorId },
  ]) {
    Object.assign(source, structuredClone(original))
    disturb()
    assert.deepEqual(reads(view(office)), [true, false, false, false])
  }
})

test('worship notices separate a priest’s own question and a family’s own answer from genuine incoming activity', () => {
  const f = fixture()
  const { id } = f.send(member, 'orthodox.submitRequest', service)!
  const request = (actor: ChmsContext) => f.view(actor).collections.worshipRequests.find(row => row.id === id)!
  assert.deepEqual(reads(request(member)), [true])
  assert.deepEqual(reads(request(priest)), [false])
  const note = request(priest).notifications[0]
  f.send(priest, 'orthodox.readNotification', { collection:'worshipRequests', id, notificationId:note.id })
  f.send(priest, 'orthodox.reviewRequest', {
    id, expectedHistoryLength:1, decision:'request_information', question:'Could you confirm the date?', notes:'Internal routing note.',
  })
  assert.deepEqual(reads(request(priest)), [true,true])
  assert.deepEqual(reads(request(member)), [true,false])
  const questionId = request(member).correspondence.at(-1).id
  f.send(member, 'orthodox.replyRequest', { id, questionId, message:'Yes, that date works.' })
  assert.deepEqual(reads(request(member)), [true,false,true])
  assert.deepEqual(reads(request(priest)), [true,true,false])
  assert.deepEqual(reads(request(office)), [false,false])
  assert.equal(request(member).history.length,3)
  assert.doesNotMatch(JSON.stringify(request(member)), /Internal routing note|authorActorId|demo-chms:priest/)
  const source = f.data.worshipRequests.find(row => row.id === id)!
  for (const notice of source.notifications) delete notice.authorActorId
  assert.deepEqual(reads(request(member)), [true,false,true])
  assert.deepEqual(reads(request(priest)), [true,true,false])
  source.notifications[1].id = 'legacy-gap'
  assert.deepEqual(reads(request(member)), [false,false,false])
  assert.deepEqual(reads(request(priest)), [true,false,false])
  f.send(priest, 'orthodox.reviewRequest', { id, expectedHistoryLength:3, decision:'triage', notes:'Detailed review.' })
  assert.deepEqual(reads(request(priest)), [true,false,false,true])
  assert.deepEqual(reads(request(member)), [false,false,false,false])
})
