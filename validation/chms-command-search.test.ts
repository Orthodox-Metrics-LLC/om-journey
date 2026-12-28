import test from 'node:test'
import assert from 'node:assert/strict'
import { createState, demoContext, projectState, type ChmsRole } from '../src/chms/core'
import { CHMS_MODULES } from '../src/chms/registry'
import { directoryHints } from '../src/chms/family/directory-hints'
import { memberRequest, searchParish, workspaceActions } from '../src/chms/home/search'

function view(role: ChmsRole) {
  const context = demoContext(role)
  const state = projectState(createState(CHMS_MODULES), CHMS_MODULES, context)
  const paths = (query: string) => workspaceActions(state, context, query).map(item => item.path)
  const find = (query: string) => searchParish(state, context, query)
  return { state, context, paths, find }
}

test('plain office phrases open one permitted workflow and keep specific searches intact', () => {
  const { state, context, paths, find } = view('secretary')
  for (const [path, ...requests] of [
    ['/events/new', 'new event', 'create an event', 'schedule a new parish event'],
    ['/people/welcome', 'new family', 'register a household', 'Add a member', 'add person', 'welcome a visitor'],
    ['/people/import', 'import', 'CSV', 'upload spreadsheet', 'import people', 'merge duplicates', 'duplicate profiles'],
    ['/people/corrections', 'corrections', 'review profile corrections'],
    ['/people/households', 'households', 'find a family'],
    ['/people', 'directory', 'parish directory', 'Contacts', 'address book', 'person', 'change address'],
    ['/communications/compose', 'email', 'compose a message', 'draft an email'],
    ['/parish', 'today'],
    ['/orthodox/calendar', 'church dates', 'liturgical calendar', 'orthodox calendar'],
  ]) {
    for (const request of requests) {
      assert.deepEqual(paths(request), [path], request)
      assert.deepEqual(workspaceActions(state, { ...context, tenantId: 'other' }, request), [])
    }
  }
  assert.deepEqual(paths('new'), [])
  assert.deepEqual(find('new event'), [])
  assert.deepEqual(find('contacts'), [])
  assert.deepEqual(paths('New Year parish fellowship'), [])
  assert.equal(find('New Year parish fellowship')[0].path, '/events/e025')
  const gathering = state.collections.events.find(row => row.id === 'e025')!
  gathering.title = 'New Event'
  assert.equal(find('new event')[0].path, '/events/e025', 'A real matching title is still a choice')
})

test('staff shortcuts follow the current role and never grant a new capability', () => {
  for (const role of ['treasurer', 'council', 'maintenance', 'ministry_leader', 'operations', 'parishioner'] as const) {
    const { paths, find } = view(role)
    for (const phrase of ['new family', 'add a person', 'import', 'merge', 'profile corrections', 'change address']) {
      assert.deepEqual(paths(phrase), [], role + ' ' + phrase)
    }
    assert.deepEqual(paths('new event'), role === 'operations' ? ['/events/new'] : [])
    assert.deepEqual(paths('email'), role === 'ministry_leader' ? ['/communications/compose'] : [])
    assert.deepEqual(find('new event'), [])
    assert.deepEqual(paths('directory'), role === 'maintenance' || role === 'parishioner' ? [] : ['/people'])
    assert.deepEqual(paths('church dates'), role === 'treasurer' || role === 'parishioner' ? [] : ['/orthodox/calendar'])
  }
})

test('office duplicate hints agree across search and directory without indexing personal details', () => {
  const { state, context, find } = view('administrator')
  const hints = directoryHints(state, context)
  const people = find('Anna Cedar043')
  assert.equal(people.length, 2)
  assert.equal(hints.get('p163'), 'Born 1981')
  assert.equal(hints.get('p283'), 'Born 2015')
  for (const person of people) {
    const row = state.collections.people.find(item => person.path === '/people/' + item.id)!
    assert.ok(person.group.endsWith(' · ' + hints.get(row.id)))
    for (const detail of [row.birthDate, row.email, row.phone, row.householdId]) {
      if (detail) assert.ok(!JSON.stringify(person).includes(detail))
    }
  }
  assert.deepEqual(find('Anna Cedar043 2015'), [])
  state.collections.people = state.collections.people.filter(row => row.id !== 'p163')
  assert.equal(directoryHints(state, context).has('p283'), false)
  assert.doesNotMatch(find('Anna Cedar043')[0].group, /Born|Profile/)
})

