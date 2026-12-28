import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createChmsService } from '../server/chms-api'
import { applyCommand, ChmsError, createState, DEMO_NOW, demoContext, projectState } from '../src/chms/core'
import { CHMS_MODULES } from '../src/chms/registry'

const modules = CHMS_MODULES.filter(m => ['people','ministries','events','communications','portal'].includes(m.id))
const office = demoContext('secretary'), other = demoContext('administrator'), member = demoContext('parishioner')
const family = {channel:'group',audienceKind:'household',audienceId:'h009'}
const message = { ...family, title:'Household note', body:'Fictional household update' }
const blocked = (error:unknown) => error instanceof ChmsError && error.status === 409 && !/p\d{3}|h\d{3}/.test(error.message)

function setup() {
  let state = createState(modules)
  const run = (action:string,payload:Record<string,unknown>,key='next-'+state.revision,actor=office) => {
    const result = applyCommand(state,modules,actor,action,payload,key)
    state = result.state
    return result.result
  }
  const preview = () => run('communications.preview',family,'review')
  const reviewed = preview()
  assert.deepEqual(reviewed.recipients.map((p:{personId:string}) => p.personId).sort(),['p009','p249'])
  const id = run('communications.compose',message).record!.id
  const confirm = {id,reviewId:reviewed.reviewId}
  const move = (person:string,householdId:string) => run('people.savePerson',{id:person,householdId})
  return { run, preview, reviewed, confirm, move, id, state:() => state }
}

for (const swap of [false,true]) {
  test('no silent ' + (swap ? 'same-size replacement' : 'growth') + ' between review and confirmation',() => {
    const {run,preview,reviewed,confirm,move,id,state} = setup()
    move('p024','h009')
    if (swap) move('p249','h024')
    const before = state()
    assert.throws(() => run('communications.send',{...confirm,eligibleCount:3,recipients:['p024']}),blocked)
    assert.equal(state(),before)
    assert.ok(!before.collections.deliveries.some(row => row.messageId === id))
    assert.equal(before.collections.messages.find(row => row.id === id)!.status,'draft')
    const fresh = preview()
    assert.equal(fresh.reviewRevision,state().revision)
    assert.notEqual(fresh.reviewId,reviewed.reviewId)
    assert.throws(() => run('communications.send',confirm),blocked)
    const sent = run('communications.send',{id,reviewId:fresh.reviewId})
    assert.equal(sent.deliveredCount,swap ? 2 : 3)
    assert.ok(state().collections.deliveries.some(row => row.messageId === id && row.personId === 'p024'))
  })
}

test('a successful review cannot be reused to confirm a different message, while a lost response can be recovered',() => {
  const {run,confirm,state} = setup()
  const send = () => run('communications.send',confirm,'sent')
  const first = send()
  const id = run('communications.compose',message).record!.id
  assert.throws(() => run('communications.send',{...confirm,id}),blocked)
  const revision = state().revision
  assert.deepEqual(send(),first)
  assert.equal(state().revision,revision)
  assert.ok(!state().collections.deliveries.some(row => row.messageId === id))
})

test('a withdrawal reduces eligibility at send time and is counted without publishing who left',() => {
  const {run,state} = setup()
  const email = {channel:'email',audienceKind:'ministry',audienceId:'m001'}
  run('people.preferences',{personId:'p009',emailConsent:true,smsConsent:false,directoryVisible:true,expectedPreferenceVersion:0},'in',member)
  const checked = run('communications.preview',email)
  const id = run('communications.compose',{...message,...email}).record!.id
  run('people.preferences',{personId:'p009',emailConsent:false,smsConsent:false,directoryVisible:true,expectedPreferenceVersion:1},'out',member)
  const result = run('communications.send',{id,reviewId:checked.reviewId})
  assert.equal(result.record!.reviewedCount,checked.eligibleCount)
  assert.equal(result.record!.recipientCount,checked.eligibleCount-1)
  assert.match(result.message,/1 fewer/)
  assert.doesNotMatch(result.message,/p009/)
  assert.ok(!state().collections.deliveries.some(row => row.messageId === id && row.personId === 'p009'))
  assert.ok(!projectState(state(),modules,member).collections.messages.some(row => row.id === id))
})

