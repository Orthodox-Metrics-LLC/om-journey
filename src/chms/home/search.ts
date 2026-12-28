import { can, type ChmsContext, type ChmsState } from '../core'
import { questionText, taskHelp, trackingRequest } from './task-help'
import { activityTerms } from '../ministries/activities'
import { directoryHints } from '../family/directory-hints'
import { welcomeAction, type WelcomeForm } from '../member/welcome-forms'
import { familySearch } from '../family/welcome'
import { checkInOpen, eventSpan } from '../modules/event-calendar'
import { serviceIcon, type ParishService } from '../worship/service-icons'
import { human, isOffice, personLabel, shortDate, upcomingEvents } from './day'

type Result = { label: string; group: string; path: string; symbol: string; terms?: string; intake?: WelcomeForm }

export function openDesks(state: ChmsState, context: ChmsContext, day = '') {
  if (state.tenantId !== context.tenantId || !can(context, 'events.manage')) return []
  return upcomingEvents(state).filter(event => {
    if (event.tenantId !== context.tenantId || !checkInOpen(event)) return false
    if (!day) return true
    const { first, last } = eventSpan(event, state.settings.timezone)
    return day >= first && day <= last
  })
}

const services = 'baptism christening wedding marriage blessing memorial pastoral clergy appointment catechumen certificate'
const gifts = 'gifts donations donate offerings contributions'
const aliases: Record<string, string> = {
  '/remembrance': 'om cemetery memorials graves',
  '/my-parish/family/prayer-card': 'prayers list diptychs living departed print my',
  '/my-parish/serve': 'substitute cover openings shifts rota volunteer schedule',
  '/my-parish/events': 'calendar bookings registration schedule',
  '/events': 'parish calendar',
  '/my-parish/requests': 'contacts questions office replies',
  '/my-parish/inbox': 'messages announcements',
  '/orthodox/references': 'om records sacraments references',
  '/orthodox/calendar': 'church calendar faith worship liturgical feasts',
  '/my-parish/requests/service': services,
  '/my-parish/giving': gifts + ' receipts history statement',
  '/ministries': 'assignments shifts rota schedule volunteers',
}

const words = (value: string) => familySearch(value.replace(/[-‐‑–]/gu, ' ')).split(' ')

// Translate an explicit request into one of the seven existing choices.
// A search for a certificate should never open baptism preparation.
const requests: [ParishService, RegExp][] = [
  ['certificate', /^(?:(?:baptism(?:al)?|marriage|wedding|church) )?certificates?$/],
  ['baptism_preparation', /^(?:baptism|christening)(?: preparation)?$/],
  ['marriage_preparation', /^(?:marriage|wedding)(?: preparation)?$/],
  ['memorial', /^memorial(?: service| date)?$/],
  ['house_blessing', /^(?:house|home) blessing$/],
  ['catechumen', /^(?:catechumen|catechism|catechesis)(?: class| classes)?$/],
  ['clergy_appointment', /^(?:(?:clergy|priest) appointment|(?:meet|talk|speak)(?: with| to)? priest|appointment with priest)$/],
]

export function memberRequest(state: ChmsState, context: ChmsContext, query: string) {
  if (context.role !== 'parishioner' || state.tenantId !== context.tenantId ||
      !can(context,'portal.self') || !can(context,'worship.read')) return
  if (trackingRequest(query)) return
  const phrase = words(questionText(query) ?? query).filter(word => !['a','an','the','my'].includes(word)).join(' ')
    .replace(/^get married$/, 'marriage')
    .replace(/^(?:request|ask for|arrange|plan|schedule|order|get|book|prepare for) /, '')
    .replace(/^copy of (?=.+certificates?$)/, '')
  const service = requests.find(([,pattern]) => pattern.test(phrase))?.[0]
  if (!service) return
  return { path:'/my-parish/requests/service', label:human(service), symbol:serviceIcon(service),
    group:'Start a request for parish review', service }
}