test('ambiguous or unverified years fall back to the existing profile key only for full staff rows', () => {
  const { state, context, find } = view('priest')
  const adult = state.collections.people.find(row => row.id === 'p163')!
  const other = state.collections.people.find(row => row.id === 'p283')!
  for (const year of [adult.birthDate, 'bad date', undefined]) {
    other.birthDate = year
    assert.equal(directoryHints(state, context).get('p283'), 'Profile p283')
    assert.ok(find('Anna Cedar043').some(item => item.group.endsWith(' · Profile p283')))
  }
  other.tenantId = 'elsewhere'
  assert.equal(directoryHints(state, context).has(adult.id), false)
  assert.equal(find('Anna Cedar043').length, 1)
  assert.equal(directoryHints(state, { ...context, tenantId: 'elsewhere' }).size, 0)
  other.tenantId = context.tenantId
  for (const projection of ['donor_contact', 'family', 'directory']) {
    other.projection = projection
    assert.equal(directoryHints(state, context).has(adult.id), false)
    assert.doesNotMatch(JSON.stringify(find('Anna Cedar043')), /Born/)
  }
  for (const role of ['parishioner', 'operations', 'treasurer', 'ministry_leader', 'council', 'maintenance'] as const) {
    assert.equal(directoryHints(state, demoContext(role)).size, 0)
  }
})

test('member search opens a service choice only for an explicit, matching request', () => {
  const { state, context } = view('parishioner')
  for (const [phrase, choice] of [
    ['baptism', 'baptism_preparation'], ['Prepare for a wedding', 'marriage_preparation'],
    ['ask for a baptismal certificate', 'certificate'], ['marriage certificate', 'certificate'],
    ['Request a memorial service', 'memorial'], ['home blessing', 'house_blessing'],
    ['meet with the priest', 'clergy_appointment'], ['catechism classes', 'catechumen'],
  ]) {
    const result = memberRequest(state,context,phrase)
    assert.equal(result?.service,choice)
    assert.equal(result?.path,'/my-parish/requests/service')
  }
  for (const phrase of ['Memorial Sunday', 'Baptism of Peter', 'wedding party', 'clergy', 'grave', 'request', '']) {
    assert.equal(memberRequest(state,context,phrase),undefined)
  }
  assert.equal(memberRequest(state,demoContext('priest'),'baptism'),undefined)
  assert.equal(memberRequest(state,{...context,tenantId:'elsewhere'},'baptism'),undefined)
})

test('How do I gives a role-specific next step without returning record or household details', () => {
  const {paths,state,context} = view('parishioner')
  for (const [query,url] of [
    ['How do I print a prayer list?', '/my-parish/family/prayer-card'],
    ['Where are my donation receipts?', '/my-parish/giving'],
    ['Where can I find a grave?', '/my-parish/requests/contact'],
    ['How can I update my phone number?', '/my-parish/family'],
    ['I need a substitute', '/my-parish/serve'],
    ['Where are my assignments?', '/my-parish/serve'],
    ['How do I join a ministry?', '/my-parish/serve'],
    ['How do I ask the office a question?', '/my-parish/requests/contact'],
    ['Where is my service request?', '/my-parish/requests'],
    ['How do I request a service?', '/my-parish/requests/service'],
    ['Where is my baptism certificate?', '/my-parish/requests'],
    ['How do I see my shared records?', '/orthodox/references'],
  ]) assert.deepEqual(paths(query),[url],query)
  assert.equal(memberRequest(state,context,'Where is my baptism certificate?'),undefined)
  assert.equal(memberRequest(state,context,'How do I get a copy of my baptismal certificate?')?.service,'certificate')
  assert.equal(memberRequest(state,context,'How do I get a copy of a baptism certificate for John?'),undefined)
  assert.deepEqual(paths('How do I add a family?'),[])
  assert.deepEqual(paths('How do I view all private records?'),[])
  assert.deepEqual(paths('How do I register a walk-in?'),[])
  for (const role of ['administrator','secretary','priest','treasurer','council','ministry_leader','operations','maintenance','parishioner'] as const) {
    const {paths,context,state} = view(role)
    const list = workspaceActions(state,context,'How do I…?')
    assert.ok(list.length>1)
    assert.equal(list.length,new Set(list.map(row => row.path)).size)
    assert.doesNotMatch(JSON.stringify(list),/Iris009|Cedar043|FICTIONAL-OMR|wr-demo|p009|h009/i)
    assert.deepEqual(workspaceActions(state,{...context,tenantId:'other'},'How do I'),[])
    assert.deepEqual(paths('How do I print a council report?'), ['administrator','priest','treasurer','council'].includes(role) ? ['/stewardship/finance'] : [])
    assert.deepEqual(paths('How do I revoke a reference?'), role === 'priest' ? ['/orthodox/references'] : [])
    assert.deepEqual(paths('How do I print a bulletin?'), ['administrator','secretary','priest'].includes(role) ? ['/communications/bulletin/2026-11-08'] : [])
  }
})

