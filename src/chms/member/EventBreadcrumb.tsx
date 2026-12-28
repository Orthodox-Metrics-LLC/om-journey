import { useEffect, useState, type AnchorHTMLAttributes, type ReactNode } from 'react'
import { requestId, useChms, type ChmsApi } from '../api'
import { go, Link } from '../ui'
import type { ChmsRow } from '../core'
import { assignmentPath } from '../home/day'

interface CalendarPosition {
  query?: string
  mine?: boolean
  expanded?: boolean
  planned?: boolean
  agenda?: 'title' | 'open'
  churchDate?: string
  convention?: 'old' | 'new'
}
interface Selection extends CalendarPosition {
  eventId?: string
  assignmentId?: string
  serviceId?: string
}
interface ReturnPoint extends Selection {
  token: string
  parentToken?: string
  path: string
  index: number
  scroll: number
  at: number
}

const sunday = '/my-parish/events/sunday'
const church = (path:string) => path === '/orthodox/calendar' || path === '/orthodox/settings'
// The provider has one stable refresh function per sign-in and role lifetime.
// A trip to an event inside Sunday plan must not erase the link back to the
// family's filters. Only opaque tokens go into history, never those selections.
const origins = new WeakMap<ChmsApi['refresh'],ReturnPoint>()
const plans = new WeakMap<ChmsApi['refresh'],ReturnPoint>()
const marker = (token:string, parentToken?:string) =>
  history.replaceState({...history.state, memberEventOrigin:token, memberSundayOrigin:parentToken},'')
const valid = (point:ReturnPoint | undefined, token = history.state?.memberEventOrigin) =>
  point && point.token === token && Date.now() - point.at < 30 * 60_000 ? point : undefined
const familyService = (id:string) => '/my-parish/requests/family/'+encodeURIComponent(id)
function target({eventId,assignmentId,planned,agenda,churchDate,serviceId}:Selection) {
  if (serviceId) return 'service:' + serviceId
  if (assignmentId) return 'duty:' + assignmentId
  if (agenda) return agenda + ':' + eventId
  if (churchDate) return 'church:' + churchDate + ':' + eventId
  return (planned ? 'plan:' : 'event:') + eventId
}
const plainClick = (event:React.MouseEvent) => !event.defaultPrevented && event.button === 0 &&
  !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey

function visit(refresh:ChmsApi['refresh'], href:string, selection:Selection) {
  const token = requestId()
  go(href, () => {
    const parentToken = location.pathname === sunday ? history.state?.memberSundayOrigin : undefined
    const map = href === sunday ? plans : origins
    map.set(refresh,{...selection,token,parentToken,path:location.pathname,index:history.state?.omjRouteIndex ?? 0,
      scroll:window.scrollY,at:Date.now()})
    marker(token,parentToken)
    return true
  })
  if (location.pathname === href) marker(token,href === sunday ? token : undefined)
}

function returnTo(origin:ReturnPoint) {
  if (history.state?.omjRouteIndex === origin.index + 1 && valid(origin)) history.back()
  else {
    go(origin.path)
    if (location.pathname === origin.path) marker(origin.token,origin.parentToken)
  }
}

export function MemberEventLink({eventId,assignment,children,className,...position}:CalendarPosition & {
  eventId:string; assignment?:ChmsRow; children:ReactNode; className?:string
}) {
  const {refresh} = useChms()
  const href = assignment ? assignmentPath(assignment) : '/events/' + encodeURIComponent(eventId) + (position.agenda ? '' : '/overview')
  return <a className={className} href={href} data-member-event={target({...position,eventId,assignmentId:assignment?.id})}
    onClick={event => {
      if (!plainClick(event)) return
      event.preventDefault()
      visit(refresh,href,{...position,eventId,assignmentId:assignment?.id})
    }}>{children}</a>
}

export function FamilyServiceLink({serviceId,children,...filters}:CalendarPosition & { serviceId:string; children:ReactNode }) {
  const {refresh} = useChms()
  const href = familyService(serviceId)
  return <a className="member-duty-link" href={href} data-member-event={target({serviceId})}
    onClick={event => {
      if (!plainClick(event)) return
      event.preventDefault()
      visit(refresh,href,{...filters,serviceId})
    }}>{children}</a>
}

