import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { sampleSections, sectionFor } from '../server/cemetery-plan'
import { createChmsTestServer } from '../server/chms-api'
import { readRemembrance, type HeritageData } from '../server/heritage'
import { applyCommand, ChmsError, createState, demoContext, projectState, ROLE_IDS, type ChmsRole, type ChmsState } from '../src/chms/core'
import { graveLabel, observances } from '../src/chms/heritage/remembrance'
import { distinctSources, memorialSubject, scheduledVisits } from '../src/chms/heritage/scheduled-visits'
import { peopleModule } from '../src/chms/modules/people'
import { orthodoxModule } from '../src/chms/modules/orthodox'
import { portalRequestPayload } from '../src/chms/modules/portal'

const modules = [peopleModule, orthodoxModule]
const fixture = () => createState(modules)
const sample = { type: 'memorial', personId: 'p009', expectedHouseholdId:'h009', departedPersonId: 'p129', requestedDate: '2026-11-08', names: ['Irene'] }
let sequence = 0
const submit = (state: ChmsState, payload: object, role: ChmsRole = 'secretary', id = 'memorial-' + ++sequence) =>
  applyCommand(state, modules, demoContext(role), 'orthodox.submitRequest', payload, id)
const read = (state: ChmsState, role: ChmsRole, data?: HeritageData) => {
  const context = demoContext(role)
  return readRemembrance(projectState(state, modules, context), context, data)
}
const rejected = (status: number) => (error: unknown) => error instanceof ChmsError && error.status === status

test('Civil suggestions count day one inclusively, handle leap years and never silently normalize invalid dates', () => {
  assert.deepEqual(observances('2026-10-02').map(row => row.date), ['2026-11-10', '2027-10-02'])
  assert.deepEqual(observances('2026-10-30').map(row => row.date), ['2026-11-07', '2026-12-08', '2027-10-30'])
  assert.equal(observances('2026-11-02')[0].label, '3rd day')
  assert.equal(observances('2026-10-02', '2026-11-10')[0].label, '40th day')
  assert.equal(observances('2026-10-02', '2026-11-11')[0].label, 'First anniversary')
  assert.equal(observances('2025-11-04')[0].date, '2026-11-04')
  assert.equal(observances('2025-11-03')[0].date, '2027-11-03')
  assert.deepEqual(observances('2024-02-29', '2025-01-01')[0], { label: 'First anniversary', date: '2025-02-28', adjusted: true })
  assert.equal(observances('2024-02-29', '2028-01-01')[0].date, '2028-02-29')
  assert.throws(() => observances('2025-02-29'))
  assert.throws(() => observances('2026-11-06'))
})

test('Only office staff see placements and only priests see an OM Records review', () => {
  const state = fixture()
  for (const role of ROLE_IDS) {
    if (!['priest', 'administrator', 'secretary'].includes(role)) {
      assert.throws(() => read(state, role), rejected(403))
      continue
    }
    const response = read(state, role)
    const person = response.entries.find(entry => entry.personId === 'p043')!
    assert.equal(graveLabel(person.grave!), 'Section St. George · Row 4 · Plot 18 · Grave B')
    assert.equal(response.entries.some(entry => entry.personId === 'p009'), false)
    assert.equal(response.entries.find(entry => entry.personId === 'p215')?.grave, null)
    if (role === 'priest') assert.equal(person.register?.status, 'review')
    else assert.doesNotMatch(JSON.stringify(response), /register|FICTIONAL-OMR|burial|externalId|deathDate|email|staffNotes/)
  }
  assert.throws(() => readRemembrance(state, { ...demoContext('priest'), tenantId: '2' }), rejected(403))
})

