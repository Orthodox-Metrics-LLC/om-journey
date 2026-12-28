import test from 'node:test'
import assert from 'node:assert/strict'
import { applyCommand, createState, demoContext, DEMO_DATE, makeRow, projectState, type ChmsState } from '../src/chms/core'
import { installmentWindow, memberFunds, prepareChange, type Details } from '../src/chms/member-giving/funds'
import { stewardshipModule, annualStatement, householdStatement } from '../src/chms/modules/stewardship'

const user = demoContext('parishioner')
const treasury = demoContext('treasurer')
const modules = [stewardshipModule]
const mine = {personId:'p009', householdId:'h009'}
const other = {personId:'p129', householdId:'h009'}
const household = {personId:'', householdId:'h009'}
const base = {amount:'29.50', fundId:'f001', campaignId:'a', startDate:DEMO_DATE, endDate:'2027-01-01'}
const details: Details = {...base, frequency:'monthly', memo:'', date:DEMO_DATE}
const tx = (state: ChmsState, action: string, payload: Record<string,unknown>, id='id-'+state.revision) =>
  applyCommand(state, modules, user, action, payload, id)
const view = (state: ChmsState) => memberFunds({...state, collections: {...state.collections, ...stewardshipModule.project(state,user)}},user)

function sample() {
  const state = createState([]), c = state.collections
  c.people = [mine, other, {personId:'p010', householdId:'h010'}].map(({personId,householdId}) =>
    makeRow(personId,{firstName:'Alex', lastName:'Smith', householdId, status:'active'}))
  c.households = ['h009','h010'].map(id => makeRow(id,{name:'Home', address:'123 Fictional St', status:'active',
    memberIds:c.people.filter(person => person.householdId === id).map(person => person.id)}))
  c.funds = [makeRow('f001', {name:'General',status:'active'}), makeRow('f002', {name:'Retired',status:'inactive'})]
  c.campaigns = [makeRow('a',{name:'Roof',fundId:'f001',status:'active',startDate:DEMO_DATE,endDate:'2027-01-01'}),
    makeRow('closed',{name:'Past',fundId:'f001',status:'active',startDate:'2024-01-01',endDate:'2024-12-31'}),
    makeRow('retired',{name:'Inactive fund',fundId:'f002',status:'active',startDate:DEMO_DATE,endDate:'2027-01-01'})]
  for (const [id, donor] of [['personal',mine],['other-adult',other],['shared',household]] as const) {
    const fields = {...donor, amountCents:120, fundId:'f001', campaignId:'a', date:DEMO_DATE, method:'check',status:'posted'}
    c.contributions.push(makeRow('gift-'+id,{...fields,receiptNumber:'receipt-'+id,memorialName:'name-'+id}))
    if (id === 'personal') continue
    const pledge = {...fields, startDate:DEMO_DATE,endDate:'2027-01-01',status:'active'}
    c.pledges.push(makeRow('pledge-'+id,pledge))
    c.recurringGifts.push(makeRow('plan-'+id,{...pledge,simulated:true,frequency:'monthly',memo:'private-note',paymentHistory:[]}))
  }
  return state
}

test('the member receives only personal and household-attributed rows, with a separate combined total', () => {
  const state = sample()
  state.audit.push({tenantId:'1',action:'giving.householdStatement',actorId:user.actorId,role:user.role,
    recordIds:['gift-other-adult'],summary:'Legacy private amount',id:'private-audit',at:DEMO_DATE})
  const projection = projectState(state,modules,user)
  assert.deepEqual(projection.collections.contributions.map(row => row.id),['gift-personal','gift-shared'])
  assert.deepEqual(projection.collections.pledges.map(row => row.id),['pledge-shared'])
  assert.deepEqual(projection.collections.recurringGifts.map(row => row.id),['plan-shared'])
  assert.doesNotMatch(JSON.stringify(projection),/p129|other-adult|private-note|paymentHistory|Legacy private amount/)
  const combined = tx(state,'giving.householdStatement',{householdId:'h009',year:2026}).result
  assert.equal(combined.totalCents,360)
  assert.equal(combined.totalGiftCount,3)
  assert.deepEqual(combined.ids,['gift-personal','gift-shared'])
  assert.doesNotMatch(JSON.stringify(combined),/p129|other-adult/)
  assert.equal(annualStatement(state,user,user.personId,2026).totalCents,120)
  assert.equal(householdStatement(state,treasury,'h009',2026).gifts.length,3)
  assert.equal(stewardshipModule.project(state,treasury).recurringGifts!.length,2)
  assert.equal(stewardshipModule.project(state,demoContext('council')).pledges!.length,0)
  assert.equal(tx(state,'giving.receipt',{id:'gift-shared'}).result.record!.receiptNumber,'receipt-shared')
  assert.equal(tx(state,'giving.cancelRecurring',{id:'plan-shared'}).result.record!.status,'cancelled')
})

