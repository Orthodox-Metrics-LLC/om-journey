import test from 'node:test'
import assert from 'node:assert/strict'
import { applyCommand, createState, demoContext, projectState } from '../src/chms/core'
import { CHMS_MODULES } from '../src/chms/registry'
import { memberInbox } from '../src/chms/member/member-week'
import { inboxPreview, inboxText } from '../src/chms/member/inbox'

const member = demoContext('parishioner')
const fixture = () => createState(CHMS_MODULES)
const inbox = (state: ReturnType<typeof fixture>) => memberInbox(projectState(state, CHMS_MODULES, member), member)

test('the newest delivery wins a tied clock, including a draft sent after later messages', () => {
  const state = fixture()
  const { messages, deliveries, notifications } = state.collections
  const [news, direct] = messages
  messages.push({ ...direct, id: 'older-draft' }, { ...direct, id: 'new-draft' })
  for (const id of ['new-draft', 'older-draft']) {
    deliveries.push({ ...deliveries[0], id: 'del-' + id, messageId: id })
    notifications.push({ ...notifications[0], id: 'not-' + id, messageId: id, deliveryId: 'del-' + id })
  }
  const order = () => inbox(state).map(row => row.source)
  assert.deepEqual(order(), ['older-draft', 'new-draft', direct.id, news.id])
  messages.push({ ...news, id: 'bulletin' })
  assert.equal(order()[0], 'bulletin')
  news.sentAt = '2026-11-05T00:00:00Z'
  assert.equal(order()[0], news.id)
  notifications.at(-1)!.status = 'read'
  assert.equal(order().at(-1), 'older-draft')
  assert.equal(inbox(state).filter(item => !item.read).length, 4)
})

test('reading a public post once or twice keeps a single stable source and preserves private message counts', () => {
  const state = fixture()
  const publicPost = { ...state.collections.messages[0], id: 'bulletin' }
  state.collections.messages.push(publicPost)
  const read = (state: ReturnType<typeof fixture>, command: string) => applyCommand(state, CHMS_MODULES, member,
    'communications.markRead', { id: publicPost.id }, command).state
  assert.equal(inbox(state)[0].id, 'bulletin')
  const once = read(state, 'read-bulletin-once')
  const twice = read(once, 'read-bulletin-twice')
  for (const updated of [once, twice]) {
    const items = inbox(updated)
    assert.equal(items.length, 3)
    assert.equal(items.filter(item => !item.read).length, 2)
    assert.equal(items.filter(item => item.personal).length, 1)
    assert.equal(items[2].source, 'bulletin')
    assert.notEqual(items[2].id, 'bulletin')
    assert.equal(items[2].read, true)
  }
})

test('standalone updates keep their arrival order without surfacing another person or parish', () => {
  const state = fixture()
  const { notifications } = state.collections
  const standalone = { ...notifications[0], messageId: '', deliveryId: '' }
  notifications.push({ ...standalone, id: 'z-first' }, { ...standalone, id: 'a-second' },
    { ...standalone, id: 'other-person', personId: 'p001' },
    { ...standalone, id: 'foreign', tenantId: 'elsewhere' })
  const projected = projectState(state, CHMS_MODULES, member)
  assert.deepEqual(memberInbox(projected, member).map(item => item.id), ['a-second', 'z-first', 'not001', 'msg001'])
  assert.deepEqual(memberInbox(projected, { ...member, tenantId: 'elsewhere' }), [])
})

test('previews respect short messages and find text beyond the visible excerpt without altering the original', () => {
  assert.equal(inboxPreview('Thank you.\nSee you Sunday.', ''), null)
  assert.equal(inboxPreview('One\n\n\nTwo', ''), 'One Two')
  const bulletin = 'Parish week. ' + '🍞 '.repeat(140) + '\nBring the embroidered   cloth on Sunday.' + '\nThis is the end.'
  const preview = inboxPreview(bulletin, '')!
  assert.match(preview, /^Parish week\..*…$/)
  assert.doesNotMatch(preview, /cloth|[\uD800-\uDFFF]/u)
  assert.ok(Array.from(preview).length <= 134)
  const query = inboxText(' EMBROIDERED   CLOTH ')
  assert.ok(inboxText(bulletin).includes(query))
  const result = inboxPreview(bulletin, query)!
  assert.match(result, /embroidered cloth/)
  assert.match(result, /This is the end\.$/)
  assert.ok(bulletin.includes('embroidered   cloth'))
})