test('Review requires a single authorized reference and revocation suppresses even the candidate preview', () => {
  const state = fixture()
  const entry = (view: ChmsState) => read(view, 'priest').entries.find(row => row.personId === 'p043')!
  const preview = entry(state).register
  assert.ok(preview?.status === 'review')
  assert.equal('burial' in preview, false)
  const link = {
    recordSystem: 'OM Records', externalId: preview.externalId, personId: 'p043', type: 'burial',
    visibleToFamily: false, authorizationReason: 'Clergy reviewed date and identity.',
  }
  const linked = applyCommand(state, modules, demoContext('priest'), 'orthodox.linkReference', link, 'link-burial')
  assert.deepEqual(entry(linked.state).register, { status: 'linked', name: 'Nicholas Cedar043', repose: '2026-10-02', burial: '2026-10-05' })
  assert.equal('register' in read(linked.state, 'administrator').entries[0], false)
  assert.doesNotMatch(JSON.stringify(linked.state), /2026-10-05|St. George/)
  for (const changes of [{ authorizedRole: 'administrator' }, { personId: 'p086' }, { type: 'marriage' }]) {
    const tampered = structuredClone(linked.state)
    Object.assign(tampered.collections.sacramentalReferences.at(-1)!, changes)
    assert.deepEqual(entry(tampered).register, { status: 'unavailable' })
  }
  const revoked = applyCommand(linked.state, modules, demoContext('priest'), 'orthodox.revokeReference',
    { id: linked.result.record!.id, reason: 'Withdraw link' }, 'revoke-burial')
  assert.deepEqual(entry(revoked.state).register, { status: 'unavailable' })
  assert.equal(entry(revoked.state).grave?.section, 'St. George')
})

test('An unresolved, reserved, conflicting, ambiguous or cross-parish placement cannot become a grave match', () => {
  const state = fixture()
  const placement = { personId: 50, sectionCode: 'Garden', plotNumber: '4', rowNo: '3', grave: 'A', deathDate: '2026-10-02', status: 'interred' }
  const link = { journeyId: 'p043', cemeteryId: 50, registerId: 'ref' }
  const source: HeritageData = { tenantId: '1', links: [link], placements: [placement],
    funerals: [{ id: 'ref', name: 'Nicholas', lastname: 'Cedar043', deceased_date: '2026-10-01', burial_date: '2026-10-05' }] }
  const entry = (changes: Partial<HeritageData>) => read(state, 'priest', { ...source, ...changes }).entries.find(item => item.personId === 'p043')!
  assert.equal(entry({}).register?.status, 'conflict')
  assert.equal(entry({}).grave?.section, 'Garden')
  assert.equal(entry({ links: [] }).grave, null)
  assert.equal(entry({ links: [link, { journeyId: 'p129', cemeteryId: 50 }] }).grave, null)
  assert.equal(entry({ placements: [placement, placement] }).grave, null)
  assert.equal(entry({ placements: [{ ...placement, status: 'reserved' }] }).grave, null)
  assert.equal(entry({ placements: [{ ...placement, deathDate: '1998-01-01' }] }).grave, null)
  assert.throws(() => entry({ tenantId: 'other' }), rejected(403))
})

test('A staff memorial reaches clergy review, is idempotent and projects no deceased profile key to the family', () => {
  const result = submit(fixture(), sample, 'secretary', 'first')
  const record = result.result.record!
  assert.equal(record.departedPersonId, 'p129')
  assert.equal(record.scheduleDate, '')
  assert.equal(submit(result.state, sample, 'secretary', 'first').state.revision, result.state.revision)
  assert.throws(() => submit(result.state, sample), rejected(409))
  const family = projectState(result.state, modules, demoContext('parishioner')).collections.worshipRequests.find(row => row.id === record.id)!
  assert.deepEqual(family.names, ['Irene'])
  assert.equal('departedPersonId' in family, false)
  const approve = { id: record.id, expectedHistoryLength: record.history.length, decision: 'approve', notes: 'Reviewed', scheduleDate: '2026-11-12' }
  const decision = (state: ChmsState) => applyCommand(state, modules, demoContext('priest'), 'orthodox.reviewRequest', approve, 'approval')
  const moved = structuredClone(result.state)
  moved.collections.people.find(person => person.id === 'p129')!.householdId = 'h008'
  assert.throws(() => decision(moved), rejected(400))
  const second = submit(result.state, { ...sample, requestedDate: '2026-11-12' })
  assert.throws(() => decision(second.state), rejected(409))
  const approved = decision(result.state)
  assert.equal(approved.result.record?.status, 'scheduled')
  assert.throws(() => submit(approved.state, { ...sample, requestedDate: '2026-11-12' }), rejected(409))
})

