import { dateInTimeZone } from '../../domain/dates'
import { can, type ChmsContext, type ChmsState } from '../core'
import { comingSunday, isOffice } from '../home/day'
import { clockText, dayText, shiftDay } from '../modules/event-calendar'

export type Listing = { id: string; day: string; time: string; title: string }
export type WeekCopy = { welcome: string; notice: string }

export function canPrepareWeek(context: ChmsContext) {
  return isOffice(context) && can(context, 'communications.manage')
}

export function issueSunday(value?: string) {
  const first = comingSunday()
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < first || value > shiftDay(first, 364)) return first
  const day = new Date(value + 'T12:00:00Z')
  return day.getUTCDay() === 0 && day.toISOString().slice(0, 10) === value ? value : first
}

export const weekPath = (day = comingSunday()) => '/communications/bulletin/' + day

// The handout never accepts service requests, attendance, descriptions, event
// resources, staff assignments or a pre-filled letter. Its inputs are public
// calendar titles, start times in the parish zone and the editor's own copy.
export function weekListings(state: ChmsState, context: ChmsContext, sunday: string): Listing[] {
  if (!canPrepareWeek(context) || state.tenantId !== context.tenantId || sunday !== issueSunday(sunday)) return []
  const zone = state.settings.timezone
  const last = shiftDay(sunday, 6)
  return state.collections.events.filter(event => event.tenantId === context.tenantId &&
    event.visibility === 'public' && event.status === 'published' && Number.isFinite(Date.parse(event.start)))
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.id.localeCompare(b.id))
    .flatMap(event => {
      const day = dateInTimeZone(event.start, zone)
      if (day < sunday || day > last) return []
      return [{ id: event.id, day, title: String(event.title).trim(), time: clockText(event.start, zone) }]
    })
}

export function issueContent(sunday: string, selected: Listing[], copy: WeekCopy) {
  const date = dayText(sunday, { month: 'long', day: 'numeric', year: 'numeric' })
  const title = 'Parish bulletin · ' + date
  const days = Array.from(new Set(selected.map(item => item.day)), day => ({
    day, label: dayText(day, { weekday: 'long', month: 'long', day: 'numeric' }),
    items: selected.filter(item => item.day === day),
  }))
  const welcome = copy.welcome.trim()
  const notice = copy.notice.trim()
  const body = [
    welcome, ...days.map(({ label, items }) => [label, ...items.map(i => i.time + '  ·  ' + i.title)].join('\n')),
    notice && 'Parish news\n' + notice,
  ].filter(Boolean).join('\n\n')
  return { title, body, days, date, welcome, notice }
}
