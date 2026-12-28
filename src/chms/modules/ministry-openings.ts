import { businessDate, ChmsError, DEMO_DATE, DEMO_NOW, rows, text } from '../core'
import type { ChmsContext, ChmsRow, ChmsState } from '../core'
import { eventVisible } from './events'

interface Role {
  id: string
  eventId: string
  roleLabel: string
  needed: number
  description: string
  status: 'open' | 'closed'
}
interface StoredRole extends Role {
  // Keep a rescheduled service from silently inheriting earlier offers.
  postedFor: string
  postedUntil?: string
}
export interface MinistryOpening extends Role {
  available: boolean
  remaining: number
  confirmed: number
  pending: number
  cover: number
}

function postings(group: ChmsRow): StoredRole[] {
  return Array.isArray(group.openings) ? group.openings : []
}
function roleKey(label: string) {
  return label.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase()
}
function publicText(value: unknown, role = false) {
  const label = role ? 'Service role' : 'Public description'
  if (typeof value !== 'string') throw new ChmsError(400, label + ' must be plain text.')
  if (role && /[\r\n\u2028\u2029]/u.test(value)) throw new ChmsError(400, 'Keep the service role on one line.')
  const trimmed = text(value, label, role, role ? 80 : 500)
  const plain = trimmed.normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/gu, '')
  const link = /(?:@\S|\/\/|\b(?:https?|mailto|tel|sms|ftp|file|javascript|data):|[\p{L}\p{N}-]+\.[\p{L}]{2,}(?!\p{L}))/iu
  // Accept ordinary service dates and times, including "9:30–11:00".
  const withoutDates = plain.replace(/\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4})\b/g, '')
  if (role && !plain.trim()) throw new ChmsError(400, 'Enter a service role.')
  if (link.test(plain) || /\p{Nd}(?:[\s()+./\p{Pd}]*\p{Nd}){6}/u.test(withoutDates)) {
    throw new ChmsError(400, 'Leave links, email addresses and phone numbers out of this public listing.')
  }
  return role ? trimmed.replace(/\s+/gu, ' ') : trimmed
}

export function ministryEventDate(event: ChmsRow, timezone = 'America/New_York'): string {
  if (event.date || event.startDate) return businessDate(event.date || event.startDate, 'Event date')
  const instant = event.start ?? event.startsAt
  if (!instant) return ''
  const date = new Date(instant)
  if (!Number.isFinite(date.getTime())) throw new ChmsError(400, 'The selected event has an invalid start time.')
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date)
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? ''
  return businessDate(`${part('year')}-${part('month')}-${part('day')}`, 'Event date')
}

function startOf(event: ChmsRow): string {
  return event.start ?? event.startsAt ?? event.date ?? event.startDate ?? ''
}
export function canRecruitForEvent(event: ChmsRow) {
  if (event.status !== 'published' || event.visibility !== 'public' || event.isPublic === false) return false
  const start = startOf(event)
  if (typeof start !== 'string' || !Number.isFinite(Date.parse(start))) return false
  if (/^\d{4}-\d{2}-\d{2}$/.test(start)) return start > DEMO_DATE && new Date(start).toISOString().slice(0, 10) === start
  return Date.parse(start) > Date.parse(DEMO_NOW) && (!event.end || Date.parse(event.end) > Date.parse(start))
}