// Both the plan's own links and the shared member navigation can retrace
// the trip. A direct visit or a different destination remains a normal link.
export function MemberNavigationLink({href,position,...props}:AnchorHTMLAttributes<HTMLAnchorElement> & {
  href:string; position?:CalendarPosition
}) {
  const {refresh} = useChms()
  return <a {...props} href={href} onClick={event => {
    if (!plainClick(event)) return
    event.preventDefault()
    if (href === sunday) return visit(refresh,href,position ?? {})
    const service = href === '/my-parish/events' && valid(origins.get(refresh))
    if (service && service.serviceId && service.path === href && location.pathname === familyService(service.serviceId)) {
      return returnTo(service)
    }
    const origin = location.pathname === sunday && valid(plans.get(refresh),history.state?.memberSundayOrigin)
    if (origin && (origin.path === href || origin.path === '/parish' && href === '/my-parish')) returnTo(origin)
    else go(href)
  }}/>
}

function backLabel(path:string) {
  if (church(path)) return 'Church dates'
  if (path === '/events') return 'Parish calendar'
  if (path === sunday) return 'Sunday plan'
  if (path === '/my-parish/events') return 'My parish events'
  if (path === '/my-parish/serve') return 'My assignments'
  return 'My parish'
}

// Event details are shared by staff, the parish calendar and My Parish.
export function EventBreadcrumb({eventId,assignmentId}:{eventId:string;assignmentId?:string}) {
  const {refresh} = useChms()
  const [origin] = useState(() => valid(origins.get(refresh)))
  if (!origin || origin.eventId !== eventId || origin.assignmentId !== assignmentId || origin !== origins.get(refresh)) {
    return assignmentId ? <Link href="/my-parish/serve">My assignments</Link> : <Link href="/events">← Parish calendar</Link>
  }
  return <a href={origin.path} onClick={event => {
    if (!plainClick(event)) return
    event.preventDefault()
    returnTo(origin)
  }}>← {backLabel(origin.path)}</a>
}

export function useEventReturn(restore = true) {
  const {refresh} = useChms()
  const [position] = useState(() => {
    const point = valid(origins.get(refresh)) ?? valid(plans.get(refresh))
    return point?.path === location.pathname ? point : undefined
  })
  useEffect(() => {
    if (!position || !restore) return
    // Let the shell finish restoring scroll first, including a lazy return.
    const frame = requestAnimationFrame(() => {
      const scope = position.agenda ? '.ev-calendar' : church(position.path) ? '.church-dates' : '.member-area'
      const anchors = document.querySelectorAll<HTMLAnchorElement>(scope+' [data-member-event]')
      let anchor = position.eventId || position.serviceId ? Array.from(anchors).find(node => node.dataset.memberEvent === target(position))
        : document.querySelector<HTMLAnchorElement>('.member-plan-sunday')
      // A phone layout can hide the chevron used in landscape. Its event
      // title remains the closest equivalent when the screen rotates.
      if (position.agenda === 'open' && anchor && !anchor.getClientRects().length) {
        anchor = anchor.closest('.ev-row')?.querySelector<HTMLAnchorElement>('a.ev-title')
      }
      for (let group = anchor?.closest('details'); group; group = group.parentElement?.closest('details')) group.open = true
      const fallback = position.agenda ? '.ev-calendar input[type="search"]' : church(position.path) ? '.church-dates h2, .church-dates h1' :
        '.member-event-search input, .member-ministry-search input, .member-hero h1, .sunday-schedule h2'
      const destination = anchor || document.querySelector<HTMLElement>(fallback)
      if (destination) {
        if (destination.tagName === 'H1' || destination.tagName === 'H2') destination.tabIndex = -1
        window.scrollTo(0,position.scroll)
        destination.focus({preventScroll:true})
        const bounds = destination.getBoundingClientRect()
        if (!anchor || bounds.top < 64 || bounds.bottom > window.innerHeight - 12) destination.scrollIntoView({block:'center'})
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [position,restore])
  return position
}
