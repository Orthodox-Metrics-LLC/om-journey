import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { assertUtcTimestamp, dateInTimeZone } from '../../domain/dates'
import { can, ChmsError, DEMO_NOW, rows, type ChmsContext, type ChmsRow, type ChmsState } from '../core'
import { currentOperationsCatalog, eventVisible } from '../modules/events'
import { currentPerson } from '../modules/member-scope'
import { portalIdentity, portalSummary } from '../modules/portal'

export interface CalendarFile { filename: string; content: string; count: number; privateCount: number }
interface Occurrence { uid: string; title: string; location: string; start: string; end: string; day: string; private: boolean }

const encoder = new TextEncoder()
const stamp = (utc: string) => utc.slice(0, 19).replace(/[-:]/g, '') + 'Z'

// RFC 5545 folds at 75 octets, including the continuation space. Iterating by
// code point keeps accented text, Greek and supplementary characters intact.
function fold(line: string) {
  let result = '', width = 0
  for (const character of line) {
    const size = encoder.encode(character).length
    if (width + size > 75) {
      result += '\r\n '
      width = 1
    }
    result += character
    width += size
  }
  return result
}

function escapeText(value: string) {
  return value.replaceAll('\\', '\\\\').replace(/\r\n?|\n/g, '\\n').replace(/[,;]/g, '\\$&')
}