export function matchesWorkspace(item: { path: string; label: string; group: string; terms?: string }, query: string) {
  const phrase = familySearch(item.label + ' ' + item.group)
  const extra = (item.terms ?? aliases[item.path] ?? '').split(' ')
  return words(query).every(word => phrase.includes(word) || extra.some(term => term.startsWith(word)))
}

// Match whole requests, not fragments of a parishioner's name or an event
// title. Each shortcut opens an existing screen and never submits anything.
function officeShortcut(query: string): (Result & { capability: string }) | undefined {
  const request = words(query).filter(word => !['a', 'an', 'the'].includes(word)).join(' ')
  if (/^(?:new|create|schedule|plan|add) (?:new )?(?:parish )?event$/.test(request)) {
    return { capability: 'events.manage', path: '/events/new', label: 'Create event', group: 'Parish calendar', symbol: 'calendar' }
  }
  if (/^(?:add|new|create|register|welcome) (?:new )?(?:family|household|member|person|parishioner|visitor|someone|profile)$/.test(request)) {
    return { capability: 'people.manage', path: '/people/welcome', label: 'Welcome a family', group: 'Register one person or a household', symbol: 'family' }
  }
  if (request === 'import' || request === 'merge'
    || /^(?:(?:upload|import) )?(?:csv|excel|spreadsheet)$/.test(request)
    || /^(?:(?:merge|find|review) )?(?:duplicates?|duplicate (?:profiles|people))$/.test(request)
    || /^(?:import|upload|merge) (?:people|members|profiles|contacts|families)$/.test(request)) {
    return { capability: 'people.manage', path: '/people/import', label: 'Import & merge', group: 'Review people and duplicates', symbol: 'people' }
  }
  if (/^(?:review )?(?:profile |member |contact )?corrections?$/.test(request)) {
    return { capability: 'people.manage', path: '/people/corrections', label: 'Profile corrections', group: 'Review requested changes', symbol: 'people' }
  }
  if (/^(?:family directory|households?|(?:find|look up|search for) (?:existing )?(?:family|household))$/.test(request)) {
    return { capability: 'people.directory', path: '/people/households', label: 'Households', group: 'Find a family', symbol: 'family' }
  }
  if (/^(?:change|update|edit|fix|correct) (?:address|email|phone|contact details|profile)$/.test(request)) {
    return { capability: 'people.manage', path: '/people', label: 'Find a person', group: 'Open a profile to edit contact details', symbol: 'people' }
  }
  if (/^(?:(?:parish |member |people )?directory|address book|contacts?|person|(?:find|look up|search for) (?:existing )?(?:person|member|parishioner))$/.test(request)) {
    return { capability: 'people.directory', path: '/people', label: 'People & Households', group: 'Search the directory', symbol: 'people' }
  }
  if (/^(?:email|(?:new|compose|draft|write) (?:email|message))$/.test(request)) {
    return { capability: 'communications.manage', path: '/communications/compose', label: 'Compose a message', group: 'Communications · Start a draft', symbol: 'message' }
  }
  if (request === 'today') {
    return { capability: 'portal.self', path: '/parish', label: 'Parish home', group: 'Today at the parish', symbol: 'home' }
  }
  if (/^(?:church dates|(?:church|liturgical|orthodox) calendar|feasts?|fasts?)$/.test(request)) {
    return { capability: 'worship.read', path: '/orthodox/calendar', label: 'Church dates', group: 'Feasts & fasts', symbol: 'calendar' }
  }
}

