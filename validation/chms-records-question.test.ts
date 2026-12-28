import assert from 'node:assert/strict'
import test from 'node:test'
import { applyCommand, createState, demoContext, findRow, projectState, ROLE_IDS, type ChmsState } from '../src/chms/core'
import { canAskAboutRecord, acceptsRecordsQuestion, topicLine } from '../src/chms/heritage/records-question'
import { peopleModule } from '../src/chms/modules/people'
import { orthodoxModule } from '../src/chms/modules/orthodox'
import { workflowsModule, OFFICE_INQUIRY_ID } from '../src/chms/modules/workflows'
import { browserProjection } from '../server/reference-access'

const member = demoContext('parishioner'), priest = demoContext('priest')
const owners = [peopleModule, orthodoxModule, workflowsModule]
const fixture = () => applyCommand(createState(owners), owners, priest, 'orthodox.linkReference', {
  personId:'p249', recordSystem:'OM Records', externalId:'FICTIONAL-OMR-ASK', type:'chrismation',
  visibleToFamily:true, authorizationReason:'Reviewed the fictional household',
}, 'shared')
const project = (state:ChmsState) => browserProjection(projectState(state, owners, member))

test('a question shortcut needs the currently shared card and a current parish family', () => {
  const {state,result} = fixture()
  const key = result.record!.id
  const view = project(state)
  const row = findRow(view, 'sacramentalReferences', key)
  assert.ok(canAskAboutRecord(view, member, row))
  assert.ok(canAskAboutRecord(view, member, findRow(view,'sacramentalReferences','sr-demo-001')))
  assert.ok(!canAskAboutRecord(view, member, {...row}))
  assert.ok(!canAskAboutRecord(view, {...member, tenantId:'other'}, row))
  for (const role of ROLE_IDS.filter(role => role !== 'parishioner')) {
    assert.ok(!canAskAboutRecord(view, demoContext(role), row))
  }
  for (const patch of [{visibleToFamily:false},{recordSystem:'Other'},{recordType:'baptism'},
    {authorizedRole:'secretary'},{authorizedAt:''},{requestId:'another'},{status:'revoked'},
    {type:'burial',recordType:'burial'}]) {
    const changed = project(state)
    const card = findRow(changed,'sacramentalReferences',key)
    Object.assign(card,patch)
    assert.ok(!canAskAboutRecord(changed,member,card))
  }
  for (const id of ['p009','p249']) {
    const moved = project(state)
    findRow(moved,'people',id).householdId = 'h010'
    assert.ok(!canAskAboutRecord(moved,member,findRow(moved,'sacramentalReferences',key)))
  }
  const revoked = applyCommand(state,owners,priest,'orthodox.revokeReference',{id:key,reason:'Household request'},'withdraw')
  assert.ok(!canAskAboutRecord(project(revoked.state),member,row))
})

test('only the public one-question office form supports the optional topic', () => {
  const {state} = fixture()
  const view = project(state)
  const form = findRow(view,'forms',OFFICE_INQUIRY_ID)
  const question = form.fields[0]
  assert.ok(acceptsRecordsQuestion(form))
  assert.equal(topicLine,'Church records\n\n')
  for (const patch of [{id:'other'},{status:'archived'},{isPublic:false},{type:'visitor'},{fields:[]},
    {fields:[question,{key:'birthDate',type:'date'}]},{fields:[{...question,type:'text'}]},
    {fields:[{...question,key:'notes'}]},{fields:[{...question,maxLength:topicLine.length}]}]) {
    assert.ok(!acceptsRecordsQuestion({...form,...patch}))
  }
  form.status = 'archived'
  assert.ok(!canAskAboutRecord(view, member, findRow(view,'sacramentalReferences','sr-demo-001')))
})