test('sharing a home, surname or mailing address never grants authority over personal giving', () => {
  const state = sample()
  for (const personId of ['p129','p010']) {
    for (const action of ['giving.pledge','giving.recurring','giving.simulatePayment']) {
      assert.throws(() => tx(state,action,{...base,personId,paymentKey:'key'}),{status:403})
    }
    assert.throws(() => tx(state,'giving.statement',{personId,year:2026}),{status:403})
  }
  assert.throws(() => tx(state,'giving.cancelRecurring',{id:'plan-other-adult'}),{status:403})
  assert.throws(() => tx(state,'giving.simulatePayment',{recurringGiftId:'plan-other-adult',paymentKey:'key'}),{status:403})
  assert.throws(() => tx(state,'giving.receipt',{id:'gift-other-adult'}),{status:403})
  assert.throws(() => tx(state,'giving.pledge',{...base,householdId:'h010'}),{status:403})
  assert.throws(() => tx(state,'giving.householdStatement',{householdId:'h010',year:2026}),{status:403})
})

test('new pledge review binds to the verified donor, campaign and fund, and prevents duplicate actions', () => {
  const state = sample(), first = view(state)
  assert.deepEqual(first.current.map(row => row.campaign.id),['a'])
  assert.equal(first.current[0].pledge,undefined)
  assert.equal(first.other.length,1)
  const action = {kind:'pledge',campaignId:'a'} as const
  const saved = prepareChange(first,action,details,'key')
  assert.deepEqual(saved.payload,{...base,...mine})
  const pledged = tx(state,saved.action,saved.payload,'pledge')
  assert.equal(tx(pledged.state,saved.action,saved.payload,'pledge').state.revision,pledged.state.revision)
  assert.throws(() => tx(pledged.state,saved.action,saved.payload),{status:409})
  assert.throws(() => prepareChange(view(pledged.state),action,details,'new-key'),/already/)
  assert.throws(() => prepareChange(first,action,{...details,fundId:'f002'},'key'),/fund/)
  assert.throws(() => prepareChange(first,action,{...details,endDate:'2028-01-01'},'key'),/campaign/)
  const next = tx(pledged.state,'giving.simulatePayment',{...mine,...base,paymentKey:'gift',date:DEMO_DATE,amount:'1.01'})
  assert.equal(view(next.state).current[0].pledge!.fulfilledCents,221)
  assert.equal(view(next.state).other[0].fulfilledCents,120)
})

test('manual recurring payments preserve the per-period limit without disclosing a payment key or history', () => {
  for (const frequency of ['monthly','weekly']) {
    const sampleState = sample(), entered = prepareChange(view(sampleState),{kind:'plan'},{...details,frequency},'create')
    const created = tx(sampleState,entered.action,entered.payload), planId = created.result.record!.id
    const active = view(created.state), plan = active.plans.find(row => row.id === planId)!
    assert.equal(plan.currentPeriodRecorded,false)
    assert.deepEqual(installmentWindow(plan,active),{min:DEMO_DATE,max:DEMO_DATE})
    const action = {kind:'installment',planId} as const
    const installment = prepareChange(active,action,details,'secret-key')
    const paid = tx(created.state,installment.action,installment.payload,'installment')
    const retry = tx(paid.state,installment.action,installment.payload,'installment')
    assert.equal(retry.state.revision,paid.state.revision)
    assert.equal(retry.result.record!.id,paid.result.record!.id)
    const fresh = view(paid.state), recorded = fresh.plans.find(row => row.id === planId)!
    assert.equal(recorded.currentPeriodRecorded,true)
    assert.equal(installmentWindow(recorded,fresh),undefined)
    assert.doesNotMatch(JSON.stringify(recorded),/secret-key|paymentHistory/)
    assert.throws(() => prepareChange(fresh,action,details,'another-key'),/period/)
    assert.throws(() => tx(paid.state,installment.action,{...installment.payload,paymentKey:'another-key'}),{status:409})
  }
})

test('a roster or status change closes existing command receipts and new self-service actions', () => {
  const actions: [string,Record<string,unknown>][] = [
    ['giving.recurring',{...base,...mine}], ['giving.pledge',{...base,...mine}],
    ['giving.simulatePayment',{...base,...mine,paymentKey:'sim',date:DEMO_DATE}],
    ['giving.receipt',{id:'gift-personal'}],['giving.statement',{year:2026}],['giving.householdStatement',{year:2026}],
    ['giving.cancelRecurring',{id:'plan-shared'}],
  ]
  let state = sample()
  for (const [action,payload] of actions) state = tx(state,action,payload,'initial-'+action).state
  for (const change of ['missing-roster','removed','inactive-home','moved','inactive','deceased','transferred']) {
    const current = structuredClone(state), home = current.collections.households[0], donor = current.collections.people[0]
    if (change === 'missing-roster') delete home.memberIds
    else if (change === 'removed') home.memberIds = ['p129']
    else if (change === 'inactive-home') home.status = 'inactive'
    else if (change === 'moved') donor.householdId = 'h010'
    else donor.status = change
    const projected = projectState(current,modules,user)
    for (const key of ['contributions','recurringGifts','pledges'] as const) assert.deepEqual(projected.collections[key],[])
    assert.deepEqual(projected.audit,[])
    for (const [action,payload] of actions) {
      assert.throws(() => tx(current,action,payload,'initial-'+action),{status:403})
      assert.throws(() => tx(current,action,payload,'another-'+action),{status:403})
    }
  }
})
