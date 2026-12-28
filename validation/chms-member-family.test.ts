import assert from 'node:assert/strict'
import test from 'node:test'
import { applyCommand, createState, demoContext, projectState } from '../src/chms/core.ts'
import { peopleModule } from '../src/chms/modules/people.ts'
import { portalSummary } from '../src/chms/modules/portal.ts'
import { changesFor, correctionPayload, currentMember, detailLabel, directoryEffect, directoryStatus, privacyPayload, savedSettings } from '../src/chms/member-family/details.ts'
import { familyRemembrance } from '../src/chms/member-family/family-remembrance.ts'

const modules = [peopleModule]
const member = demoContext('parishioner')

test('the correction preview matches the trimmed request, including explicit removals and omitted private fields', () => {
  const person = currentMember(createState(modules), member, member.personId)
  const draft = { email: '   ', phone: ' 202-555-0502 ', birthDate: '1985-05-10', firstName: person.firstName, directoryVisible: true, staffNotes: 'Not allowed' }
  const changes = changesFor(person, draft)
  assert.deepEqual(changes.map(row => [row.label, row.before, row.after]), [
    ['Email', person.email, ''], ['Phone', person.phone, '202-555-0502'], ['Birth date', person.birthDate, '1985-05-10'],
  ])
  assert.equal(detailLabel('birthDate', changes[2].after), 'May 10, 1985')
  assert.equal(detailLabel('birthDate', ''), '')
  const payload = correctionPayload(person, draft, '  Correct contact information  ', person)
  assert.deepEqual(payload, { personId: person.id, changes: { email: '', phone: '202-555-0502', birthDate: '1985-05-10' }, reason: 'Correct contact information' })
  assert.throws(() => correctionPayload(person, { firstName: '  ' + person.firstName }, 'Typo', person), /at least one/)
  assert.throws(() => correctionPayload(person, draft, '  ', person), /why/)
  assert.throws(() => correctionPayload(person, { lastName: ' ' }, 'Typo', person), /Last name is required/)
})

test('a correction for a child stays visible and pending until a different staff member reviews it', () => {
  const state = createState(modules)
  const child = currentMember(projectState(state, modules, member), member, 'p249')
  const payload = correctionPayload(child, { baptismalName: 'Anna' }, 'Name transcribed incorrectly', child)
  const posted = applyCommand(state, modules, member, 'people.requestCorrection', payload, 'child-correction')
  const retry = applyCommand(posted.state, modules, member, 'people.requestCorrection', payload, 'child-correction')
  const waiting = portalSummary(projectState(retry.state, modules, member), member)
  assert.equal(waiting.corrections.length, 1)
  assert.equal(waiting.corrections[0].status, 'pending')
  assert.equal(waiting.corrections[0].personId, child.id)
  assert.equal(waiting.corrections[0].changes.baptismalName, 'Anna')
  assert.ok(!('before' in waiting.corrections[0]))
  assert.equal(waiting.family.find(row => row.id === child.id)?.baptismalName, child.baptismalName)
  const approved = applyCommand(posted.state, modules, demoContext('secretary'), 'people.reviewCorrection', {
    id: waiting.corrections[0].id, decision: 'approve', reason: 'Spelling verified',
  }, 'review-correction')
  const final = portalSummary(projectState(approved.state, modules, member), member)
  assert.equal(final.family.find(row => row.id === child.id)?.baptismalName, 'Anna')
  assert.equal(final.corrections[0].reviewReason, 'Spelling verified')
  assert.equal(final.corrections[0].status, 'approved')
})

test('a broader staff projection never permits a personal draft for another household or an outdated record', () => {
  const state = createState(modules)
  const staff = demoContext('secretary')
  assert.throws(() => currentMember(state, staff, member.personId), /household/)
  const person = currentMember(state, member, 'p249')
  assert.throws(() => correctionPayload(person, { phone: '202-555-0302' }, 'New phone', { ...person, phone: '202-555-9999' }), /changed/)
  assert.throws(() => privacyPayload(person, savedSettings(person), { ...person, directoryContactVisible: !person.directoryContactVisible }), /changed/)
  state.collections.households.find(row => row.id === person.householdId)!.memberIds = [member.personId]
  assert.throws(() => currentMember(state, member, person.id), /household/)
})

test('directory previews reflect eligibility and office-managed contact visibility independently of messaging consent', () => {
  const state = createState(modules)
  const person = currentMember(state, member, member.personId)
  const child = currentMember(state, member, 'p249')
  assert.equal(directoryStatus(person, false).listing, 'Hidden')
  assert.equal(directoryStatus(person, true).listing, 'Name, email and phone')
  assert.equal(directoryStatus({ ...person, directoryContactVisible: false }, true).listing, 'Name only')
  for (const privatePerson of [child, { ...person, birthDate: '' }, { ...person, status: 'inactive' }]) {
    assert.equal(directoryStatus(privatePerson, true).listing, 'Hidden')
  }
  const draft = { ...savedSettings(person), directoryVisible: false, emailConsent: false, smsConsent: true, directoryContactVisible: false }
  const payload = privacyPayload(person, draft, person)
  assert.deepEqual(payload, { personId: person.id, scope: 'family', expectedPreferenceVersion: 0, directoryVisible: false, emailConsent: false, smsConsent: true })
  const updated = applyCommand(state, modules, member, 'people.preferences', payload, 'private')
  assert.equal(currentMember(updated.state, member, member.personId).directoryContactVisible, person.directoryContactVisible)
  assert.deepEqual(savedSettings(currentMember(updated.state, member, child.id)), savedSettings(child))
})

test('birth date corrections warn about directory exposure only when listing status would change', () => {
  const person = currentMember(createState(modules), member, member.personId)
  assert.match(directoryEffect(person, { birthDate: '' }), /hide the profile/)
  assert.match(directoryEffect({ ...person, birthDate: '' }, { birthDate: person.birthDate }), /name, email and phone/)
  assert.equal(directoryEffect({ ...person, directoryVisible: false }, { birthDate: '' }), '')
  assert.equal(directoryEffect(person, { birthDate: '1988-10-18' }), '')
})

test('the departed profile offers only prayer names and a date, never an external or internal identity', () => {
  const state = projectState(createState(modules), modules, member)
  const departed = currentMember(state, member, 'p129')
  assert.equal(familyRemembrance(currentMember(state, member, 'p249')),undefined)
  assert.deepEqual(familyRemembrance({...departed, recordId:'private', plot:'private'}),{
    options:[{name:'Irene',label:'First name'},{name:'Matthew',label:'Church name'}],
    date:'2027-08-12',label:'First anniversary',needsReview:false,
  })
  assert.throws(() => privacyPayload(departed, savedSettings(departed), departed),/departed/)
  assert.deepEqual(correctionPayload(departed,{firstName:'Irini'},'Name correction',departed).changes,{firstName:'Irini'})
})

test('a recent death uses the next observance and an ambiguous date waits for parish guidance', () => {
  const person = currentMember(createState(modules), member, 'p129')
  const recent = familyRemembrance({...person,deceasedDate:'2026-10-30',ecclesiasticalName:'Two, names',baptismalName:' irene '})
  assert.deepEqual(recent,{options:[{name:'Irene',label:'First name'}],date:'2026-11-07',label:'9th day',needsReview:false})
  for (const deceasedDate of ['2024-02-29','2026-09-31','2028-11-10',undefined]) {
    const uncertain = familyRemembrance({...person,deceasedDate})
    assert.equal(uncertain?.date,'')
    assert.equal(uncertain?.needsReview,true)
  }
})
