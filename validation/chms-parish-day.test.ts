import test from 'node:test'
import assert from 'node:assert/strict'
import { createState, demoContext, projectState, type ChmsRole } from '../src/chms/core'
import { CHMS_MODULES } from '../src/chms/registry'
import { comingSunday, parishEventTime, parishTasks, sundayBriefing, sundayPlan, upcomingEvents } from '../src/chms/home/day'
import { memberInbox, weekendEvents } from '../src/chms/member/member-week'
import { searchParish } from '../src/chms/home/search'

function view(role: ChmsRole = 'administrator') {
  const context = demoContext(role)
  const state = projectState(createState(CHMS_MODULES), CHMS_MODULES, context)
  return { context, state }
}

test('attention excludes paid invoices, scheduled services, closed requests, old and distant shifts', () => {
  const { state, context } = view()
  const tasks = parishTasks(state, context)
  assert.ok(tasks.some(task => task.href === '/orthodox/wr-demo-001'))
  assert.ok(!tasks.some(task => task.href === '/orthodox/wr-demo-002'))
  assert.ok(!tasks.some(task => task.href.includes('/stewardship')))
  assert.ok(tasks.filter(task => task.category === 'Team').every(task => task.date! >= '2026-11-04' && task.date! <= '2026-11-10'))
  assert.ok(tasks.some(task => task.href === '/ministries/m001/assignments/as001'))
  state.collections.worshipRequests[0].status = 'triaged'
  assert.ok(!parishTasks(state, context).some(task => task.href === '/orthodox/wr-demo-001'))
  assert.ok(parishTasks(state, demoContext('priest')).some(task => task.href === '/orthodox/wr-demo-001' && task.action === 'Decide'))
  state.collections.submissions[0].status = 'completed'
  assert.ok(!parishTasks(state, context).some(task => task.href === '/forms/' + state.collections.submissions[0].id))
})

test('only open household follow-ups appear, including assigned role and due date', () => {
  const { state, context } = view('secretary')
  const family = state.collections.households[0]
  family.welcomeTask = { status: 'open', title: 'Arrange a parish tour', assigneeRole: 'priest', dueDate: '2026-11-04', personId: family.anchorPersonId }
  const task = parishTasks(state, context)[0]
  assert.equal(task.category, 'Welcome')
  assert.match(task.detail, /Priest/)
  assert.equal(task.href, '/people/' + family.anchorPersonId)
  family.welcomeTask.status = 'completed'
  assert.equal(parishTasks(state, context).filter(task => task.category === 'Welcome').length, 0)
})

test('Sunday separates requests from confirmed services, respects parish time and excludes cancelled events', () => {
  const { state, context } = view('priest')
  const day = comingSunday()
  assert.equal(day, '2026-11-08')
  assert.equal(comingSunday(day), day)
  assert.equal(comingSunday('2026-12-31'), '2027-01-03')
  const plan = sundayPlan(state, context, day)
  assert.ok(plan.events.some(row => row.id === 'e001'))
  assert.ok(plan.team.some(row => row.id === 'as001'))
  assert.ok(plan.requested.some(row => row.id === 'wr-demo-001'))
  assert.equal(plan.approved.length, 0)
  const event = state.collections.events[0]
  event.start = '2026-11-09T01:00:00.000Z'
  event.end = '2026-11-09T02:00:00.000Z'
  assert.ok(sundayPlan(state, context, day).events.includes(event))
  event.status = 'cancelled'
  assert.ok(!upcomingEvents(state).includes(event))
  assert.ok(!sundayPlan(state, context, day).team.some(row => row.eventId === event.id))
  assert.ok(!parishTasks(state, context).some(row => row.href.endsWith('/as001')))
  const request = plan.requested[0]
  Object.assign(request, {status: 'scheduled', scheduleDate: day})
  const final = sundayPlan(state, context, day)
  assert.ok(final.approved.includes(request))
  assert.ok(!final.requested.includes(request))
})

test('self-service never sees a staff task queue or the office service requests', () => {
  const { state, context } = view('parishioner')
  assert.ok(parishTasks(state, context).every(row => row.category === 'Team'))
  const plan = sundayPlan(state, context, comingSunday())
  assert.equal(plan.requested.length + plan.approved.length, 0)
  assert.ok(plan.team.every(row => row.personId === context.personId))
})