test('directory questions distinguish a lookup from registering a new household', () => {
  const {paths} = view('secretary')
  for (const query of ['How do I find a member?', 'Where can I look up a parishioner?', 'Help me search for an existing person']) {
    assert.deepEqual(paths(query), ['/people'], query)
  }
  for (const query of ['How do I find a family?', 'Where can I look up a household?']) {
    assert.deepEqual(paths(query), ['/people/households'], query)
  }
  for (const query of ['How do I register a member?', 'How do I welcome a new family?', 'I need to add a household']) {
    assert.deepEqual(paths(query), ['/people/welcome'], query)
  }
  assert.deepEqual(view('maintenance').paths('How do I find a member?'), [])
  assert.deepEqual(view('parishioner').paths('How do I register a member?'), [])
})

test('office request questions offer both queues until the kind of request is known', () => {
  for (const role of ['secretary','administrator','priest'] as const) {
    const {paths} = view(role)
    for (const query of ['Where are the requests?', 'How do I review an office request?', 'How do I review a family reply?']) {
      assert.deepEqual(paths(query), ['/orthodox','/forms'], role + ' ' + query)
    }
    assert.deepEqual(paths('Where are office questions?'), ['/forms'])
    assert.deepEqual(paths('How do I review form submissions?'), ['/forms'])
    assert.deepEqual(paths('Where are the memorial requests?'), ['/orthodox'])
    assert.deepEqual(paths('How do I review a service request?'), ['/orthodox'])
  }
  for (const role of ['operations','treasurer','ministry_leader','council','maintenance'] as const) {
    assert.deepEqual(view(role).paths('Where are the requests?'), [], role)
  }
  assert.deepEqual(view('parishioner').paths('Where are the requests?'), ['/my-parish/requests'])
})

test('Sunday guidance matches the service and coverage shown to each role', () => {
  for (const role of ['secretary','administrator','priest','ministry_leader','operations','treasurer','maintenance','council'] as const) {
    const {state,context,paths} = view(role)
    const [sunday] = workspaceActions(state,context,'How do I prepare for Sunday?')
    assert.equal(sunday.path, '/parish/sunday')
    const manager = ['administrator','priest','ministry_leader'].includes(role)
    assert.match(sunday.group, manager ? /team’s coverage/ : role === 'secretary' ? /confirmed services/ : /your own duties/)
    assert.deepEqual(paths('How do I check Sunday coverage?'), manager ? ['/parish/sunday'] : [], role)
    if (!manager) assert.deepEqual(paths('Where are my assignments?'), ['/my-parish/serve'], role)
  }
})

test('an active welcome desk is separate from a question about calendar dates', () => {
  const {state,paths} = view('secretary')
  assert.deepEqual(paths('Where is the calendar?'),['/events'])
  assert.deepEqual(paths('Where can I find a grave?'),['/remembrance'])
  const query = 'How do I check in a walk-in?'
  assert.deepEqual(paths(query),['/events/e010/check-in'])
  const event = state.collections.events.find(row => row.id === 'e010')!
  state.collections.events.push({...event,id:'e099',title:'Another service'})
  assert.deepEqual(paths(query),['/events'])
  assert.deepEqual(paths('How do I check in a walk-in named Peter?'),[])
})

