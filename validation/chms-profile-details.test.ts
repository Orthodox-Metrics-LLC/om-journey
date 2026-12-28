import assert from 'node:assert/strict'
import test from 'node:test'
import { createState, demoContext, makeRow } from '../src/chms/core.ts'
import { peopleModule, peopleProjection } from '../src/chms/modules/people.ts'
import { householdHints, profileContacts } from '../src/chms/family/profile-details.ts'

test('only same-name relatives receive a hint, with active roles and projected years', () => {
  const { households, people, relationships } = createState([peopleModule]).collections
  const hints = householdHints(households.find(row => row.id === 'h043'), people, relationships)
  assert.deepEqual([...hints], [['p163', 'Born 1981'], ['p283', 'Child of Nicholas · Born 2015']])
  const home = households.find(row => row.id === 'h003')
  assert.equal(householdHints(home, people, relationships).get('p123'), 'Spouse of Nicholas · Born 1991')
  assert.equal(householdHints(home, people.filter(row => row.id !== 'p243'), relationships).size, 0)
  const noPrimary = people.filter(row => row.id !== 'p003')
  assert.equal(householdHints(home, noPrimary, relationships).get('p123'), 'Born 1991')
})

test('only indistinguishable entries need IDs and unrelated or unprojected details are ignored', () => {
  const home = makeRow('h500', { anchorPersonId: 'p500' })
  const first = makeRow('p500', { firstName: 'Elena', lastName: 'Roberts', householdId: home.id })
  const second = { ...first, id: 'p501', firstName: ' elena ', birthDate: '1990-03-04' }
  const third = { ...second, id: 'p502', birthDate: '1990-05-04' }
  const fourth = { ...second, id: 'p503', birthDate: '1999-04-01' }
  const hidden = { ...third, id: 'p504', projection: 'donor_contact' }
  const members = [first, second, third, fourth, hidden, { ...third, id: 'p505', householdId: 'h501' }, { ...third, id: 'p506', tenantId: 'other' }]
  const hints = householdHints(home, members, [])
  assert.deepEqual([...hints], [
    ['p500', 'Primary member'], ['p501', 'Born 1990 · p501'], ['p502', 'Born 1990 · p502'], ['p503', 'Born 1999'],
  ])
  assert.equal(householdHints({ ...home, projection: 'donor_household' }, members, []).size, 0)
  assert.equal(householdHints(home, [first, { ...second, birthDate: 'invalid' }], []).get(second.id), 'p501')
})

test('copy shortcuts require an active adult and explicit permission per channel', () => {
  const adult = makeRow('p003', {
    birthDate: '2008-11-04', status: 'active', email: 'office@example.invalid', phone: '202-555-0102',
    emailConsent: true, smsConsent: true, householdId: 'h003',
  })
  const context = demoContext('secretary')
  const email = { label: 'Email', value: adult.email }, phone = { label: 'Phone', value: adult.phone }
  assert.deepEqual(profileContacts(adult, context), [email, phone])
  assert.deepEqual(profileContacts({ ...adult, smsConsent: false }, context), [email])
  assert.deepEqual(profileContacts({ ...adult, emailConsent: false }, context), [phone])
  for (const change of [
    { birthDate: '' }, { birthDate: '2008-11-05' }, { birthDate: '1981-02-29' }, { birthDate: undefined },
    { status: 'deceased' }, { deceasedDate: '2026-01-01' }, { status: 'transferred' }, { status: 'inactive' },
    { tenantId: 'other' }, { projection: 'directory' }, { projection: 'donor_contact' },
    { emailConsent: 'false', smsConsent: undefined }, { email: 'a', phone: '--- +++' },
  ]) assert.deepEqual(profileContacts({ ...adult, ...change }, context), [], JSON.stringify(change))
})

test('non-staff contact controls are confined to their own family projection', () => {
  const state = createState([peopleModule])
  const parishioner = demoContext('parishioner')
  const { people, households, relationships } = peopleProjection(state, parishioner)
  const self = people!.find(row => row.id === parishioner.personId)!
  const directory = people!.find(row => row.projection === 'directory' && row.email)!
  assert.ok(directory.email)
  assert.deepEqual(profileContacts(directory, parishioner), [])
  assert.equal(profileContacts(self, parishioner).length, 1)
  assert.deepEqual(profileContacts(self, demoContext('treasurer')), [])
  assert.deepEqual(profileContacts(state.collections.people[8], parishioner), [])
  const hints = householdHints(households![0], people!, relationships!)
  assert.deepEqual([...hints.keys()], ['p129', 'p249'])
})