test('overnight labels use both parish dates, including the real midnight finish', () => {
  const { state, context } = view()
  const event = state.collections.events[0]
  const zone = 'America/New_York'
  event.start = '2026-11-08T02:00:00.000Z'
  event.end = '2026-11-08T11:00:00.000Z'
  assert.equal(parishEventTime(event, zone).label, 'Sat, Nov 7 · 9:00 PM – Sun, Nov 8 · 6:00 AM')
  assert.ok(sundayPlan(state, context, '2026-11-08').events.includes(event))
  event.end = '2026-11-08T05:00:00.000Z'
  assert.equal(parishEventTime(event, zone).label, 'Sat, Nov 7 · 9:00 PM – Sun, Nov 8 · 12:00 AM')
  assert.ok(!sundayPlan(state, context, '2026-11-08').events.includes(event))
})

test('search matches civil and ecclesiastical names without searching staff notes or donor contacts', () => {
  const { state, context } = view()
  const person = state.collections.people[0]
  person.ecclesiasticalName = 'Ελένη'
  person.staffNotes = 'HighlyRestrictedNote'
  assert.equal(searchParish(state, context, 'ελενη')[0].path, '/people/p001')
  assert.ok(searchParish(state, context, 'Alder001 Alexis').some(item => item.path === '/people/p001'))
  assert.deepEqual(searchParish(state, context, 'HighlyRestrictedNote'), [])
  assert.deepEqual(searchParish(state, {...context, tenantId:'999'}, 'Alexis'), [])
  const finance = view('treasurer')
  const donor = finance.state.collections.people.find(row => row.projection === 'donor_contact')!
  assert.ok(donor)
  assert.ok(!searchParish(finance.state, finance.context, donor.lastName).some(row => row.path === '/people/' + donor.id))
  const member = view('parishioner')
  assert.deepEqual(searchParish(member.state, member.context, 'Cemetery'), [])
})

test('shared search distinguishes same-name profiles without adding birth, household or contact information', () => {
  const { state, context } = view('parishioner')
  const person = state.collections.people.find(row => row.id === 'p249')!
  const other = state.collections.people.find(row => row.id === 'p129')!
  const find = () => searchParish(state, context, 'Irene Iris009').filter(row => row.symbol === 'people')
  const results = find()
  assert.equal(results.length, 2)
  assert.match(results.find(row => row.path === '/people/p129')!.group, /Departed/)
  assert.doesNotMatch(results.find(row => row.path === '/people/p249')!.group, /Departed/)
  other.status = person.status
  const identical = find()
  assert.notEqual(identical[0].group, identical[1].group)
  for (const detail of [person.birthDate, person.householdId, person.email, person.phone]) {
    if (detail) assert.ok(!JSON.stringify(identical).includes(detail))
  }
})

test('recurring Sunday duty appears on the assigned date without fabricating a second event', () => {
  const {state, context} = view('administrator')
  const duty = state.collections.assignments.find(row => row.id === 'as001')!
  state.collections.assignments.push({...duty, id:'following-week', date:'2026-11-15', seriesId:duty.id, recurrence:'weekly'})
  const sunday = sundayPlan(state, context, '2026-11-15')
  assert.ok(sunday.team.some(row => row.id === 'following-week'))
  assert.ok(!sunday.events.some(row => row.id === duty.eventId))
  state.collections.events.find(event => event.id === duty.eventId)!.status = 'cancelled'
  assert.ok(!sundayPlan(state, context, '2026-11-15').team.some(row => row.id === 'following-week'))
})

test('only explicitly parish-wide announcements may be previewed outside the member inbox', () => {
  const state = createState(CHMS_MODULES), context = demoContext('parishioner')
  const targeted = state.collections.messages.find(row => row.id === 'msg002')!
  Object.assign(targeted,{ channel:'announcement', audienceKind:'person', audienceId:context.personId })
  const projection = projectState(state,CHMS_MODULES,context)
  const inbox = memberInbox(projection,context)
  assert.equal(inbox.length,2)
  assert.equal(inbox.filter(row => row.personal).length,1)
  assert.equal(inbox.find(row => row.id === 'not001')!.personal,true)
  assert.equal(inbox.find(row => row.id === 'msg001')!.personal,false)
  const office = demoContext('administrator')
  assert.ok(!memberInbox(projectState(state,CHMS_MODULES,office),office).some(item => item.title === targeted.title))
})