// A single Sunday and a school year are different commitments. A general
// registration question should give the family a choice. Use the existing
// form picker so the person filling it in is never selected as the child.
function schoolOptions(state:ChmsState,context:ChmsContext,topic:string):Result[] {
  const terms = words(topic)
  if (!/\bsunday school\b/.test(terms.join(' '))) return []
  const allowed = new Set(('a an the for in my our to sunday school year class classes child children kid kids ' +
    'enroll enrol enrollment enrolment register registration sign up form book place one single date this attend join').split(' '))
  if (terms.some(word => !allowed.has(word))) return []
  const phrase = terms.join(' ')
  const options:Result[] = []
  const yearOnly = /\b(?:year|form|enroll|enrol|enrollment|enrolment)\b/.test(phrase)
  const dateOnly = !yearOnly && /\b(?:single|one|date|this)\b/.test(phrase)
  const published = state.collections.forms.some(form => form.tenantId === context.tenantId &&
    form.id === 'form-sunday-school' && form.type === 'sunday-school' && form.isPublic === true && form.status === 'published')
  if (!dateOnly && can(context,'portal.self')) {
    options.push(published
      ? {path:'/my-parish/requests/forms',symbol:'forms',label:'Sunday school year',
        group:'Choose the school form, then Child attending. The parish reviews enrollment.'}
      : {path:'/my-parish/requests/contact',symbol:'message',label:'Ask about Sunday school',
        group:'The school-year form is unavailable. Ask the office how to enroll.'})
  }
  if (!yearOnly && can(context,'events.read')) options.push({path:'/my-parish/events',symbol:'calendar',
    label:'One Sunday school class',group:'Search for Sunday school, choose the date and check available places.'})
  return options
}

// Offer direct actions only while searching. No applicant, donor, or private
// request data is indexed to provide these shortcuts.
export function workspaceActions(state: ChmsState, context: ChmsContext, query: string): Result[] {
  if (state.tenantId !== context.tenantId || familySearch(query).length < 2) return []
  const question = questionText(query)
  const tracking = context.role === 'parishioner' && trackingRequest(query)
  if (context.role === 'parishioner' && question && !tracking) {
    const school = schoolOptions(state,context,question)
    if (school.length) return school
  }
  const welcome = context.role === 'parishioner' && !tracking
    ? welcomeAction(state,context,question ?? familySearch(query).replace(/[.?!…]+$/u,'').trim()) : undefined
  if (welcome && question !== '') return [welcome]
  const shortcut = context.role === 'parishioner' ? undefined : officeShortcut(question ?? query)
  // Keep an explicit directory lookup ahead of the looser "welcome a family" task.
  if ((question !== undefined || tracking) && shortcut?.capability !== 'people.directory') {
    // If more than one desk is active, let the operator choose the event.
    const desks = openDesks(state,context)
    const current = desks.length === 1 ? {id:desks[0].id,title:desks[0].title} : undefined
    const topics = taskHelp(context,question ?? '',current,tracking)
    if (welcome) return [...topics,welcome]
    if (topics.length || !question || context.role === 'parishioner') return topics
  }
  if (context.role === 'parishioner') return []
  if (shortcut) {
    const { capability, ...destination } = shortcut
    return can(context, capability) ? [destination] : []
  }
  const actions: Result[] = []
  // A title-only search should still open the event details, not its desk.
  if (can(context, 'events.manage') && words(query).some(word => /^(?:che|att|arr)/.test(word))) {
    const desks = openDesks(state, context)
    const terms = 'checkin attendance arrivals'
    for (const event of desks) actions.push({
      path: '/events/' + event.id + '/check-in', label: 'Check in · ' + event.title,
      group: 'Open now', symbol: 'people', terms,
    })
    if (!desks.length) actions.push({ path: '/events', label: 'Check in', group: 'Find an event', symbol: 'calendar', terms })
  }
  if (can(context, 'worship.read')) actions.push({
    path: '/orthodox/submit', label: 'Request a service', group: 'Baptism, marriage & blessings', symbol: 'cross', terms: services,
  })
  if (can(context, 'giving.manage')) {
    actions.push({ path: '/stewardship/give', label: 'Record a gift', group: 'Stewardship', symbol: 'giving', terms: gifts })
    actions.push({ path: '/stewardship/deposits', label: 'Deposits', group: 'Stewardship', symbol: 'giving', terms: 'batch reconcile cash' })
  } else if (can(context, 'giving.read')) {
    actions.push({ path: '/stewardship/giving', label: 'Find a gift', group: 'Stewardship', symbol: 'giving', terms: gifts })
  }
  return actions.filter(item => matchesWorkspace(item, query))
}
export function searchRank(label: string, normalized: string) {
  const name = familySearch(label)
  return name === normalized ? 0 : name.startsWith(normalized) ? 1 : 2
}