test('Linked memorials reject minor applicants, unrelated people, living subjects and request substitution', () => {
  const state = fixture()
  for (const changes of [{ personId: 'p249' }, { personId: 'p010', expectedHouseholdId:'h010' }, { departedPersonId: 'p249' }, { type: 'certificate' }]) {
    assert.throws(() => submit(state, { ...sample, ...changes }), rejected(400))
  }
  assert.throws(() => submit(state, sample, 'parishioner'), rejected(403))
  assert.throws(() => submit(state, { ...sample, departedPersonId: ['p129'] }), rejected(400))
  assert.throws(() => submit(state, { ...sample, grave: 'untrusted' }), rejected(400))
})

test('Read-only endpoint denies the default role, foreign parishes and writes. It never caches or changes state.', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'journey-heritage-'))
  const { server, service } = createChmsTestServer({ storagePath: join(tmp, 'state.json'), modules })
  try {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    assert.ok(address && typeof address === 'object')
    const path = 'http://127.0.0.1:' + address.port + '/api/chms/remembrance'
    const before = await service.snapshot(demoContext('priest'))
    assert.equal((await fetch(path)).status, 403)
    assert.equal((await fetch(path, { headers: { 'X-OM-Tenant': '2', 'X-OM-Demo-Role': 'priest' } })).status, 403)
    assert.equal((await fetch(path, { method: 'POST' })).status, 404)
    const response = await fetch(path, { headers: { 'X-OM-Demo-Role': 'priest' } })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const body = await response.json()
    assert.equal(body.demo, true)
    assert.deepEqual(await service.snapshot(demoContext('priest')), before)
    const burial = body.entries.find((item: { personId: string }) => item.personId === 'p043').register
    const link = { personId: 'p043', externalId: burial.externalId, type: 'burial', recordSystem: 'OM Records', visibleToFamily: false, authorizationReason: 'Priest verified the link' }
    const authorize = (fields: object) => service.execute(demoContext('priest'), 'orthodox.linkReference', { ...link, ...fields }, 'guided-link')
    for (const fields of [{ visibleToFamily: true }, { personId: 'p086' }, { type: 'marriage' }]) {
      await assert.rejects(authorize(fields), rejected(409))
    }
    const { state } = await authorize({})
    assert.equal((await authorize({})).state.revision, state.revision)
  } finally {
    server.close()
    await rm(tmp, { recursive: true, force: true })
  }
})

test('a move cannot share an earlier household’s request, notification or sacramental reference', () => {
  const initial = fixture()
  const priest = demoContext('priest'), member = demoContext('parishioner')
  const linked = applyCommand(initial, modules, priest, 'orthodox.linkReference', {
    personId: 'p010', type: 'baptism', recordSystem: 'OM Records', externalId: 'FICTIONAL-TEN',
    authorizationReason: 'Fictional parish reference', visibleToFamily: true,
  }, 'before-move')
  const { state, result } = submit(linked.state, {type:'memorial', personId:'p010', expectedHouseholdId:'h010', requestedDate:'2026-11-19', names:['Private family name']})
  const row = state.collections.worshipRequests.find(r => r.id === result.record!.id)!
  state.collections.people.find(p => p.id === 'p010')!.householdId = member.householdId
  const view = projectState(state, modules, member).collections
  assert.ok(!view.worshipRequests.some(r => r.personId === 'p010'))
  assert.ok(!view.sacramentalReferences.some(r => r.personId === 'p010'))
  assert.ok(projectState(state, modules, priest).collections.worshipRequests.some(r => r.id === row.id))
  assert.throws(() => applyCommand(state, modules, member, 'orthodox.cancelRequest', {id:row.id, notes:'moved'}, 'cancel-old'), rejected(403))
  assert.throws(() => applyCommand(state, modules, member, 'orthodox.readNotification', {
    collection:'worshipRequests', id:row.id, notificationId:row.notifications[0].id,
  }, 'read-old'), rejected(403))
})

