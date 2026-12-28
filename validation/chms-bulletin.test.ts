import test from 'node:test'
import assert from 'node:assert/strict'
import { createState, demoContext, type ChmsRole } from '../src/chms/core'
import { CHMS_MODULES } from '../src/chms/registry'
import { issueContent, issueSunday, weekListings } from '../src/chms/communications/week'
import { startDraft } from '../src/chms/communications/desk'

const sunday = '2026-11-08'
const secretary = demoContext('secretary')

test('the Sunday page and handout use the same bounded week and reject impossible dates', () => {
  for (const invalid of ['2026-11-09', '2026-11-01', '2027-02-29', '2027-11-14', 'nonsense', '']) {
    assert.equal(issueSunday(invalid), sunday)
  }
  assert.equal(issueSunday('2027-01-03'), '2027-01-03')
})

test('only published parish events appear, without other calendar fields or household data', () => {
  const state = createState(CHMS_MODULES)
  const event = state.collections.events[0]
  state.collections.events.push(...[
    { status: 'draft' }, { visibility: 'private' }, { tenantId: 'foreign' }, { start: 'not a date' },
  ].map((change, i) => ({ ...event, ...change, id: 'excluded' + i, title: 'Excluded event' })))
  event.description = 'Confidential detail'
  const rows = weekListings(state, secretary, sunday)
  assert.equal(rows.length, 5)
  assert.deepEqual(rows[0], { day: sunday, id: 'e001', title: 'Divine Liturgy', time: '9:00 AM' })
  assert.doesNotMatch(JSON.stringify(rows), /Excluded event|Confidential detail|Catechumen class|Alder001|p001|requested/)
  assert.deepEqual(weekListings(state, { ...secretary, tenantId: 'other' }, sunday), [])
  for (const actor of ['parishioner', 'operations', 'treasurer', 'ministry_leader'] as ChmsRole[]) {
    assert.deepEqual(weekListings(state, demoContext(actor), sunday), [])
  }
})

test('Sunday and Saturday boundaries follow local instants including the daylight saving transition', () => {
  const state = createState(CHMS_MODULES)
  const ref = state.collections.events[0]
  state.collections.events = ['2027-03-21T04:00:00Z','2027-03-21T03:59:00Z','2027-03-14T04:59:00Z','2027-03-14T05:00:00Z']
    .map((start,i) => ({ ...ref, id:'date' + i, start }))
  const listings = weekListings(state, secretary, '2027-03-14')
  assert.deepEqual(listings.map(row => [row.day, row.time]), [['2027-03-14','12:00 AM'], ['2027-03-20','11:59 PM']])
})

test('the message copies the editor selection without inheriting schedule, audience details or publication', () => {
  const state = createState(CHMS_MODULES)
  const listings = weekListings(state, secretary, sunday).filter(row => row.id !== 'e001')
  const issue = issueContent(sunday, listings, {welcome:' Welcome! ', notice:' Help pack supplies. '})
  const draft = startDraft(secretary, { type:'bulletin', issue: { title: issue.title, body: issue.body } })
  assert.equal(draft.audienceKind, 'all')
  assert.equal(draft.sendAt, '')
  assert.equal(draft.channel, 'bulletin')
  assert.match(draft.body, /^Welcome![\s\S]*Sunday school[\s\S]*Parish news\nHelp pack supplies\.$/)
  assert.doesNotMatch(draft.body, /Divine Liturgy|e001|Alder|Catechumen/)
  assert.equal(issueContent(sunday, [], { welcome:' ', notice:'' }).body, '')
})
