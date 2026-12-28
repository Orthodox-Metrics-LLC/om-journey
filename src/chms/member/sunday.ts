import { bookingState, type Booking } from './member-week'
import { DEMO_NOW, type ChmsRow, type ChmsState } from '../core'
import { comingSunday } from '../home/day'
import { eventSpan } from '../modules/event-calendar'
import { currentOperationsCatalog } from '../modules/events'
import { currentPerson, listedMember } from '../modules/member-scope'
import type { PortalSummary } from '../modules/portal'
import { scheduledServices } from './request-history'

type Stop = {
  id:string; title:string; start:string; end:string; first:string; last:string; location:string; shared:boolean
  groups:{status:Booking; names:string[]}[]
  duties:ChmsRow[]
  present:Set<string>
  conflicts:Set<string>
  gap?:number
}
type Choice = Pick<Stop,'title'|'id'> & {duty:ChmsRow}

function namesFor(summary:PortalSummary) {
  const people = summary.family.filter(row => currentPerson(row) && listedMember(row,summary.household))
  const labels = new Map<string,string>()
  for (const person of people) {
    const first = String(person.firstName ?? '').trim()
    const key = (value:unknown) => String(value ?? '').trim().toLowerCase()
    const same = people.filter(row => key(row.firstName) === key(first))
    const last = String(person.lastName ?? '').trim()
    const full = same.filter(row => key(row.lastName) === key(last))
    const year = /^\d{4}-\d\d-\d\d$/.test(person.birthDate) ? person.birthDate.slice(0,4) : ''
    const hint = year && full.filter(row => String(row.birthDate).startsWith(year)).length === 1 ? year : person.id
    const name = [first,same.length > 1 && last].filter(Boolean).join(' ') || 'Family member'
    labels.set(person.id,person.id === summary.person.id ? 'You' : full.length > 1 ? name + ' (' + hint + ')' : name)
  }
  return labels
}

// Use the member projection even when a staff user visits My Parish. Only a
// current personal invitation with an actual commitment joins the public list.
// Dates confirmed by the priest carry no invented time, venue or register data.
export function sundayItinerary(state:ChmsState,summary:PortalSummary,day=comingSunday()) {
  const {household,person} = summary
  const zone = state.settings.timezone
  const venues = new Map(currentOperationsCatalog(state).facilities.filter(row =>
    row.tenantId === state.tenantId).map(row => [row.id,row.name]))
  const names = namesFor(summary)
  const stops:Stop[] = []
  const unscheduled:Choice[] = []
  if (household.tenantId !== state.tenantId || household.status !== 'active' ||
      !listedMember(person,household) || !currentPerson(person) || !names.has(person.id)) {
    return {stops,unscheduled,services:[],names:new Map<string,string>()}
  }
  const eligible = new Map(summary.upcoming.map(event => [event.id,event]))
  const assignments = summary.assignments.filter(row => row.tenantId === state.tenantId &&
    row.personId === person.id && row.date === day && ['accepted','pending','substitute_requested'].includes(row.status))
  const services = scheduledServices(summary).filter(row => row.scheduleDate === day)
  for (const event of eligible.values()) {
    if (event.tenantId !== state.tenantId || event.status !== 'published' ||
        !['public','private'].includes(event.visibility)) continue
    const shared = event.visibility === 'public'
    const start = Date.parse(event.start), end = Date.parse(event.end)
    if (!Number.isFinite(start) || !(end > start) || end <= Date.parse(DEMO_NOW)) continue
    const {first,last} = eventSpan(event,zone)
    if (first > day || last < day) continue
    const parties = summary.registrations.filter(row => row.tenantId === state.tenantId &&
      row.eventId === event.id && (!row.householdId || row.householdId === household.id))
    const duties = assignments.filter(row => row.eventId === event.id && row.date === first)
    const present = new Set<string>()
    if (duties.some(row => row.status === 'accepted' ||
      (row.status === 'substitute_requested' && row.priorStatus === 'accepted'))) present.add(person.id)
    const groups:Stop['groups'] = []
    for (const party of parties) {
      const status = bookingState([party])
      if (!status) continue
      if (status === 'review') {
        if (party.familyReview === true) groups.push({status,names:[]})
        continue
      }
      const ids:unknown = party.participantIds ?? party.personIds ?? [party.personId]
      if (!Array.isArray(ids) || !ids.length || !ids.every(id => names.has(id))) continue
      if (status === 'confirmed') ids.forEach(id => present.add(id))
      groups.push({status,names:ids.map(id => names.get(id)!)})
    }
    if (!shared && !groups.length && !duties.length) continue
    stops.push({first,last,id:event.id,title:event.title,start:event.start,end:event.end,shared,groups,duties,
      location:venues.get(event.facilityId) || 'Room to confirm',present,conflicts:new Set()})
  }
  for (const duty of assignments) {
    if (stops.some(stop => stop.duties.includes(duty))) continue
    // A duty can reference the first date of a series. Don't borrow that
    // service's time, location or duration for a later Sunday.
    const event = eligible.get(duty.eventId)
    if (event && (event.tenantId !== state.tenantId || event.status !== 'published' ||
      !['public','private'].includes(event.visibility) || !Number.isFinite(Date.parse(event.start)) ||
      !(Date.parse(event.end) > Date.parse(event.start)) || eventSpan(event,zone).first === day)) continue
    unscheduled.push({id:duty.eventId,title:event?.title || 'Service assignment',duty})
  }
  stops.sort((a,b) => Date.parse(a.start)-Date.parse(b.start) || Date.parse(a.end)-Date.parse(b.end) ||
    a.title.localeCompare(b.title))
  // Overlapping listings only become a conflict for the same confirmed person.
  // The longest active interval determines when the next free gap begins.
  let latest = 0
  let active:Stop[] = []
  for (const stop of stops) {
    const start = Date.parse(stop.start)
    active = active.filter(other => Date.parse(other.end) > start)
    for (const other of active) for (const id of stop.present) if (other.present.has(id)) {
      other.conflicts.add(id)
      stop.conflicts.add(id)
    }
    if (latest && start >= latest) stop.gap = Math.floor((start-latest)/60000)
    latest = Math.max(latest,Date.parse(stop.end))
    active.push(stop)
  }
  return {stops,unscheduled,services,names}
}

export function between(minutes:number) {
  if (minutes === 0) return 'Back to back'
  const hours = Math.floor(minutes/60)
  return [hours ? hours + ' hr' : '', minutes%60 ? minutes%60 + ' min' : '', 'between events'].filter(Boolean).join(' ')
}