test('reviews require the same actor, channel, audience and an unexpired in-memory receipt',t => {
  const now = Date.now()
  const {run,id,confirm,state} = setup()
  assert.throws(() => run('communications.send',{id}),blocked)
  assert.throws(() => run('communications.send',{id,reviewId:'invented'}),blocked)
  assert.throws(() => run('communications.send',confirm,'other',other),blocked)
  for (const audience of [{...family,channel:'email'},{...family,audienceId:'h024'}]) {
    const review = run('communications.preview',audience)
    assert.throws(() => run('communications.send',{id,reviewId:review.reviewId}),blocked)
  }
  const queue = run('communications.previewDue',{})
  assert.throws(() => run('communications.send',{id,reviewId:queue.reviewId}),blocked)
  assert.throws(() => run('communications.deliverDue',{reviewId:confirm.reviewId}),blocked)
  assert.throws(() => applyCommand(structuredClone(state()),modules,office,'communications.send',confirm,'another-store'),blocked)
  t.mock.method(Date,'now',() => now + 31*60_000)
  assert.throws(() => run('communications.send',confirm),blocked)
  assert.throws(() => run('communications.deliverDue',{reviewId:queue.reviewId}),blocked)
})

test('queue checks the due list, blocks expanded audiences and preserves the other reviewed deliveries',() => {
  const {run,move,state} = setup()
  run('communications.cancel',{id:'msg003'})
  const draft = {...message,sendAt:DEMO_NOW}
  const familyId = run('communications.compose',draft).record!.id
  const old = run('communications.previewDue',{})
  const directId = run('communications.compose',{...draft,channel:'direct',audienceKind:'person',audienceId:'p009'}).record!.id
  assert.throws(() => run('communications.deliverDue',{reviewId:old.reviewId}),blocked)
  assert.throws(() => run('communications.deliverDue',{}),blocked)
  const checked = run('communications.previewDue',{})
  assert.equal(checked.items.length,2)
  assert.doesNotMatch(JSON.stringify(checked),/p009|p249|Household note/)
  move('p024','h009')
  const process = () => run('communications.deliverDue',{reviewId:checked.reviewId},'process')
  const result = process()
  assert.deepEqual(result.ids,[directId])
  assert.equal(result.failures.length,1)
  assert.equal(result.failures[0].id,familyId)
  assert.doesNotMatch(result.failures[0].reason,/p024/)
  assert.equal(state().collections.messages.find(row => row.id === familyId)!.status,'scheduled')
  assert.ok(!state().collections.deliveries.some(row => row.messageId === familyId))
  assert.deepEqual(process(),result)
  const current = run('communications.previewDue',{})
  move('p024','h024')
  const sent = run('communications.deliverDue',{reviewId:current.reviewId})
  assert.equal(sent.deliveredCount,2)
  assert.equal(state().collections.messages.find(row => row.id === familyId)!.reviewedCount,3)
  assert.ok(!JSON.stringify(state()).includes(current.reviewId))
})

test('serialized server checks current consent and membership, restarts need a review but confirmed retries survive',async () => {
  const dir = await mkdtemp(join(tmpdir(),'om-communications-review-'))
  const options = {modules,storagePath:join(dir,'fictional.json')}
  try {
    const service = createChmsService(options)
    const checked = await service.execute(office,'communications.preview',family,'check')
    const id = (await service.execute(office,'communications.compose',message,'write')).result.record!.id
    const input = {id,reviewId:checked.result.reviewId}
    const change = service.execute(office,'people.savePerson',{id:'p024',householdId:'h009'},'move')
    const blockedSend = service.execute(office,'communications.send',input,'confirm')
    await Promise.all([change,assert.rejects(blockedSend,blocked)])
    const preview = await service.execute(office,'communications.preview',family,'refresh')
    const refreshed = {id,reviewId:preview.result.reviewId}
    const resumed = createChmsService(options)
    await assert.rejects(resumed.execute(office,'communications.send',refreshed,'confirm'),blocked)
    const last = await resumed.execute(office,'communications.preview',family,'refresh')
    const confirm = {id,reviewId:last.result.reviewId}
    const result = await resumed.execute(office,'communications.send',confirm,'confirm')
    assert.equal(result.result.deliveredCount,3)
    const raw = await readFile(options.storagePath,'utf8')
    for (const value of [input.reviewId,refreshed.reviewId,confirm.reviewId]) assert.ok(!raw.includes(value))
    const saved = JSON.parse(raw)
    assert.deepEqual(Object.keys(saved.receipts.check.result),['message'])
    assert.doesNotMatch(JSON.stringify(saved.audit),/p009|p249/)
    const retry = await createChmsService(options).execute(office,'communications.send',confirm,'confirm')
    assert.equal(retry.state.revision,result.state.revision)
    assert.equal(retry.state.collections.deliveries.filter(row => row.messageId === id).length,3)
  } finally { await rm(dir,{recursive:true,force:true}) }
})
