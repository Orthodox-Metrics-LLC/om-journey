import { can, type ChmsContext, type ChmsState } from '../core'
import { activityTerms } from '../ministries/activities'
import { familySearch } from '../family/welcome'
import { checkInOpen, eventSpan } from '../modules/event-calendar'
import { isOffice, personLabel, shortDate, upcomingEvents } from './day'

type Result = { label: string; group: string; path: string; symbol: string; terms?: string }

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
  '/my-parish/events': 'calendar bookings registration schedule',
  '/my-parish/requests': 'contacts questions office replies',
  '/my-parish/inbox': 'messages announcements',
  '/orthodox/references': 'om records sacraments references',
  '/orthodox/calendar': 'faith worship liturgical feasts',
  '/my-parish/requests/service': services,
  '/my-parish/giving': gifts,
  '/ministries': 'assignments shifts rota schedule volunteers',
}

const words = (value: string) => familySearch(value.replace(/[-‐‑–]/gu, ' ')).split(' ')

export function matchesWorkspace(item: { path: string; label: string; group: string; terms?: string }, query: string) {
  const phrase = familySearch(item.label + ' ' + item.group)
  const extra = (item.terms ?? aliases[item.path] ?? '').split(' ')
  return words(query).every(word => phrase.includes(word) || extra.some(term => term.startsWith(word)))
}

// Offer direct actions only while searching. No applicant, donor, or private
// request data is indexed to provide these shortcuts.
export function workspaceActions(state: ChmsState, context: ChmsContext, query: string): Result[] {
  if (state.tenantId !== context.tenantId || familySearch(query).length < 2 || context.role === 'parishioner') return []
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
  const matches = rows.filter(item => {
    const title = familySearch(item.label + ' ' + (item.terms ?? '') + ' ' + item.group)
    return tokens.every(token => title.includes(token))
  }).sort((a, b) => searchRank(a.label, search) - searchRank(b.label, search))
  // Distinguish identical permitted names without adding ages, relationships or contact details.
  const profiles = new Map<string, Result[]>()
  for (const item of matches) {
    if (item.symbol !== 'people') continue
    const key = familySearch(item.label + ' ' + item.group)
    if (!profiles.has(key)) profiles.set(key, [])
    profiles.get(key)!.push(item)
  }
  for (const group of profiles.values()) {
    if (group.length > 1) group.forEach((item, index) => { item.group += ' · Profile ' + (index + 1) + ' of ' + group.length })
  }
  return matches
}
