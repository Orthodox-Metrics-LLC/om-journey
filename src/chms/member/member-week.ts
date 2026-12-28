import { DEMO_DATE, DEMO_NOW, type ChmsContext, type ChmsRow, type ChmsState } from '../core'
import { dayText, eventSpan, clockText } from '../modules/event-calendar'
import type { PortalSummary } from '../modules/portal'

// A public post can acquire a notification ID when read. Its source stays
// stable for ordering and focus, while id is the current receipt target.
export type MemberNotice = {id: string; source: string; title: string; body: string; read: boolean; personal: boolean; at: string}
export function memberInbox(state: ChmsState, context: ChmsContext): MemberNotice[] {
  if (state.tenantId !== context.tenantId) return []
  const mine = (row: ChmsRow) => row.tenantId === context.tenantId && row.personId === context.personId
  const notices = state.collections.notifications.filter(mine)
  const messages = new Map(state.collections.messages.filter(message => message.tenantId === context.tenantId && message.status === 'sent').map(row => [row.id, row]))
  const delivered = new Set(state.collections.deliveries.filter(row => mine(row) && messages.has(row.messageId)).map(row => row.messageId))
  const entries = new Map<string, MemberNotice>()
  for (const row of notices) {
    const message = messages.get(row.messageId)
    const personal = message?.publicPost !== true
    const source = row.messageId || row.id
    entries.set(source, {
      id: row.id, source, title: row.title || 'Parish update', body: row.body || '', personal,
      read: row.status === 'read', at: message?.sentAt || row.createdAt,
    })
  }
  for (const message of messages.values()) {
    if (entries.has(message.id)) continue
    // Ordinary member projections already omit all unaddressed messages. Staff
    // projections may also include campaigns the person manages for the parish.
    const publicPost = message.publicPost === true
    if (!publicPost && !delivered.has(message.id)) continue
    entries.set(message.id, {
      id: message.id, source: message.id, title: message.title, body: message.body, read: false,
      personal: !publicPost, at: message.sentAt || message.createdAt,
    })
  }
  // The demo can stamp a whole day's messages at one instant. Use append
  // order for ties. Keep public posts in their original slots, but order
  // actual deliveries by send sequence (an older draft may go out last).
  const order = new Map<string, number>()
  const sent = [...delivered]
  let index = 0
  for (const source of messages.keys()) {
    if (entries.has(source)) order.set(delivered.has(source) ? sent[index++] : source, order.size)
  }
  for (const source of entries.keys()) if (!order.has(source)) order.set(source, order.size)
  return [...entries.values()].sort((a, b) => Number(a.read) - Number(b.read) ||
    Date.parse(b.at) - Date.parse(a.at) || order.get(b.source)! - order.get(a.source)!)
}

export function dutyLine(assignment: ChmsRow, event: ChmsRow, zone: string) {
  const date = dayText(assignment.date, { weekday: 'long', month: 'short', day: 'numeric' })
  const first = eventSpan(event, zone).first
  return date + ' · ' + (first === assignment.date ? clockText(event.start, zone) : 'Time to confirm')
}

export function currentDuties(summary: PortalSummary, events: ChmsRow[], zone: string, includeChanges = false) {
  const statuses = ['pending','accepted','substitute_requested']
  if (includeChanges) statuses.push('substituted')
  const published = new Map(events.filter(event => event.status === 'published').map(row => [row.id, row]))
  return summary.assignments.flatMap(row => {
    const event = published.get(row.eventId)
    if (!event || !row.date || row.date < DEMO_DATE || !statuses.includes(row.status)) return []
    if (row.date === DEMO_DATE && eventSpan(event, zone).last === row.date && Date.parse(event.end) <= Date.parse(DEMO_NOW)) return []
    return [{row, event}]
  }).sort((a,b) => Number(b.row.status === 'pending') - Number(a.row.status === 'pending') || a.row.date.localeCompare(b.row.date) || a.event.start.localeCompare(b.event.start))
}

// Keep the service calendar useful even when a busy Saturday has many activities.
// Prefer one public worship event per day, then personal commitments. The full
// schedule remains chronological. Do not infer a service from a recurrence rule.
export function weekendEvents(upcoming: ChmsRow[], zone: string, days: string[], commitments: ChmsRow[]) {
  const all = upcoming.filter(event => event.visibility === 'public' && event.status === 'published' &&
    days.includes(eventSpan(event,zone).first)).sort((a,b) => Date.parse(a.start)-Date.parse(b.start))
  const highlights = new Set<ChmsRow>()
  const include = (event?:ChmsRow) => { if (event && highlights.size < 4) highlights.add(event) }
  for (const day of days) include(all.find(event => event.type === 'liturgical' && eventSpan(event,zone).first === day))
  for (const row of commitments) include(all.find(event => event.id === row.eventId && eventSpan(event,zone).first === row.date))
  for (const day of days) {
    if (![...highlights].some(event => day === eventSpan(event,zone).first)) include(all.find(event => eventSpan(event,zone).first === day))
  }
  for (const event of all) include(event)
  return { all, featured:all.filter(event => highlights.has(event)) }
}

export type Booking = 'confirmed' | 'waitlisted' | 'review' | 'mixed'
export function bookingState(parties:ChmsRow[]):Booking | undefined {
  if (parties.some(row => row.requiresParticipantReview && ['confirmed','checked_in','waitlisted'].includes(row.status))) return 'review'
  const confirmed = parties.some(row => ['confirmed','checked_in'].includes(row.status))
  const waiting = parties.some(row => row.status === 'waitlisted')
  if (confirmed) return waiting ? 'mixed' : 'confirmed'
  if (waiting) return 'waitlisted'
}

// A household can have several bookings for one event. Count seats, not
// bookings, and keep names and any unresolved party details off the card.
export function familyBookingLabel(parties:ChmsRow[]) {
  switch (bookingState(parties)) {
    case 'review': return 'Ask the office to review your booking'
    case 'confirmed': return 'Family registration confirmed'
    case 'waitlisted': return 'On the waitlist'
    case 'mixed': {
      const seats = (...statuses:string[]) => parties.reduce((total,row) => total + (statuses.includes(row.status)
        ? row.count ?? row.participantIds?.length ?? row.personIds?.length ?? 1 : 0), 0)
      return seats('confirmed','checked_in') + ' confirmed · ' + seats('waitlisted') + ' waitlisted'
    }
    default: return ''
  }
}