test('merging cannot move an open memorial or reconcile conflicting dates of repose', () => {
  const request = submit(fixture(), sample)
  const merge = (state: ChmsState, sourceId: string, targetId: string) => applyCommand(state, modules, demoContext(), 'people.merge',
    {sourceId, targetId, reason:'Fictional duplicate review'}, 'merge')
  assert.throws(() => merge(request.state, 'p043', 'p086'), rejected(409))
  assert.throws(() => merge(request.state, 'p129', 'p172'), /priest to reconcile/)
})

test('staff can connect an existing family memorial exactly once without rewriting names or exposing the grave', () => {
  const original = fixture(), staff = demoContext('secretary'), member = demoContext('parishioner')
  const row = original.collections.worshipRequests.find(row => row.id === 'wr-demo-001')!
  const payload = {id:row.id,departedPersonId:'p129',expectedDate:row.requestedDate,expectedHistoryLength:row.history.length}
  const connect = (state:ChmsState, input:object = payload, context = staff) => applyCommand(state,modules,context,'orthodox.connectMemorial',input,'link-'+ ++sequence)
  assert.throws(() => connect(original,payload,member),/Only parish staff/)
  assert.throws(() => connect(original,{...payload,departedPersonId:'p043'}),/household/)
  assert.throws(() => connect(original,{...payload,expectedDate:'2026-12-12'}),/date changed/)
  const changed = structuredClone(original)
  changed.collections.households.find(h => h.id === 'h009')!.memberIds = ['p009']
  assert.throws(() => connect(changed),/household/)
  const linked = connect(original).state
  assert.equal(linked.collections.worshipRequests.length,original.collections.worshipRequests.length)
  const result = linked.collections.worshipRequests.find(item => item.id === row.id)!
  assert.equal(result.departedPersonId,'p129')
  assert.deepEqual(result.names,row.names)
  assert.equal(result.status,row.status)
  assert.equal(result.requestedDate,row.requestedDate)
  assert.throws(() => connect(linked),/already has a linked profile/)
  assert.throws(() => connect(submit(original,sample).state),/already exists/)
  const visible = projectState(linked,modules,member).collections.worshipRequests.find(item => item.id === row.id)!
  assert.ok(!visible.departedPersonId)
  assert.doesNotMatch(JSON.stringify(visible),/p129|St. George|Plot 9/)
})

test('a priest may link a child’s record in a parent request after checking the original household and request', () => {
  const state = fixture()
  const link = { requestId:'wr-demo-007', personId:'p249', type:'baptism', visibleToFamily:false,
    recordSystem:'OM Records', externalId:'FICTIONAL-CHILD-249', authorizationReason:'Priest checked the record subject.' }
  const authorize = (source:ChmsState,payload:object = link,role:ChmsRole = 'priest') =>
    applyCommand(source,modules,demoContext(role),'orthodox.linkReference',payload,'child-link-' + ++sequence)
  const linked = authorize(state).state
  const references = (source:ChmsState,role:ChmsRole) => projectState(source,modules,demoContext(role)).collections.sacramentalReferences
  const saved = references(linked,'priest').find(row => row.externalId === link.externalId)!
  assert.equal(saved.requestId,'wr-demo-007')
  assert.equal(saved.personId,'p249')
  for (const role of ['parishioner','secretary','administrator'] as const) {
    assert.ok(!references(linked,role).some(row => row.externalId === link.externalId))
    assert.throws(() => authorize(state,link,role),ChmsError)
  }
  assert.throws(() => authorize(state,{...link,visibleToFamily:true}),/clergy-only/)
  assert.throws(() => authorize(state,{...link,requestId:'wr-demo-001'}),/certificate request/)
  assert.throws(() => authorize(state,{...link,personId:'p010'}),/household/)
  const moved = structuredClone(state)
  moved.collections.people.find(p => p.id === 'p009')!.householdId = 'h011'
  assert.throws(() => authorize(moved),/household/)
  const closed = structuredClone(state)
  closed.collections.worshipRequests.find(r => r.id === link.requestId)!.status = 'completed'
  assert.throws(() => authorize(closed),/certificate request/)
  const revoked = applyCommand(linked,modules,demoContext('priest'),'orthodox.revokeReference',
    {id:saved.id,reason:'No longer needed.'},'revoke-child-link').state
  assert.equal(references(revoked,'priest').find(row => row.id === saved.id)?.status,'revoked')
})

