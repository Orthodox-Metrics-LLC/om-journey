import { requestId, useChms, type ChmsApi } from '../api'
import { go } from '../ui'
import type { CalendarFilters } from '../modules/EventCalendar'
import './calendar-switch.css'

type Personal = {query:string; mine:boolean}
type Views = {plans?:Personal; parish?:CalendarFilters}
type Trip = Views & {token:string; time:number}
const trips = new WeakMap<ChmsApi['refresh'], Trip>()

// The two searches have different meanings. Keep them apart and out of
// browser storage. A new sign-in, direct link or reload starts fresh.
export function previousViews(refresh:ChmsApi['refresh']) {
  const trip = trips.get(refresh)
  if (trip && typeof history !== 'undefined' && trip.token === history.state?.calendarTrip &&
    Date.now()-trip.time < 30 * 60_000) return trip
}

export default function CalendarSwitch(view:{plans:Personal} | {parish:CalendarFilters}) {
  const {refresh} = useChms()
  const personal = 'plans' in view
  const href = personal ? '/events' : '/my-parish/events'
  const change = (event:React.MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    event.preventDefault()
    const previous = previousViews(refresh)
    const token = previous?.token ?? requestId()
    const mark = () => history.replaceState({...history.state,calendarTrip:token},'')
    go(href,() => {
      trips.set(refresh,{...previous,...view,token,time:Date.now()})
      mark()
      return true
    })
    if (location.pathname === href) mark()
  }
  return <nav className="member-calendar-switch" aria-label="Event calendars">
    {personal ? <span aria-current="page">My plans</span> : <a href={href} onClick={change}>My plans</a>}
    {personal ? <a href={href} onClick={change}>Parish calendar</a> : <span aria-current="page">Parish calendar</span>}
  </nav>
}
