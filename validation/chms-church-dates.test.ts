import assert from 'node:assert/strict'
import test from 'node:test'
import { createState, demoContext, makeRow } from '../src/chms/core.ts'
import { churchDates } from '../src/chms/worship/church-dates.ts'

const member = demoContext('parishioner')
const event = (id:string, start:string, end:string, changes:Record<string,unknown> = {}) =>
  makeRow(id, {title:'Service '+id, start, end, status:'published', visibility:'public', ...changes})

test('church dates use civil overlap, respect midnight and omit unshared events even for staff', () => {
  const state = createState([])
  const start = '2026-11-21T15:00:00Z', end = '2026-11-21T17:00:00Z'
  state.collections.events = [
    event('late', start, end, {description:'private memo'}),
    event('early', '2026-11-21T04:00:00Z','2026-11-21T05:00:01Z'),
    event('previous', '2026-11-21T04:00:00Z','2026-11-21T05:00:00Z'),
    event('empty',start,start), event('draft',start,end,{status:'draft'}),
    event('private',start,end,{visibility:'private'}), event('missing',start,end,{visibility:undefined}),
    event('closed',start,end,{status:'cancelled'}), {...event('other',start,end),tenantId:'other'},
  ]
  for (const context of [demoContext('administrator'),member]) {
    const dates = churchDates(state,context,'new')
    assert.deepEqual(dates.map(row => row.start),['2026-11-15','2026-11-21','2026-11-30','2026-12-06','2026-12-25'])
    assert.deepEqual(dates[1].events.map(row => row.id), ['early','late'])
    assert.equal(dates[1].events[1].time,'10:00 AM')
    assert.deepEqual(dates[0].events.map(row => row.id), ['early','previous','late'])
    assert.doesNotMatch(JSON.stringify(dates), /private|draft|missing|closed|empty|other|memo/)
  }
  assert.deepEqual(churchDates(state,{...member,tenantId:'other'},'new'),[])
  assert.deepEqual(churchDates(state,demoContext('treasurer'),'new'),[])
})
test('comparing calendars never moves parish events or infers personal name-day matches', () => {
  const state = createState([])
  state.collections.events = [event('nativity','2026-12-25T14:00:00Z','2026-12-25T16:00:00Z')]
  state.collections.people = [makeRow('private-person',{firstName:'Andrew',lastName:'FamilySecret'})]
  const before = structuredClone(state)
  const old = churchDates(state,member,'old')
  assert.equal(old.at(-1)?.start,'2027-01-07')
  assert.equal(old.at(-1)?.events.length,0)
  assert.equal(old[0].events[0].id,'nativity')
  assert.equal(churchDates(state,member,'new').at(-1)?.events[0].id,'nativity')
  assert.doesNotMatch(JSON.stringify(old),/private-person|FamilySecret/)
  assert.deepEqual(state,before)
})