// Derive counts before removing other volunteers' identities. A requested
// substitute still occupies one place. Once replaced, only the successor counts.
// Recurring duties share an event ID, so also match the exact local service day.
export function ministryOpenings(state: ChmsState, context: ChmsContext) {
  const events = new Map(rows(state, 'events', context).filter(event => eventVisible(state, context, event)).map(event => [event.id, event]))
  const counts = new Map<string, { confirmed: number; pending: number; cover: number }>()
  const key = (group: string, event: string, date: string, role: string) => JSON.stringify([group, event, date, roleKey(role)])
  for (const row of rows(state, 'assignments', context)) {
    if (!['pending', 'accepted', 'substitute_requested'].includes(row.status)) continue
    const index = key(row.ministryId, row.eventId, row.date, row.roleLabel ?? '')
    const tally = counts.get(index) ?? { confirmed: 0, pending: 0, cover: 0 }
    if (row.status === 'accepted') tally.confirmed++
    else if (row.status === 'pending') tally.pending++
    else tally.cover++
    counts.set(index, tally)
  }

  function view(group: ChmsRow, role: StoredRole, event: ChmsRow): MinistryOpening {
    const {id, eventId, roleLabel, needed, description, status} = role
    const date = canRecruitForEvent(event) ? ministryEventDate(event, state.settings.timezone) : ''
    const {confirmed, pending, cover} = counts.get(key(group.id, eventId, date, roleLabel)) ?? {confirmed: 0, pending: 0, cover: 0}
    const available = group.status === 'active' && status === 'open' && !!date && role.postedFor === startOf(event) && role.postedUntil === event.end
    return {id, eventId, roleLabel, needed, description, status, available, confirmed, pending, cover,
      remaining: Math.max(0, needed - confirmed - pending - cover)}
  }
  function find(group: ChmsRow, id: unknown) {
    const role = postings(group).find(item => item.id === id)
    if (!role) throw new ChmsError(404, 'This opening is no longer available.')
    const event = events.get(role.eventId)
    if (!event) throw new ChmsError(403, 'This service is outside your permitted event scope.')
    return {role, event}
  }
  function requireRoom(group: ChmsRow, role: StoredRole, event: ChmsRow) {
    const opening = view(group, role, event)
    if (!opening.available) throw new ChmsError(409, 'This opening is closed or the service has changed. Check the schedule.')
    if (!opening.remaining) throw new ChmsError(409, 'This role is already covered. Check the current schedule.')
  }
  return {
    events,
    post(group: ChmsRow, payload: Record<string, unknown>) {
      const event = events.get(text(payload.eventId, 'Service', true, 100))
      if (!event) throw new ChmsError(403, 'This service is outside your permitted event scope.')
      if (!canRecruitForEvent(event)) throw new ChmsError(409, 'Choose a future published public event.')
      if ('expectedStart' in payload && payload.expectedStart !== startOf(event) ||
          'expectedEnd' in payload && payload.expectedEnd !== event.end) {
        throw new ChmsError(409, 'The service time changed. Refresh the calendar before posting this role.')
      }
      const roleLabel = publicText(payload.roleLabel, true)
      const description = publicText(payload.description ?? '')
      const needed = payload.needed
      if (typeof needed !== 'number' || !Number.isInteger(needed) || needed < 1 || needed > 24) {
        throw new ChmsError(400, 'Enter a total of 1 to 24 volunteers.')
      }
      const current = postings(group)
      if (current.some(row => row.status === 'open' && row.eventId === event.id && roleKey(row.roleLabel) === roleKey(roleLabel))) {
        throw new ChmsError(409, 'This role is already open for this service.')
      }
      const ids = new Set(rows(state, 'ministries', context).flatMap(group => postings(group).map(item => item.id)))
      let index = ids.size + 1
      while (ids.has('mop' + index)) index++
      const role: StoredRole = {id:'mop' + index, eventId:event.id, roleLabel, needed, description, status:'open', postedFor:startOf(event), postedUntil:event.end}
      requireRoom(group, role, event)
      group.openings = [...current, role]
      return role.id
    },
    close(group: ChmsRow, id: unknown) {
      const {role} = find(group, id)
      if (role.status !== 'open') throw new ChmsError(409, 'This opening has already been closed.')
      role.status = 'closed'
      return role.id
    },
    offer(group: ChmsRow, id: unknown) {
      const {role, event} = find(group, id)
      requireRoom(group, role, event)
      return { openingId:role.id, eventId:event.id, roleLabel:role.roleLabel, date:ministryEventDate(event, state.settings.timezone) }
    },
    project(group: ChmsRow, manager: boolean, own: Set<string>): MinistryOpening[] {
      return postings(group).flatMap(role => {
        const event = events.get(role.eventId)
        if (!event || !manager && !canRecruitForEvent(event)) return []
        const opening = view(group, role, event)
        return manager || (opening.available && opening.remaining > 0) || own.has(role.id) ? [opening] : []
      })
    },
  }
}