// Only the published display title and the parish's venue name are candidates
// for export. Drop a label altogether if someone pasted a link or contact into it.
function displayLabel(value: unknown): string {
  if (typeof value !== 'string') return ''
  const label = value.replace(/[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ').trim()
  if (/@|:\/\/|(?:mailto|tel|sms|webcal|data):|\bwww\.|(?:^|\s)\/\S|\b[\w-]+\.[a-z]{2,}\b/i.test(label) ||
    /(?:\d[\s().+-]*){7}/.test(label) ||
    /\b(?:demo-chms:|(?:p|h|e|m|reg|as|vol)\d{3,}\b)/i.test(label)) return ''
  return label
}

function occurrence(state: ChmsState, context: ChmsContext, event: ChmsRow, locations: Map<string, string>): Occurrence | null {
  if (event.status !== 'published' || !event.id || !['public', 'private'].includes(event.visibility)) return null
  // A member projection omits invitation lists. Occupancy is not evidence
  // of an invitation. Raw events must pass the event service's scope check.
  if (event.visibility === 'private' && !can(context,'events.manage')) {
    const rules = ['invitedPersonIds','invitedHouseholdIds','allowedRoles','ministryIds'].some(key => key in event)
    if (event.personallyInvited === false || (rules ? !eventVisible(state,context,event) : event.personallyInvited !== true)) return null
  }
  let day: string
  try {
    // Events are normalized to UTC by the events service. Never interpret an
    // unzoned or invalid timestamp in the computer's local timezone.
    assertUtcTimestamp(event.start)
    assertUtcTimestamp(event.end)
    day = dateInTimeZone(event.start, state.settings.timezone)
  } catch (error) {
    if (error instanceof RangeError) return null
    throw error
  }
  const start = stamp(event.start), end = stamp(event.end)
  if (start >= end) return null
  // A repeated download uses the same opaque UID across all actions. Neither
  // the tenant/event identifiers nor the actor are serialized into the file.
  const key = JSON.stringify(['om-calendar-v1', state.tenantId, event.id])
  return {
    uid: bytesToHex(sha256(encoder.encode(key))), start, end, day,
    title: displayLabel(event.title) || 'Parish event', location: displayLabel(locations.get(event.facilityId)),
    private: event.visibility === 'private',
  }
}

function selectEvents(state: ChmsState, context: ChmsContext, ids?: Set<string>,
  include?: (row: ChmsRow, event: Occurrence) => boolean): Occurrence[] {
  if (state.tenantId !== context.tenantId || !can(context, 'events.read')) return []
  // An office calendar manager may prepare an event without belonging to
  // the guest list. Other roles need their current member identity.
  if (!can(context,'events.manage')) {
    try { portalIdentity(state,context) }
    catch (error) {
      if (error instanceof ChmsError) return []
      throw error
    }
  }
  const locations = new Map(currentOperationsCatalog(state).facilities
    .filter(venue => venue.tenantId === context.tenantId).map(venue => [venue.id, venue.name]))
  const selected = new Map<string, Occurrence>()
  for (const row of rows(state, 'events', context)) {
    if (ids && !ids.has(row.id)) continue
    const event = occurrence(state, context, row, locations)
    if (event && (!include || include(row, event))) selected.set(row.id, event)
  }
  return [...selected.values()].sort((a, b) => a.start.localeCompare(b.start) || a.uid.localeCompare(b.uid))
}

function file(events: Occurrence[], zone: string, filename: string, invitations?: Set<string>): CalendarFile {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Orthodox Metrics//Parish Calendar//EN',
    'CALSCALE:GREGORIAN', 'X-WR-TIMEZONE:' + zone,
  ]
  // UTC instants preserve local times on either side of daylight-saving changes.
  // A registration applies to just the reviewed date, never the whole series.
  for (const event of events) {
    lines.push(
      'BEGIN:VEVENT', 'UID:' + event.uid, 'DTSTAMP:' + stamp(DEMO_NOW),
      'DTSTART:' + event.start, 'DTEND:' + event.end,
      // Optional invitations are reminders, not bookings or blocked time.
      ...(invitations?.has(event.uid) ? ['STATUS:TENTATIVE', 'TRANSP:TRANSPARENT'] : ['STATUS:CONFIRMED']),
      event.private ? 'CLASS:PRIVATE' : 'CLASS:PUBLIC', 'SUMMARY:' + escapeText(event.title),
    )
    if (event.location) lines.push('LOCATION:' + escapeText(event.location))
    lines.push('END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return { filename, content: lines.map(fold).join('\r\n') + '\r\n', count: events.length, privateCount: events.filter(event => event.private).length }
}

export function calendarEventFile(state: ChmsState, context: ChmsContext, eventId: string): CalendarFile | null {
  const [event] = selectEvents(state, context, new Set([eventId]))
  if (!event) return null
  // Keep private titles out of download histories. Limit public slugs to a
  // single portable path segment, with a date prefix for non-Latin titles.
  const slug = event.private ? '' : event.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 56).replace(/^-+|-+$/g, '')
  return file([event], state.settings.timezone, `${event.day}-${slug || 'parish-event'}.ics`)
}

/** Omitting IDs explicitly means all visible dates. An empty view stays empty. */
export function visibleCalendarFile(state: ChmsState, context: ChmsContext, eventIds?: string[]): CalendarFile | null {
  const events = selectEvents(state, context, eventIds && new Set(eventIds))
  return events.length ? file(events, state.settings.timezone, eventIds ? 'parish-events-view.ics' : 'parish-events.ics') : null
}

type CalendarScope = 'personal' | 'parish' | 'withInvitations'

export function memberCalendar(state: ChmsState, context: ChmsContext, scope: CalendarScope) {
  const empty = { file:null, invitations:0 }
  if (state.tenantId !== context.tenantId || !can(context,'events.read')) return empty
  let summary: ReturnType<typeof portalSummary>
  try { summary = portalSummary(state, context) }
  catch (error) {
    if (error instanceof ChmsError) return empty
    throw error
  }
  const registered = new Set<string>(), shifts = new Map<string, Set<string>>()
  const family = new Set(summary.family.filter(currentPerson).map(person => person.id))
  for (const row of summary.registrations) {
    if (row.status !== 'confirmed' || row.requiresParticipantReview) continue
    const participants = row.participantIds ?? row.personIds ?? [row.personId]
    if (participants.includes(context.personId) && participants.every((id: string) => family.has(id))) registered.add(row.eventId)
  }
  for (const row of summary.assignments) {
    if (row.status !== 'accepted' || row.personId !== context.personId) continue
    const days = shifts.get(row.eventId) ?? new Set<string>()
    shifts.set(row.eventId, days.add(row.date))
  }
  // Use the same definition of a confirmed date for both downloads. A later
  // shift in a recurring series cannot borrow the first occurrence's time.
  const invitations = new Set<string>()
  const upcoming = new Set(summary.upcoming.filter(row => scope !== 'personal' || registered.has(row.id) || shifts.has(row.id))
    .map(row => row.id))
  const events = selectEvents(state, context, upcoming, (row, event) => {
    if (registered.has(row.id) || shifts.get(row.id)?.has(event.day)) return true
    if (scope === 'personal') return false
    if (row.visibility === 'public') return true
    invitations.add(event.uid)
    return scope === 'withInvitations'
  })
  const filename = scope === 'personal' ? 'my-parish-schedule.ics' : 'parish-calendar.ics'
  return { file:events.length ? file(events,state.settings.timezone,filename,invitations) : null, invitations:invitations.size }
}

export function personalScheduleFile(state: ChmsState, context: ChmsContext): CalendarFile | null {
  return memberCalendar(state, context, 'personal').file
}

export function upcomingCalendarFile(state: ChmsState, context: ChmsContext, includeInvitations = false): CalendarFile | null {
  return memberCalendar(state, context, includeInvitations ? 'withInvitations' : 'parish').file
}