test('Sunday preparation counts pending replies separately from cover, confirmations and family replies', () => {
  const {state,context} = view()
  const schedule = sundayBriefing(state,context)
  assert.equal(schedule.pending.length,6)
  assert.equal(schedule.review.length,1)
  schedule.pending[0].status = 'declined'
  schedule.pending[1].status = 'substitute_requested'
  schedule.pending[2].status = 'accepted'
  schedule.pending[3].status = 'substituted'
  schedule.review[0].status = 'information_requested'
  const { pending, cover, confirmed, review, waiting } = sundayBriefing(state,context)
  assert.deepEqual([pending.length,cover.length,confirmed.length,review.length,waiting.length],[2,2,1,0,1])
  assert.equal(sundayBriefing(state,demoContext('secretary')).shifts.length,0)
  assert.equal(sundayBriefing(state,demoContext('ministry_leader')).waiting.length,0)
  assert.equal(sundayBriefing(state,demoContext('treasurer')).waiting.length,0)
  const leader = view('ministry_leader')
  assert.ok(sundayBriefing(leader.state,leader.context).shifts.every(item => item.ministryId === leader.context.ministryId))
})

test('a busy Saturday cannot crowd both public worship times or a personal commitment off the weekend list', () => {
  const {state} = view()
  const services = state.collections.events.filter(row => ['Great Vespers','Divine Liturgy'].includes(row.title))
  const morning = Array.from({length:6},(_,i) => ({
    ...services[0],id:'early-'+i,title:'Community group '+i, type:'community',
    start:'2026-11-07T1'+i+':00:00Z',end:'2026-11-07T1'+(i+1)+':00:00Z',
  }))
  const extra = [{...services[0],id:'hidden',visibility:'private'},{...services[0],id:'closed',status:'cancelled'}]
  const {all,featured} = weekendEvents([...morning,...services,...extra],state.settings.timezone,
    ['2026-11-07','2026-11-08'],[{...state.collections.assignments[0],date:'2026-11-07',eventId:'early-5'}])
  assert.equal(all.length,8)
  assert.equal(featured.length,4)
  assert.deepEqual(featured.map(event=>event.title),['Community group 0','Community group 5','Great Vespers','Divine Liturgy'])
})

test('each review task opens its actual application, even when two people apply for one ministry', () => {
  const {state,context} = view()
  const c = state.collections
  c.ministryApplications = ['p071','p072'].map((personId,index) => ({
    ...c.assignments[0],id:'form-'+index,personId,ministryId:'m001',status:'pending',
  }))
  const applications = parishTasks(state,context).filter(item => item.key?.startsWith('application-'))
  assert.deepEqual(applications.map(item => item.href),['/ministries/m001/applications/form-0','/ministries/m001/applications/form-1'])
  assert.notEqual(applications[0].detail,applications[1].detail)
  assert.ok(!parishTasks(state,demoContext('parishioner')).some(item => item.key?.startsWith('application-')))
})

test('office questions have distinct private-safe labels and a newer family correction comes first', () => {
  const {state,context} = view('secretary')
  const requests = state.collections.submissions
  const base = requests[0]
  const row = {
    ...base, id:'sub0012', formTitle:'Office question', formType:'office-inquiry', workflowRunId:'dummy-run',
    data:{question:'Private message'}, assigneeRole:'secretary', requesterActorId:'family', requesterPersonId:'p009',
    createdAt:'2026-11-04T04:45:00Z', status:'submitted',
  }
  requests.push(row,{...row,id:'sub0013',workflowRunId:'other-run'})
  const questions = parishTasks(state,context).filter(task => task.title === 'Office question')
  assert.equal(questions.length,2)
  assert.equal(questions[0].date,'2026-11-03')
  assert.match(questions[0].detail,/Iris009 · #12$/)
  assert.match(questions[1].detail,/Iris009 · #13$/)
  assert.doesNotMatch(JSON.stringify(questions),/Private message/)
  const entry = {event:'note_added',visibility:'requester',actorId:'family',at:'2026-11-04T12:20:00Z',notes:'Correction text'}
  state.collections.workflowRuns.push({...row,id:'dummy-run',submissionId:'sub0012',history:[entry]})
  const top = parishTasks(state,context)[0]
  assert.equal(top.href,'/forms/sub0012')
  assert.equal(top.date,'2026-11-04')
  assert.equal(top.action,'Review update')
  assert.doesNotMatch(JSON.stringify(top),/Correction text/)
  entry.actorId = context.actorId
  assert.ok(!parishTasks(state,context).some(task => task.action === 'Review update'))
})