export function searchParish(state: ChmsState, context: ChmsContext, query: string): Result[] {
  const search = familySearch(query)
  if (state.tenantId !== context.tenantId || search.length < 2) return []
  const rows: Result[] = []
  const c = state.collections
  const local = (row: {tenantId:string}) => row.tenantId === context.tenantId
  const office = isOffice(context)
  if (can(context, 'people.directory')) {
    const visible = new Set<string>()
    for (const person of c.people) {
      // The API also returns donor contacts for finance. Don't turn those into directory results.
      if (!local(person) || (!office && !['family', 'directory'].includes(person.projection))) continue
      visible.add(person.id)
      const name = personLabel(person)
      const group = ['People', person.status === 'deceased' && 'Departed', person.ecclesiasticalName].filter(Boolean).join(' · ')
      rows.push({ symbol: 'people', label: name, group, path: '/people/' + person.id,
        terms: [person.ecclesiasticalName, person.baptismalName].filter(Boolean).join(' ') })
      if (office && person.status === 'deceased') rows.push({ symbol: 'candle', label: name, group: 'Remembrance', path: '/remembrance/' + person.id, terms: 'cemetery memorial' })
    }
    if (office) {
      for (const family of c.households) {
        if (local(family) && visible.has(family.anchorPersonId)) rows.push({
          symbol: 'family', label: family.name, group: 'Household · Open family contact', path: '/people/' + family.anchorPersonId, terms: 'family',
        })
      }
    }
  }
  if (can(context, 'events.read')) for (const event of c.events) {
    if (local(event) && event.status === 'published') rows.push({
      symbol: 'calendar', label: event.title, group: 'Event · ' + shortDate(eventSpan(event, state.settings.timezone).first), path: '/events/' + event.id,
    })
  }
  if (can(context,'ministries.read')) for (const group of c.ministries) {
    if (local(group) && group.status === 'active') rows.push({ symbol: 'ministries', label: group.name, group: 'Ministry', path: '/ministries/' + group.id, terms: activityTerms(group) })
  }
  const tokens = search.split(' ')
  // For "new event", "New Year" plus its category "Event" is not a match.
  // Keep real title and name matches even when they coincide with an action.
  const byName = Boolean(officeShortcut(search))
  const matches = rows.filter(item => {
    const title = familySearch(item.label + ' ' + (item.terms ?? '') + (byName ? '' : ' ' + item.group))
    return tokens.every(token => title.includes(token))
  }).sort((a, b) => searchRank(a.label, search) - searchRank(b.label, search))
  // Add distinctions after matching so they cannot be used as search terms.
  const profiles = new Map<string, Result[]>()
  for (const item of matches) {
    if (item.symbol !== 'people') continue
    const key = familySearch(item.label + ' ' + item.group)
    if (!profiles.has(key)) profiles.set(key, [])
    profiles.get(key)!.push(item)
  }
  let hints: Map<string, string> | undefined
  for (const group of profiles.values()) {
    if (group.length < 2) continue
    hints ??= directoryHints(state, context)
    for (const [index, item] of group.entries()) {
      const hint = hints.get(item.path.slice('/people/'.length)) ?? 'Profile ' + (index + 1) + ' of ' + group.length
      item.group += ' · ' + hint
    }
  }
  return matches
}