test('Family projections and commands withdraw together on parish roster changes or a stale priest grant', () => {
  for (const change of ['inactive','orphaned','malformed','moved','transferred','deceased']) {
    const state = fixture(), context = demoContext('parishioner')
    const home = state.collections.households.find(row => row.id === 'h009')!
    const member = state.collections.people.find(row => row.id === 'p009')!
    if (change === 'inactive') home.status = 'inactive'
    if (change === 'orphaned') home.memberIds = ['p249']
    if (change === 'malformed') home.memberIds = 'p009'
    if (change === 'moved') member.householdId = 'h010'
    if (change === 'transferred' || change === 'deceased') member.status = change
    const view = orthodoxModule.project!(state,context)
    assert.equal(view.sacramentalReferences?.length,0,change)
    assert.equal(view.worshipRequests?.length,0,change)
    const run = (action:string, payload:object) => applyCommand(state,modules,context,'orthodox.'+action,payload,'unavailable-'+change)
    assert.throws(() => run('readNotification',{collection:'worshipRequests',id:'wr-demo-001',notificationId:'wr-demo-001:notification:1'}),rejected(403))
    assert.throws(() => run('cancelRequest',{id:'wr-demo-001',notes:'Request withdrawn.'}),rejected(403))
    assert.throws(() => run('submitRequest',{personId:'p249',type:'certificate',requestedDate:'2026-12-10'}),rejected(403))
  }
  const state = fixture()
  state.collections.sacramentalReferences[0].requestId = 'wr-demo-007'
  assert.equal(orthodoxModule.project!(state,demoContext('parishioner')).sacramentalReferences?.length,0)
})

test('Sunday visits use only same-day confirmations, verified profiles and uniquely matched interments', () => {
  const state = submit(fixture(),sample).state
  const scheduled = state.collections.worshipRequests.find(row => row.departedPersonId === 'p129')!
  const date = '2026-11-22'
  Object.assign(scheduled, {status:'scheduled',scheduleDate:date})
  state.collections.worshipRequests = [
    scheduled, {...scheduled,id:'second'}, {...scheduled,id:'later',scheduleDate:'2026-11-29'},
    {...scheduled,id:'cancelled',status:'cancelled'}, {...scheduled,id:'pending',status:'submitted'},
    {...scheduled,id:'foreign',tenantId:'another'}, {...scheduled,id:'unlinked',departedPersonId:undefined},
  ]
  const office = demoContext('secretary')
  const entries = read(state,'secretary').entries
  const next = (source = entries) => scheduledVisits(state,office,date,source)
  assert.equal(next().stops.length,1)
  assert.deepEqual(next().stops[0].requests.map(row => row.id),[scheduled.id,'second'])
  assert.deepEqual(next().unresolved.map(item => item.request.id),['unlinked'])
  assert.equal(next([]).stops.length,0)
  assert.equal(next([...entries,...entries]).stops.length,0)
  assert.equal(scheduledVisits(state,demoContext('parishioner'),date,entries).stops.length,0)
  const corrected = entries.map(entry => entry.grave ? {...entry,grave:{...entry.grave,plot:'27'}} : entry)
  assert.notEqual(next().stops[0].key,next(corrected).stops[0].key)
  const relocated = structuredClone(entries)
  const plan = relocated.find(entry => entry.personId === 'p129')!.grave!.plan!
  plan.outlines[plan.focus].x += 1
  assert.notEqual(next().stops[0].key,next(relocated).stops[0].key)
  assert.equal(distinctSources([...entries,...entries]).get('p129'),undefined)
  assert.equal(memorialSubject(state,office)(scheduled)?.id,'p129')
  state.collections.households.find(row => row.id === 'h009')!.memberIds = ['p009']
  assert.equal(next().stops.length,0)
  assert.equal(memorialSubject(state,office)(scheduled),undefined)
})

