import { useEffect, useState, type ReactNode } from 'react'
import { requestId, useChms, type ChmsApi } from '../api'
import { go, Link } from '../ui'
import type { ChmsRow } from '../core'
import { assignmentPath } from '../home/day'

interface CalendarPosition {
  query?: string
  mine?: boolean
  expanded?: boolean
  planned?: boolean
}
interface ReturnPoint extends CalendarPosition {
  token: string
  eventId: string
  assignmentId?: string
  path: string
  index: number
  at: number
}

// The provider has one stable refresh function per sign-in and role lifetime.
// History holds only a random matching token. Searches and selections never
// enter a URL or persistent store, even on a shared phone.
const origins = new WeakMap<ChmsApi['refresh'],ReturnPoint>()
const marker = (token:string) => history.replaceState({...history.state,memberEventOrigin:token},'')
const valid = (point:ReturnPoint | undefined) => point && point.token === history.state?.memberEventOrigin &&
  Date.now() - point.at < 30 * 60_000 ? point : undefined
const target = (eventId:string,planned?:boolean,assignmentId?:string) =>
  assignmentId ? 'duty:' + assignmentId : (planned ? 'plan:' : 'event:') + eventId
const plainClick = (event:React.MouseEvent) => !event.defaultPrevented && event.button === 0 &&
  !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey

export function MemberEventLink({eventId,assignment,children,className,...position}:CalendarPosition & {
  eventId:string; assignment?:ChmsRow; children:ReactNode; className?:string
}) {
  const {refresh} = useChms()
  const href = assignment ? assignmentPath(assignment) : '/events/' + encodeURIComponent(eventId) + '/overview'
  return <a className={className} href={href} data-member-event={target(eventId,position.planned,assignment?.id)}
    onClick={event => {
      if (!plainClick(event)) return
      event.preventDefault()
      const token = requestId()
      go(href, () => {
        origins.set(refresh,{...position,eventId,assignmentId:assignment?.id,token,path:location.pathname,index:history.state?.omjRouteIndex ?? 0,at:Date.now()})
        marker(token)
        return true
      })
      if (location.pathname === href) marker(token)
    }}>{children}</a>
}

// Event details are shared by staff, the public calendar and My Parish.
// Only a direct visit from this member's own view changes the breadcrumb.
export function EventBreadcrumb({eventId,assignmentId}:{eventId:string;assignmentId?:string}) {
  const {refresh} = useChms()
  const [origin] = useState(() => valid(origins.get(refresh)))
  if (!origin || origin.eventId !== eventId || origin.assignmentId !== assignmentId || origin !== origins.get(refresh)) {
    return assignmentId ? <Link href="/my-parish/serve">My assignments</Link> : <Link href="/events">← Parish calendar</Link>
  }
  return <a href={origin.path} onClick={event => {
    if (!plainClick(event)) return
    event.preventDefault()
    if (history.state?.omjRouteIndex === origin.index + 1 && valid(origin)) history.back()
    else {
      go(origin.path)
      if (location.pathname === origin.path) marker(origin.token)
    }
  }}>{origin.path === '/my-parish/events/sunday' ? '← Sunday plan' : origin.path === '/my-parish/events' ? '← My parish events' : origin.path === '/my-parish/serve' ? '← My assignments' : '← My parish'}</a>
}

export function useEventReturn() {
  const {refresh} = useChms()
  const [position] = useState(() => {
    const point = valid(origins.get(refresh))
    return point?.path === location.pathname ? point : undefined
  })
  useEffect(() => {
    if (!position) return
    // Let the shell finish restoring scroll first, including a lazy return.
    const frame = requestAnimationFrame(() => {
      const anchors = document.querySelectorAll<HTMLAnchorElement>('.member-area [data-member-event]')
      const anchor = Array.from(anchors).find(node => node.dataset.memberEvent === target(position.eventId,position.planned,position.assignmentId))
      const history = anchor?.closest('details')
      if (history) history.open = true
      const destination = anchor || document.querySelector<HTMLElement>('.member-event-search input, .member-ministry-search input, .member-hero h1, .sunday-schedule h2')
      if (destination) {
        if (destination.tagName === 'H1' || destination.tagName === 'H2') destination.tabIndex = -1
        destination.focus({preventScroll:true})
        destination.scrollIntoView({block:'center'})
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [position])
  return position
}
