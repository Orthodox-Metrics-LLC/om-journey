import assert from 'node:assert/strict'
import test from 'node:test'
import { applyCommand, ChmsError, createState, demoContext, findRow, projectState, type ChmsState } from '../src/chms/core.ts'
import { peopleModule } from '../src/chms/modules/people.ts'
import { privacyPayload, reviewPreferences, savedSettings } from '../src/chms/member-family/details.ts'

const modules = [peopleModule]
const fixture = () => createState(modules)
const member = demoContext('parishioner'), staff = demoContext('secretary')
const person = (state:ChmsState,id = 'p009') => findRow(state,'people',id)
const denied = (code:number) => (reason:unknown) => reason instanceof ChmsError && reason.status === code
function save(state:ChmsState, fields:Record<string,unknown>) {
  return applyCommand(state,modules,staff,'people.savePerson',{id:'p009',...fields},'edit-'+state.revision).state
}
function submit(state:ChmsState,payload:Record<string,unknown>,key='save',actor=member) {
  return applyCommand(state,modules,actor,'people.preferences',payload,key)
}

test('an SMS change cannot revive a newer opt-out or send directory settings from Messages', () => {
  const initial = fixture(), row = person(initial)
  const sms = {...savedSettings(row),smsConsent:true}
  const old = privacyPayload(row,sms,row,'messages')
  assert.deepEqual(old,{personId:'p009',scope:'messages',smsConsent:true,emailConsent:true,expectedPreferenceVersion:0})
  for (const value of [undefined,'0',null,false,NaN,-1,.1,1]) {
    assert.throws(() => submit(initial,{...old,expectedPreferenceVersion:value}),denied(409))
  }
  assert.throws(() => submit(initial,{...old,directoryVisible:true}),denied(400))
  assert.throws(() => submit(initial,{...old,email:row.email}),denied(400))
  const quiet = submit(initial,privacyPayload(row,{...savedSettings(row),directoryVisible:false,emailConsent:false},row),'quiet').state
  assert.throws(() => submit(quiet,old),denied(409))
  assert.throws(() => save(quiet,{...savedSettings(row),expectedPreferenceVersion:0}),denied(409))
  const view = person(projectState(quiet,modules,member))
  assert.equal(view.preferenceVersion,1)
  const proposal = reviewPreferences(row,sms,view)
  assert.deepEqual(proposal,{directoryVisible:false,emailConsent:false,smsConsent:true})
  const updated = submit(quiet,privacyPayload(view,proposal,view,'messages')).state
  assert.deepEqual(savedSettings(person(updated)),proposal)
  assert.doesNotMatch(JSON.stringify([updated.audit,updated.receipts]),/@|202-555|Peter|Iris009/)
})

test('contact, shared listing, eligibility and corrections invalidate a draft. Unrelated changes leave it usable', () => {
  const initial = fixture(), row = person(initial)
  const choices = {...savedSettings(row),smsConsent:true}
  const payload = privacyPayload(row,choices,row)
  for (const fields of [{email:'changed@example.invalid'},{phone:'202-555-0234'},{birthDate:'2016-01-01'},
    {directoryContactVisible:false},{ecclesiasticalName:'Anna'},{firstName:'Updated'},{status:'visitor'}]) {
    const edited = save(initial,fields)
    assert.throws(() => submit(edited,payload),denied(409))
    assert.throws(() => privacyPayload(row,choices,{...row,...fields}),/changed/)
  }
  const unrelated = save(save(initial,{staffNotes:'Private'}),{id:'p033',emailConsent:false})
  assert.equal(person(submit(unrelated,payload).state).smsConsent,true)
  const request = applyCommand(initial,modules,member,'people.requestCorrection',
    {personId:row.id,changes:{phone:'202-555-0111'},reason:'New number'},'correct')
  const revised = applyCommand(request.state,modules,staff,'people.reviewCorrection',
    {id:request.result.record!.id,decision:'approve',reason:'Checked'},'approve').state
  assert.throws(() => submit(revised,payload),denied(409))
  const restored = save(revised,{phone:row.phone})
  assert.throws(() => submit(restored,payload),denied(409))
})

test('personal and staff actions enforce the right identity again on retries, moves and roster changes', () => {
  const initial = fixture(), relative = person(initial,'p249')
  const payload = privacyPayload(relative,{...savedSettings(relative),emailConsent:true},relative)
  assert.throws(() => submit(initial,payload,'family-as-staff',staff),denied(403))
  assert.throws(() => submit(initial,{...payload,scope:'messages'}),denied(403))
  const saved = submit(initial,payload)
  assert.equal(submit(saved.state,payload).state,saved.state)
  const revised = save(saved.state,{id:relative.id,emailConsent:false})
  assert.throws(() => submit(revised,payload),denied(409))
  const moved = save(saved.state,{id:relative.id,householdId:'h010'})
  assert.throws(() => submit(moved,payload),denied(403))
  const visible = (state:ChmsState) => state.audit.some(entry => entry.action === 'people.preferences' && entry.recordIds.includes(relative.id))
  assert.ok(visible(projectState(saved.state,modules,member)))
  assert.ok(!visible(projectState(moved,modules,member)))
  assert.ok(visible(projectState(moved,modules,staff)))
  const updated = person(moved,relative.id)
  const profile = privacyPayload(updated,{...savedSettings(updated),emailConsent:false},updated,'profile')
  assert.throws(() => submit(moved,profile,'fresh'),denied(403))
  assert.equal(person(submit(moved,profile,'staff',staff).state,relative.id).emailConsent,false)
  for (const missing of [relative.id,member.personId]) {
    const split = structuredClone(saved.state)
    const home = findRow(split,'households',member.householdId)
    home.memberIds = home.memberIds.filter((id:string) => id !== missing)
    assert.throws(() => submit(split,payload),denied(403))
    assert.throws(() => submit(split,payload,'fresh'),denied(403))
  }
  const other = save(initial,{id:'p003',phone:'202-555-0108'})
  assert.ok(!('preferenceVersion' in person(projectState(other,modules,member),'p003')))
  assert.throws(() => save(other,{preferenceVersion:0}),denied(400))
})

test('merging an approved duplicate retains consent and requires a fresh choice on the survivor', () => {
  const initial = fixture(), row = person(initial)
  const payload = privacyPayload(row,{...savedSettings(row),smsConsent:true},row)
  const addition = applyCommand(initial,modules,staff,'people.addPerson',
    {householdId:member.householdId,firstName:'Fictional',lastName:'Entry'},'new')
  const merged = applyCommand(addition.state,modules,demoContext('administrator'),'people.merge',{
    sourceId:addition.result.record!.id,targetId:row.id,reason:'Confirmed duplicate',expectedRevision:addition.state.revision,
  },'merge').state
  assert.deepEqual(savedSettings(person(merged)),savedSettings(row))
  assert.throws(() => submit(merged,payload),denied(409))
})
