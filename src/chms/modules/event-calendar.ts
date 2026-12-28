import type { ChmsRow } from '../core'
import { DEMO_NOW } from '../core'
import { assertBusinessDate, dateInTimeZone, mondayWeek, monthBounds } from '../../domain/dates'

export type CalendarView = 'day' | 'week' | 'month' | 'all'

export function shiftDay(day: string, days: number): string {
  assertBusinessDate(day)
  return new Date(Date.parse(day + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10)
}

export function shiftMonth(day: string, months: number): string {
  assertBusinessDate(day)
  const first = new Date(day.slice(0, 7) + '-01T00:00:00Z')
  first.setUTCMonth(first.getUTCMonth() + months)
  const month = first.toISOString().slice(0, 7)
  const last = monthBounds(month).end
  return month + day.slice(7) > last ? last : month + day.slice(7)
}

export function calendarRange(day: string, view: CalendarView) {
  assertBusinessDate(day)
  if (view === 'all') return null
  if (view === 'month') return monthBounds(day.slice(0, 7))
  return view === 'week' ? mondayWeek(day) : { start: day, end: day }
}

export function dayText(day: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(new Date(day + 'T00:00:00Z'))
}

export function eventSpan(event: ChmsRow, timezone: string) {
  // Midnight is the first instant of the next day. A booking ending there occupies only the previous day.
  return {
    first: dateInTimeZone(event.start, timezone),
    last: dateInTimeZone(new Date(Date.parse(event.end) - 1).toISOString(), timezone),
  }
}

export function clockText(instant: string, timezone: string) {
  return new Intl.DateTimeFormat('en-US', { timeZone: timezone, timeStyle: 'short' }).format(new Date(instant))
}

export function parishInput(instant: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(instant))
  const part = (name: string) => parts.find(p => p.type === name)!.value
  return `${part('year').padStart(4, '0')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`
}

/** Convert a wall time at the parish, independently of the staff member's computer timezone. */
export function parishInstant(value: string, timeZone: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new Error('Choose a date and time.')
  assertBusinessDate(value.slice(0, 10))
  const wall = Date.parse(value + ':00Z')
  // Probe both sides of a potential clock change. Validate each candidate by round trip.
  const offsets = new Set([-86400000, 0, 86400000].map(delta => {
    const sample = wall + delta
    return Date.parse(parishInput(new Date(sample).toISOString(), timeZone) + ':00Z') - sample
  }))
  const matches = [...offsets].map(offset => new Date(wall - offset).toISOString()).filter(instant => parishInput(instant, timeZone) === value)
  if (matches.length !== 1) throw new Error(`That time ${matches.length ? 'occurs twice' : 'does not exist'} in ${timeZone} during the clock change. Choose a different time.`)
  return matches[0]
}

export function checkInOpen(event: ChmsRow, now = DEMO_NOW) {
  const current = Date.parse(now)
  return event.status === 'published' && current >= Date.parse(event.start) - 7200000 && current <= Date.parse(event.end) + 86400000
}

export function matchesSearch(search: string, fields: string[]) {
  if (!search.trim()) return true
  const fold = (input: string) => input.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
  const haystack = fold(fields.join(' '))
  return fold(search).split(/\s+/).every(word => haystack.includes(word))
}

export function reservedResources(reservations: ChmsRow[], start: string, end: string) {
  const occupied = reservations.filter(r => r.status === 'active' && Date.parse(r.start) < Date.parse(end) && Date.parse(start) < Date.parse(r.end))
  return { facilities: new Set(occupied.map(r => r.facilityId).filter(Boolean)), equipment: new Set(occupied.map(r => r.assetId).filter(Boolean)) }
}
