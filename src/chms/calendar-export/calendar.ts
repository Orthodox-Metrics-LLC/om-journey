import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { assertUtcTimestamp, dateInTimeZone } from '../../domain/dates'
import { can, ChmsError, DEMO_NOW, rows, type ChmsContext, type ChmsRow, type ChmsState } from '../core'
import { currentOperationsCatalog, eventVisible } from '../modules/events'
import { currentPerson } from '../modules/member-scope'
import { portalSummary } from '../modules/portal'

export interface CalendarFile { filename: string; content: string; count: number }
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
  // useChms already receives an invitation-filtered projection. Members have the
  // public occupancy figures but no invitation lists. Recheck unprojected records.
  const projected = typeof event.occupied === 'number' &&
    !['invitedPersonIds', 'invitedHouseholdIds', 'allowedRoles', 'ministryIds'].some(key => key in event)
  if (!projected && !eventVisible(state, context, event)) return null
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
  include?: (id: string, day: string) => boolean): Occurrence[] {
  if (state.tenantId !== context.tenantId || !can(context, 'events.read')) return []
  const locations = new Map(currentOperationsCatalog(state).facilities
    .filter(venue => venue.tenantId === context.tenantId).map(venue => [venue.id, venue.name]))
  const selected = new Map<string, Occurrence>()
  for (const row of rows(state, 'events', context)) {
    if (ids && !ids.has(row.id)) continue
    const event = occurrence(state, context, row, locations)
    if (event && (!include || include(row.id, event.day))) selected.set(row.id, event)
  }
  return [...selected.values()].sort((a, b) => a.start.localeCompare(b.start) || a.uid.localeCompare(b.uid))
}

function file(events: Occurrence[], zone: string, filename: string): CalendarFile {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Orthodox Metrics//Parish Calendar//EN',
    'CALSCALE:GREGORIAN', 'X-WR-TIMEZONE:' + zone,
  ]
  // UTC instants preserve local times on either side of daylight-saving changes.
  // A registration applies to just the reviewed date, never the whole series.
  for (const event of events) {
    lines.push(
      'BEGIN:VEVENT', 'UID:' + event.uid, 'DTSTAMP:' + stamp(DEMO_NOW),
      'DTSTART:' + event.start, 'DTEND:' + event.end, 'STATUS:CONFIRMED',
      event.private ? 'CLASS:PRIVATE' : 'CLASS:PUBLIC', 'SUMMARY:' + escapeText(event.title),
    )
    if (event.location) lines.push('LOCATION:' + escapeText(event.location))
    lines.push('END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return { filename, content: lines.map(fold).join('\r\n') + '\r\n', count: events.length }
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

function schedule(state: ChmsState, context: ChmsContext, personal: boolean): CalendarFile | null {
  if (state.tenantId !== context.tenantId || !can(context, 'events.read')) return null
  let summary: ReturnType<typeof portalSummary>
  try { summary = portalSummary(state, context) }
  catch (error) {
    if (error instanceof ChmsError) return null
    throw error
  }

  const registered = new Set<string>(), shifts = new Map<string, Set<string>>()
  if (personal) {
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
  }
  const upcoming = summary.upcoming.filter(row => !personal || registered.has(row.id) || shifts.has(row.id))
  // A recurring assignment can still refer to the original event. A later
  // shift cannot borrow that occurrence's time or create a guessed recurrence.
  const events = selectEvents(state, context, new Set(upcoming.map(row => row.id)), (id, day) =>
    !personal || registered.has(id) || shifts.get(id)?.has(day) === true)
  return events.length ? file(events, state.settings.timezone, personal ? 'my-parish-schedule.ics' : 'parish-calendar.ics') : null
}

export function personalScheduleFile(state: ChmsState, context: ChmsContext): CalendarFile | null {
  return schedule(state, context, true)
}

export function upcomingCalendarFile(state: ChmsState, context: ChmsContext): CalendarFile | null {
  return schedule(state, context, false)
}
