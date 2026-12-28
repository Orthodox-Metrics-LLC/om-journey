import assert from 'node:assert/strict'
import test from 'node:test'
import { createState, demoContext, projectState } from '../src/chms/core.ts'
import { contactColumns, directoryListings, filterListings, sharedColumns } from '../src/chms/family/member-directory.ts'
import { peopleModule } from '../src/chms/modules/people.ts'

const member = demoContext('parishioner')
const projected = () => projectState(createState([peopleModule]),[peopleModule],member)

test('parish directory searches only shared names and opted-in contacts, including the member', () => {
  const state = projected()
  const entries = directoryListings(state,member,false)
  const find = (query:string) => filterListings(entries,query,'','last').map(row => row.id)
  assert.equal(entries.length,138)
  assert.equal(filterListings(entries,'','shared','church').length,46)
  assert.deepEqual(find('Nícholas Cedar003'),['p003'])
  assert.deepEqual(find('Cedar003 Gabriel'),['p123','p003'])
  assert.deepEqual(find('2025550103'),['p003'])
  assert.deepEqual(find('fictional.person1@example.invalid'),[])
  assert.deepEqual(find('Irene Iris009'),[])
  assert.deepEqual(find('p003'),[])
  assert.equal(entries.find(row => row.id === 'p009')?.hint,'You')
  const grid = sharedColumns(entries)
  assert.deepEqual(grid[0],['First name','Last name','Church name','Email','Phone'])
  assert.deepEqual(grid.find(row => row[0] === 'Alexis' && row[1] === 'Alder001'),['Alexis','Alder001','Theodore','',''])
  assert.equal(grid.length,139)
  assert.doesNotMatch(JSON.stringify(grid),/p009|fictional\.person129|staffNotes|Departed|Irene","Iris009/)
  const named = sharedColumns(filterListings(entries,'Alexis Alder001','','first'))
  assert.deepEqual(named[0],['First name','Last name','Church name'])
})

test('same-name relatives have distinct profiles, while household-only and contact opt-outs cannot be exported', () => {
  const state = projected()
  const home = directoryListings(state,member,true)
  assert.equal(home.length,3)
  assert.ok(home.every(row => !row.email && !row.phone))
  assert.deepEqual(home.filter(row => row.name === 'Irene Iris009').map(row => [row.id,row.hint]),
    [['p129','Departed'],['p249','Family member']])
  assert.deepEqual(sharedColumns(home),[])
  const person = state.collections.people.find(row => row.id === member.personId)!
  person.directoryContactVisible = false
  const own = directoryListings(state,member,false).find(row => row.id === member.personId)!
  assert.equal(own.email + own.phone,'')
  person.directoryVisible = false
  state.collections.people.unshift({...person,projection:'directory',directoryVisible:true})
  assert.ok(directoryListings(state,member,false).every(row => row.id !== member.personId))
})

test('identity, roster and tenant checks keep projected directory rows in scope', () => {
  const state = projected()
  const person = state.collections.people.find(row => row.id === 'p003')!
  state.collections.people.push({...person},{...person,id:'p601'},{...person,id:'p602',tenantId:'other'},
    {...person,id:'p603',projection:'donor'}, {...person,id:'p604',firstName:'',lastName:''})
  const names = directoryListings(state,member,false).filter(row => row.name === 'Nicholas Cedar003')
  assert.deepEqual(names.map(row => [row.id,row.hint]),[['p003','Listing 1 of 2'],['p601','Listing 2 of 2']])
  assert.equal(directoryListings(state,member,false).length,139)
  person.directoryContactVisible = false
  assert.equal(directoryListings(state,member,false).find(row => row.id === 'p003')?.email,'')
  for (const role of ['administrator','treasurer'] as const) {
    assert.deepEqual(directoryListings(state,demoContext(role),false),[])
  }
  state.collections.households[0].memberIds = ['p249']
  assert.deepEqual(directoryListings(state,member,false),[])
  assert.deepEqual(directoryListings(state,member,true),[])
})

test('mixed role exports keep private household details out of directory and donor lists', () => {
  const state = createState([peopleModule])
  for (const role of ['council','ministry_leader','operations','treasurer'] as const) {
    const context = demoContext(role)
    const rows = projectState(state,[peopleModule],context).collections.people
    const contacts = rows.filter(row => row.projection !== 'family')
    const grid = contactColumns(rows,context)
    assert.equal(grid.length,contacts.length + 1)
    assert.ok(grid[0].every(key => ['First name','Last name','Church name','Phone','Email'].includes(key)))
    assert.deepEqual(grid,contactColumns(contacts,context))
    const mixed = [
      {...rows[0],projection:'family',email:'family@example.invalid'},
      {...rows[0],projection:'donor_contact',email:'donor@example.invalid'},
      {...rows[0],projection:'directory',directoryVisible:false,email:'private@example.invalid'},
      {...rows[0],projection:'directory',directoryVisible:true,directoryContactVisible:false,email:'withheld@example.invalid'},
      {...rows[0],projection:'directory',tenantId:'other',email:'other@example.invalid'},
    ]
    const text = JSON.stringify(contactColumns(mixed,context))
    assert.doesNotMatch(text,/family@|private@|withheld@|other@/)
    assert.equal(text.includes('donor@'),role === 'treasurer')
  }
})
