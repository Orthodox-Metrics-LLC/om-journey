import test from 'node:test'
import assert from 'node:assert/strict'
import { applyCommand, ChmsError, createState, DEMO_NOW, demoContext, projectState } from '../src/chms/core'
import { communicationsHistoryCsv } from '../src/chms/modules/communications'
import { currentLeader } from '../src/chms/modules/ministry-scope'
import { CHMS_MODULES } from '../src/chms/registry'

const modules = CHMS_MODULES.filter(m => ['people','ministries','events','communications','portal'].includes(m.id))
const secretary = demoContext('secretary'), admin = demoContext('administrator'), leader = demoContext('ministry_leader')
const choir = { channel:'ministry_announcement', audienceKind:'ministry', audienceId:'m001' }
const draft = { ...choir, title:'Fictional choir plan', body:'Rehearsal for the fictional parish.' }
const denied = (error: unknown) => error instanceof ChmsError && [403,409].includes(error.status)
function fixture() {
  let state = createState(modules)
  function run(action:string, input:Record<string,unknown>, key='next-' + state.revision, context=leader) {
    const item = applyCommand(state,modules,context,action,input,key)
    state = item.state
    return item.result
  }
  const view = (role=leader) => projectState(state,modules,role)
  const preview = () => run('communications.preview',choir,'preview')
  const write = () => run('communications.compose',draft,'compose')
  assert.equal(currentLeader(view(),leader),true)
  const checked = preview()
  assert.equal(checked.eligibleCount,5)
  const id = write().record!.id
  const deliver = () => run('communications.send',{ id,reviewId:checked.reviewId },'send')
  assert.equal(deliver().deliveredCount,5)
  const cancellation = run('communications.compose',draft).record!.id
  const cancel = () => run('communications.cancel',{ id:cancellation },'cancel')
  cancel()
  const template = () => run('communications.saveTemplate',{ ...draft, name:'Choir plan' },'template')
  template()
  run('communications.compose',{ ...draft, sendAt:DEMO_NOW })
  const reviewQueue = () => run('communications.previewDue',{},'queue')
  const due = reviewQueue()
  const queue = () => run('communications.deliverDue',{reviewId:due.reviewId},'due')
  assert.equal(queue().deliveredCount,5)
  const mark = () => run('communications.markRead',{id},'read')
  mark()
  return { run, view, id, preview, mark, deliver, retries:[preview,write,deliver,cancel,template,reviewQueue,queue], raw:() => state }
}

for (const reason of ['inactive','transferred','deceased','reassigned','roster removed','ministry closed']) {
  test('a leader who is ' + reason + ' cannot preview, manage, export or retry former team work', () => {
    const { run,view,id,mark,retries,raw } = fixture()
    const before = raw().revision
    for (const retry of retries) retry()
    assert.equal(raw().revision,before)
    assert.equal(view().collections.deliveries.length,10)
    if (reason === 'inactive') run('people.savePerson',{ id:'p006',status:'inactive',reason:'Fictional deactivation' },'change',secretary)
    else if (reason === 'reassigned') run('ministries.update',{ id:'m001',leaderPersonId:'p003' },'change',admin)
    // Also protect imported or previously persisted states with outdated role/volunteer fields.
    else if (reason === 'ministry closed') raw().collections.ministries.find(m => m.id === 'm001')!.status = 'inactive'
    else if (reason === 'roster removed') raw().collections.volunteers.find(v => v.ministryId === 'm001' && v.personId === leader.personId)!.status = 'inactive'
    else raw().collections.people.find(p => p.id === leader.personId)!.status = reason
    const revision = raw().revision
    for (const retry of retries) assert.throws(retry,denied)
    assert.throws(() => run('communications.preview',choir),denied)
    assert.throws(() => run('communications.compose',draft),denied)
    assert.throws(() => run('communications.send',{ id }),denied)
    assert.throws(() => run('communications.deliverDue',{}),denied)
    const result = view()
    assert.equal(currentLeader(result,leader),false)
    assert.equal(result.collections.ministries.length,0)
    assert.equal(result.collections.templates.length,0)
    assert.ok(result.collections.messages.every(m => !m.ownerActorId && !m.audienceId))
    assert.ok(result.collections.deliveries.every(d => d.personId === leader.personId))
    assert.doesNotMatch(communicationsHistoryCsv(result.collections.deliveries),/p009/)
    assert.ok(!result.audit.some(e => e.action.startsWith('communications.') && e.action !== 'communications.markRead'))
    if (['inactive','transferred','deceased'].includes(reason)) {
      assert.throws(mark,denied)
      assert.equal(result.collections.deliveries.length,0)
      assert.equal(result.collections.notifications.length,0)
    } else {
      // An active person still has the copy they received in their own inbox.
      assert.equal(result.collections.deliveries.length,2)
      mark()
    }
    assert.equal(raw().revision,revision)
    for (const staff of [secretary,admin]) assert.equal(view(staff).collections.deliveries.filter(d => d.messageId === id).length,5)
    assert.ok(view(admin).audit.some(e => e.action === 'communications.send' && e.recordIds.includes(id)))
  })
}

test('when another recipient leaves, previews recalculate and history stays inside the current team', () => {
  const { run,view,preview,deliver } = fixture()
  const direct = { ...draft, channel:'direct', audienceKind:'person', audienceId:'p009' }
  const save = () => run('communications.compose',direct,'direct')
  const id = save().record!.id
  run('people.savePerson',{id:'p009',status:'inactive',reason:'Fictional deactivation'},'change',secretary)
  const result = preview()
  assert.equal(result.eligibleCount,4)
  assert.doesNotMatch(JSON.stringify(result),/p009/)
  assert.throws(save,denied)
  assert.throws(() => run('communications.compose',direct),denied)
  assert.throws(() => run('communications.send',{id}),denied)
  assert.ok(!view().audit.some(e => e.recordIds.includes(id)))
  assert.doesNotMatch(communicationsHistoryCsv(view().collections.deliveries),/p009/)
  assert.equal(view().collections.deliveries.length,8)
  assert.equal(deliver().deliveredCount,5)
  assert.ok(view(secretary).collections.messages.some(m => m.id === id))
  assert.equal(view(secretary).collections.deliveries.length,11)
})
