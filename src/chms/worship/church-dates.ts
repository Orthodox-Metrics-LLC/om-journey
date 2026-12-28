import { can, type ChmsContext, type ChmsState } from '../core'
import { clockText, eventSpan } from '../modules/event-calendar'
import { calendarRows } from '../modules/orthodox'

export type Convention = ChmsState['settings']['calendar']
export type ChurchDate = {
  id:string; title:string; start:string; end:string; names:string
  kind:'feast'|'fast'|'name_day'
  events: {id:string; title:string; first:string; last:string; time:string}[]
}

// Match only by civil date in parish time. The five examples belong to
// Journey. A same-day event doesn't verify a feast, name day or fast.
export function churchDates(state:ChmsState, context:ChmsContext, calendar:Convention): ChurchDate[] {
  if (context.tenantId !== state.tenantId || !can(context,'worship.read')) return []
  const zone = state.settings.timezone
  const publicEvents = can(context,'events.read') ? state.collections.events.filter(event =>
    event.tenantId === context.tenantId && event.status === 'published' &&
    event.visibility === 'public' && Date.parse(event.start) < Date.parse(event.end)
  ).sort((a,b) => Date.parse(a.start) - Date.parse(b.start) || a.id.localeCompare(b.id))
    .map(event => ({
      id:event.id, title:event.title, ...eventSpan(event,zone), time:clockText(event.start,zone),
    })) : []
  return calendarRows(calendar).map(row => ({
    id:row.id, title:row.title.replace(/^Sample: /,''), kind:row.kind,
    start:row.start, end:row.end, names:row.names,
    events:publicEvents.filter(event => event.first <= (row.end || row.start) && event.last >= row.start),
  })).sort((a,b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id))
}
