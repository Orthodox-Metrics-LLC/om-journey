import assert from 'node:assert/strict'
import test from 'node:test'
import { createState, demoContext, projectState } from '../src/chms/core.ts'
import { peopleModule } from '../src/chms/modules/people.ts'
import { familyIndex, familyQuery, possibleMatches } from '../src/chms/family/welcome.ts'

test('directory and welcome find phone numbers in either format and keep separate fields separate', () => {
  const people = createState([peopleModule]).collections.people
  const formats = ['6465550176', '(646) 555-0176', '+1 646.555.0176', '1-646-555-0176']
  for (const phone of formats) {
    const person = { ...people[0], phone }
    for (const input of formats) {
      assert.equal(familyQuery(input)(familyIndex([phone])), true)
      assert.deepEqual(possibleMatches([person], { phone: input })[0]?.by, ['phone'])
    }
    assert.equal(familyQuery('555 0176')(familyIndex([phone])), true)
  }
  assert.equal(familyQuery('6465550176')(familyIndex(['646', '5550176'])), false)
  assert.equal(familyQuery('+30 210 555 0176')(familyIndex(['+30 (210) 555-0176'])), true)
})

test('search accepts names in either order and matches only fields included by the caller', () => {
  const index = familyIndex(['Máría', 'Del Castillo', 'Example household', 'mary@example.invalid'])
  assert.equal(familyQuery('CASTILLO  maria')(index), true)
  assert.equal(familyQuery('Example   maría')(index), true)
  assert.equal(familyQuery('mary@example.invalid')(index), true)
  assert.equal(familyQuery('Maria Nikolaou')(index), false)
  const state = createState([peopleModule])
  const member = state.collections.people[0]
  member.phone = '(646) 555-0176'
  member.directoryVisible = true
  member.directoryContactVisible = false
  const portal = projectState(state, [peopleModule], demoContext('parishioner'))
  const profile = portal.collections.people.find(row => row.id === member.id)!
  assert.equal(profile.projection, 'directory')
  assert.equal(familyQuery('6465550176')(familyIndex([profile.firstName, profile.lastName, profile.phone])), false)
})