test('the section plan requires a unique approved marker and omits source identifiers and all other occupants', () => {
  const staff = read(fixture(), 'secretary')
  const george = staff.entries.find(row => row.personId === 'p043')!.grave!.plan!
  const cross = staff.entries.find(row => row.personId === 'p086')!.grave!.plan!
  assert.equal(george.focus, 25)
  assert.equal(cross.outlines[cross.focus].rotation, -8)
  assert.doesNotMatch(JSON.stringify([george,cross]), /registerRecordIds|markerId|sg-|hc-|rowNo|grave|Field|status|code|occupant|interred/i)
  assert.ok(staff.entries.find(row => row.personId === 'p172')!.grave)
  assert.equal(staff.entries.find(row => row.personId === 'p172')!.grave?.plan, undefined)
  const placement = { personId: 301, sectionCode: 'St. George', rowNo:'4', plotNumber:'18', grave:'B', markerId:'sg-26' }
  const locate = (change = {}) => sectionFor('1', sampleSections, { ...placement, ...change })
  assert.deepEqual(locate(), {kind:'verified',plan:george})
  assert.equal(locate({markerId: undefined}).kind, 'unmapped')
  for (const change of [{markerId:'sg-39'}, {rowNo:'5'}, {plotNumber:'9'}, {grave:'A'}]) {
    assert.equal(locate(change).kind, 'conflict')
  }
  assert.equal(sectionFor('2', sampleSections, placement).kind, 'unmapped')
  assert.equal(sectionFor('1', [...sampleSections, sampleSections[0]], placement).kind, 'conflict')
  const [section] = structuredClone(sampleSections)
  assert.equal(sectionFor('1', [{ ...section, approved: false }], placement).kind, 'unmapped')
  section.items[1].registerRecordIds = [301]
  assert.equal(sectionFor('1', [section], placement).kind, 'conflict')
  section.items[1].registerRecordIds = []
  section.items[25].registerRecordIds = [402]
  assert.equal(sectionFor('1', [section], placement).kind, 'conflict')
  section.items[25].registerRecordIds = [301]
  for (const x of [-1, Number.NaN, Number.POSITIVE_INFINITY, section.frame.width]) {
    section.items[25].x = x
    assert.equal(sectionFor('1', [section], placement).kind, 'unmapped')
  }
})

test('a contradictory or ambiguous drawing holds the walking stop, missing geometry preserves the verified text', () => {
  const placement = {personId:184, sectionCode:'Holy Cross',rowNo:'2',plotNumber:'11',grave:'A',deathDate:'2026-10-30',status:'interred'}
  const source: HeritageData = {tenantId:'1', links:[{journeyId:'p086',cemeteryId:184}], placements:[placement],funerals:[]}
  const state = fixture()
  const check = (sections: typeof sampleSections) =>
    read(state,'secretary',{...source,sections}).entries.find(row => row.personId === 'p086')!
  const [george,cross] = structuredClone(sampleSections)
  assert.equal(check([]).grave?.section,'Holy Cross')
  assert.equal(check([]).grave?.plan,undefined)
  for (const ids of ['91840',184,['184'],[184,184],[-1],null]) {
    Object.assign(cross.items[13],{registerRecordIds:ids})
    const result = check([cross])
    assert.equal(result.placementReview,true)
    assert.equal(result.grave,null)
  }
  cross.items[13].registerRecordIds = [184]
  Reflect.deleteProperty(george,'items')
  assert.equal(check([george,cross]).grave?.plan?.focus,13)
  const center = cross.items[13]
  Object.assign(cross.items[5],{x:center.x+1,y:center.y})
  assert.equal(check([cross]).grave,null)
  assert.equal(check([cross]).placementReview,true)
})

test('a staff My Parish draft cannot follow a member to a new household', () => {
  const state = fixture(), office = demoContext('secretary')
  const payload = portalRequestPayload(state, office, {
    personId:'p243',type:'house_blessing',requestedDate:'2026-11-20',notes:'Original family only',
  })
  assert.equal(payload.expectedHouseholdId,'h003')
  const moved = applyCommand(state,modules,demoContext('administrator'),'people.savePerson',
    {id:'p243',householdId:'h009'},'transfer-family-member').state
  assert.throws(() => submit(moved,payload),rejected(409))
  const family = projectState(moved,modules,demoContext('parishioner'))
  assert.doesNotMatch(JSON.stringify(family),/Original family only/)
})
