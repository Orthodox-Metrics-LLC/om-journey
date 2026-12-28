import assert from 'node:assert/strict'
import test from 'node:test'
import { createState, demoContext, projectState } from '../src/chms/core.ts'
import { peopleModule } from '../src/chms/modules/people.ts'
import { chosenNames, extraNames, prayerHousehold, prayerSheets, sides } from '../src/chms/member-family/prayer-card.ts'

const actor = demoContext('parishioner')
const projected = () => projectState(createState([peopleModule]),[peopleModule],actor)

test('members choose their own names for prayer, including two people with the same name', () => {
  const state = projected()
  const roster = prayerHousehold(state,actor)
  assert.deepEqual(roster.map(r=>r.personId),['p009','p129','p249'])
  const first = new Map(roster.map(r=>[r.personId,r.names[0].name]))
  assert.deepEqual(chosenNames(roster,first),{living:['Peter','Irene'],departed:['Irene']})
  const baptismal = roster[0].names.find(item => item.label === 'Church name')!
  first.set('p009',baptismal.name)
  first.set('p129','someone else')
  assert.deepEqual(chosenNames(roster,first),{living:[baptismal.name,'Irene'],departed:[]})
  assert.deepEqual(chosenNames(roster,new Map()),{living:[],departed:[]})
  assert.doesNotMatch(JSON.stringify(roster),/example.invalid|202-555|FICTIONAL-OMR|markerId|householdId|birthDate/)
})

test('a role, one side of a household link, a directory row or a contradictory status cannot supply a name', () => {
  const state = projected()
  assert.deepEqual(prayerHousehold(state,demoContext('priest')),[])
  assert.deepEqual(prayerHousehold(state,{...actor,tenantId:'other'}),[])
  assert.deepEqual(prayerHousehold(createState([peopleModule]),actor),[])
  const home = state.collections.households.find(row => row.id === actor.householdId)!
  home.memberIds = home.memberIds.filter((id:string)=>id!=='p129')
  const child = state.collections.people.find(row=>row.id==='p249')!
  child.deceasedDate = '2026-02-14'
  assert.deepEqual(prayerHousehold(state,actor).map(row=>row.personId),['p009'])
  delete child.deceasedDate
  child.householdId = 'other'
  assert.deepEqual(prayerHousehold(state,actor).map(row=>row.personId),['p009'])
  home.memberIds = ['p129','p249']
  assert.deepEqual(prayerHousehold(state,actor),[])
})

test('Greek names, repeats and long names survive multi-card printing in the requested column and order', () => {
  const more = extraNames('  Μαρία,  Anna;\nAnna\r\n Γιώργος ')
  assert.deepEqual(more,{names:['Μαρία','Anna','Anna','Γιώργος'],error:''})
  assert.ok(extraNames('α'.repeat(61)).error)
  const list = {living:[...more.names,...Array.from({length:25},(_,i)=>'Living '+i)],departed:['Ж'.repeat(60),'Α'.repeat(60),'Άννα']}
  const pages = prayerSheets(list)
  assert.equal(pages.length,3)
  assert.deepEqual(pages[2].departed,[])
  for (const side of sides) assert.deepEqual(pages.flatMap(page=>page[side]),list[side])
  assert.deepEqual(prayerSheets({living:[],departed:[]}),[])
})