test('welcome topics select only published household forms, keeping event seats and staff registration separate', () => {
  const {state,context} = view('parishioner')
  const action = (phrase:string) => workspaceActions(state,context,phrase)[0]
  for (const phrase of ['Visitor welcome','I’m visiting','How do I plan my first visit?']) assert.equal(action(phrase)?.intake,'visitor',phrase)
  for (const phrase of ['How do I register my family?', 'I want to join the parish', 'New member registration']) {
    assert.equal(action(phrase)?.intake,'new-member',phrase)
    assert.equal(action(phrase)?.path,'/my-parish/requests/forms')
  }
  assert.equal(action('I’m new here!')?.path,'/my-parish/requests/forms')
  assert.equal(action('I’m new here!')?.intake,undefined)
  assert.equal(action('How do I register for an event?')?.path,'/my-parish/events')
  const example = state.collections.forms.find(row => row.id === 'form-visitor')!
  state.collections.forms.push({...example,id:'another-form'})
  example.status = 'draft'
  assert.equal(action('Visitor welcome'),undefined)
  assert.doesNotMatch(action('New here')!.group,/visitor/i)
  state.collections.forms.find(row => row.id === 'form-new-member')!.isPublic = false
  assert.equal(action('Join the parish'),undefined)
  assert.equal(action('New here'),undefined)
})

test('households can distinguish school-year enrollment from one Sunday and still find the office if enrollment closes', () => {
  const {state,context,paths} = view('parishioner')
  const form = '/my-parish/requests/forms'
  const dates = '/my-parish/events'
  const question = 'How do I register my child for Sunday school?'
  assert.deepEqual(paths(question), [form,dates])
  assert.deepEqual(paths('How do I sign my child up for Sunday school?'),[form,dates])
  assert.deepEqual(paths('Where is the Sunday school form?'),[form])
  assert.deepEqual(paths('How do I book one Sunday school class?'),[dates])
  assert.deepEqual(paths('How do I enroll my child in Sunday school this year?'),[form])
  assert.deepEqual(paths('Sunday school'),[])
  assert.deepEqual(paths('How do I register Peter for Sunday school?'),[])
  const school = state.collections.forms.find(row => row.id === 'form-sunday-school')!
  school.isPublic = false
  assert.deepEqual(paths(question),['/my-parish/requests/contact',dates])
  school.isPublic = true
  school.tenantId = 'other'
  assert.deepEqual(paths('Where is the Sunday school form?'),['/my-parish/requests/contact'])
  assert.deepEqual(workspaceActions(state,{...context,tenantId:'elsewhere'},question),[])
})

test('specific questions guide service follow-up, check-in, prayer names and source review without conferring access', () => {
  const {state,context,paths} = view('parishioner')
  assert.equal(memberRequest(state,context,'How do I get married?')?.service,'marriage_preparation')
  assert.equal(memberRequest(state,context,'I want to arrange a memorial')?.service,'memorial')
  assert.equal(memberRequest(state,context,'How do I arrange a memorial for Peter?'),undefined)
  assert.deepEqual(paths('Where is my family?'),['/my-parish/family'])
  assert.deepEqual(paths('How do I update my contact information?'),['/my-parish/family'])
  assert.deepEqual(paths('How do I contact my priest?'),['/my-parish/requests/contact'])
  assert.deepEqual(paths('How do I cancel my appointment?'),['/my-parish/requests'])
  assert.deepEqual(paths('How do I add a child?'),['/my-parish/requests/contact'])
  const office = view('secretary')
  assert.deepEqual(office.paths('How do I review an office inquiry?'),['/forms'])
  assert.deepEqual(office.paths('Where are office inquiries?'),['/forms'])
  assert.deepEqual(office.paths('How do I check in a family?'),['/events/e010/check-in'])
  assert.deepEqual(office.paths('How do I register a family?'),['/people/welcome'])
  assert.deepEqual(office.paths('How do I book a family?'),['/events'])
  assert.deepEqual(office.paths('How do I fix a profile?'),['/people'])
  assert.deepEqual(office.paths('How do I find a grave on the map?'),['/remembrance'])
  for (const role of ['administrator','secretary','priest','treasurer','council','ministry_leader','operations','maintenance','parishioner'] as const) {
    const current = view(role)
    assert.deepEqual(current.paths('How do I print a visit sheet?'),['priest','secretary','administrator'].includes(role) ? ['/remembrance'] : [],role)
    assert.deepEqual(current.paths('How do I link a record?'),role === 'priest' ? ['/orthodox/references'] : [],role)
    assert.deepEqual(current.paths('How do I share a baptism?'),role === 'priest' ? ['/orthodox/references'] : [],role)
    assert.deepEqual(current.paths('How do I print prayer names?'),role === 'priest' ? ['/parish/sunday'] : role === 'parishioner' ? ['/my-parish/family/prayer-card'] : [],role)
  }
})
