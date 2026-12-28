import assert from 'node:assert/strict'
import test from 'node:test'
import { sectionGroups, sectionPins } from '../src/chms/heritage/section-stops'
import { type GravePlan } from '../src/chms/heritage/remembrance'

const location = (focus:number,section='One') => ({
  location: {section, row:'1', plot:String(focus+1), grave:'A', plan:{
    width:420, height:310, gate:200, paths:[], focus,
    outlines:[80,310,270,5].map(x=>({x,y:100,w:20,h:24,rotation:-9})),
  } as GravePlan},
})

test('an overview uses only the selected centres within the same section drawing', () => {
  const left = location(0), right = location(1)
  const groups = sectionGroups([right,location(0,'Two'),left])
  assert.equal(groups.length,2)
  assert.deepEqual(groups[0].drawing?.pins,[{left:320/420,top:112/310},{left:90/420,top:112/310}])
  assert.deepEqual(groups[0].items,[right,left])
  assert.equal(groups[1].drawing,undefined)
})

test('ambiguous, clipped, crowded or inconsistent plans keep individual stops without combining them', () => {
  const first = location(0), last = location(1)
  for (const other of [first,location(1,'Another'),location(3),location(5),location(1.5)]) {
    assert.equal(sectionPins([first,other]),undefined)
  }
  assert.equal(sectionPins([last,location(2)]),undefined)
  assert.equal(sectionPins([first,{location:{...last.location,plan:undefined}}]),undefined)
  last.location.plan.gate++
  assert.equal(sectionPins([first,last]),undefined)
  last.location.plan.gate--
  last.location.plan.outlines[0].rotation = 1
  const [group] = sectionGroups([first,last])
  assert.equal(group.drawing,undefined)
  assert.equal(group.items.length,2)
})
