import { useEffect, useLayoutEffect, useState } from 'react'
import { useChms } from '../api'
import { ChmsIcon } from '../ChmsApp'
import { comingSunday, human } from '../home/day'
import { clockText, dayText } from '../modules/event-calendar'
import { portalSummary } from '../modules/portal'
import { watchAccess } from '../useAccessRefresh'
import { Button, Link, Notice } from '../ui'
import { MemberEventLink, MemberNavigationLink, useEventReturn } from './EventBreadcrumb'
import { between, sundayItinerary } from './sunday'
import './sunday.css'

type Place = { link?:string; height:number }

// Keep household names off the landing page. A return to this tab verifies
// the current family before showing the plan again.
export default function MemberSunday() {
  const {checkWork} = useChms()
  const [place,remember] = useState<Place>()
  const [retry,attempt] = useState(0)
  const [status,update] = useState<'waiting'|'unavailable'|'ready'>('waiting')
  useEffect(() => {
    let active:AbortController | undefined
    let timer:number
    const hide = () => {
      window.clearTimeout(timer)
      active?.abort()
      active = undefined
      const plan = document.querySelector<HTMLElement>('.sunday-schedule')
      if (plan) remember({link:plan.querySelector<HTMLAnchorElement>('a:focus')?.href, height:plan.offsetHeight})
      update('waiting')
    }
    const load = () => {
      hide()
      if (document.hidden) return
      const reader = active = new AbortController()
      timer = window.setTimeout(() => { reader.abort(); update('unavailable') },15000)
      void checkWork(reader.signal).then(result => {
        if (!reader.signal.aborted && !document.hidden) update(result === 'superseded' ? 'unavailable' : 'ready')
      }).catch(() => { if (!reader.signal.aborted) update('unavailable') })
        .finally(() => { if (active === reader) window.clearTimeout(timer) })
    }
    const stop = watchAccess('event',load)
    window.addEventListener('pagehide',hide)
    load()
    return () => {
      window.clearTimeout(timer)
      active?.abort()
      stop()
      window.removeEventListener('pagehide',hide)
    }
  },[checkWork,retry])
  if (status === 'waiting') return <p role="status" style={{minHeight:place?.height}}>Checking your Sunday plans…</p>
  if (status === 'unavailable') return <Notice tone="warning" title="Your plan is hidden"
    action={<Button tone="secondary" onClick={() => attempt(n => n+1)}>Try again</Button>}>
    We couldn’t verify your family’s current schedule. Reconnect and try again.
  </Notice>
  return <Itinerary place={place}/>
}

function Belfry() {
  return <svg aria-hidden="true" className="sunday-bell" viewBox="0 0 220 150" fill="none">
    <circle cx="112" cy="103" r="72" fill="#f4c776" opacity=".07"/>
    <circle cx="112" cy="103" r="57" fill="#f4c776" opacity=".10"/>
    <circle cx="112" cy="103" r="43" fill="#f8c971"/>
    <path d="M6 130q35-36 72-22t72-1 64 6v37H6z" fill="#4f7380"/>
    <path d="M12 134q30-27 74-13t72-2 62-4v35H12z" fill="#285160"/>
    <path d="M0 143q56-25 115-8t105-11v26H0z" fill="#112f47"/>
    <path d="M120 22V3m-7 7h14M58 61q6-6 11 0 1-8 8-9m84 13q4-7 8-4 1-7 7-7" stroke="#ffdb95" strokeWidth="1.6" strokeLinecap="round"/>
    <path d="M91 59c0-21 19-22 29-39 10 17 29 18 29 39z" fill="#f8cd79"/>
    <path d="M120 20q-18 24-14 39H91c0-21 19-22 29-39" fill="#c08a4f"/>
    <path d="M120 20c17 22 15 33 15 39h14c0-21-19-22-29-39" fill="#ffe5a2"/>
    <path fill="#fdf1d5" d="M94 61h52v89H94z"/>
    <path fill="#d5b18b" d="M94 62h10v88H94z"/>
    <path fill="#1a3b57" d="M106 118V89a14 14 0 0 1 28 0v29z"/>
    <path d="M120 76v9" stroke="#e9bd77" strokeWidth="2"/>
    <circle cx="120" cy="105" r="3.4" fill="#dea555"/>
    <path fill="#f0c984" d="M110 104c7-9-1-19 10-19s3 10 10 19z"/>
    <path fill="#7c4d35" d="M89 58h62v5H89zM90 119h60v5H90z"/>
    <path d="M49 150l9-55 10 55m-1 0 11-78 10 78m67 0 8-61 11 61m-2 0 10-45 9 45" fill="#0d2b3b"/>
    <path d="M33 150q47-12 82-6t99-5v11z" fill="#112f47"/>
  </svg>
}

function Itinerary({place}:{place?:Place}) {
  const {state,context} = useChms()
  const summary = portalSummary(state,context)
  const sunday = comingSunday()
  const {stops,unscheduled,services,names} = sundayItinerary(state,summary,sunday)
  const zone = state.settings.timezone
  const localTime = new Intl.DateTimeFormat('en-US',{timeZone:zone,timeZoneName:'short'})
    .formatToParts(new Date(stops[0]?.start ?? sunday+'T12:00Z')).find(part => part.type === 'timeZoneName')?.value
  const invitations = stops.flatMap(stop => stop.duties).concat(unscheduled.map(item => item.duty))
    .filter(duty => duty.status === 'pending')
  // Restore the original route on arrival only. After a refresh, keep
  // keyboard users at the link they were reading if it still exists.
  useEventReturn(!place)
  useLayoutEffect(() => {
    if (!place?.link || document.activeElement !== document.body) return
    const links = document.querySelectorAll<HTMLAnchorElement>('.sunday-schedule a')
    const target = Array.from(links).find(node => node.href === place.link)
    target?.focus({preventScroll:true})
  },[place])
  const format = (when:string,day:string) => (day === sunday ? '' : dayText(day,{weekday:'short'})+' ')+clockText(when,zone)
  const label = (status:string) => status === 'accepted' ? 'Serving' : status === 'pending' ? 'Respond' : 'Cover requested'
  return <div className="sunday-schedule">
    <div className="sunday-aside">
      <header className="sunday-dawn">
        <Belfry/>
        <div>
          <span>Sunday</span>
          <h2>{dayText(sunday,{month:'long',day:'numeric'})}</h2>
          <small>Parish time{localTime && ' · '+localTime}</small>
        </div>
      </header>
      <div className="sunday-reminders">
        {invitations.length > 0 && <p>{invitations.length === 1 ? 'One service invitation needs your reply.' :
          invitations.length + ' service invitations need your reply.'}</p>}
        <MemberNavigationLink href="/my-parish/events"><span>Bookings & calendar</span><ChmsIcon name="next"/></MemberNavigationLink>
        <Link href="/my-parish/serve"><span>My volunteer duties</span><ChmsIcon name="next"/></Link>
      </div>
    </div>
    <div className="sunday-items">
      {!!stops.length && <ol aria-label="Sunday in parish time">
        {stops.map(stop => {
          const {first,last} = stop
          return <li key={stop.id}>
            {stop.gap !== undefined && <div className="sunday-between">{between(stop.gap)}</div>}
            <div className="sunday-event">
              <MemberEventLink eventId={stop.id} className="sunday-event-head">
                <div className="sunday-time">
                  <time dateTime={stop.start}>{format(stop.start,first)}</time>
                  <span> to </span>
                  <time dateTime={stop.end}>{format(stop.end,last)}</time>
                </div>
                <div className="sunday-title">
                  <h3>{stop.title}</h3>
                  <span>{stop.location}{!stop.shared && ' · Private'}</span>
                </div>
                <ChmsIcon name="next"/>
              </MemberEventLink>
              {stop.groups.map(({status,names},i) => <p key={i} className="sunday-party" data-state={status}>
                <strong>{status === 'confirmed' ? 'Booked' : status === 'waitlisted' ? 'Waitlist' : 'Check with the office'}</strong>
                {names.length ? names.join(', ') : 'Please review the participants with the parish.'}
              </p>)}
              {stop.duties.map(duty => <MemberEventLink key={duty.id} eventId={stop.id} assignment={duty} className="sunday-duty">
                <ChmsIcon name="ministries"/><span>{duty.roleLabel}</span><b>{label(duty.status)}</b><ChmsIcon name="next"/>
              </MemberEventLink>)}
              {!!stop.conflicts.size && <p className="sunday-conflict">
                <strong>Overlapping commitments</strong> · {[...stop.conflicts].map(id => names.get(id)).join(', ')}
              </p>}
            </div>
          </li>
        })}
      </ol>}
      {!stops.length && <p className="sunday-none">No upcoming events with a time for this Sunday.</p>}
      {(!!services.length || !!unscheduled.length) && <section className="sunday-no-time">
        <h3>Time to confirm</h3>
        {services.map(service => <Link key={service.id} href={'/my-parish/requests/family/'+encodeURIComponent(service.id)}>
          <span>{human(service.type)}<small>Private family service · Date confirmed</small></span><ChmsIcon name="next"/>
        </Link>)}
        {unscheduled.map(item => <MemberEventLink key={item.duty.id} eventId={item.id} assignment={item.duty}>
          <span>{item.duty.roleLabel}<small>{item.title} · {label(item.duty.status)}</small></span><ChmsIcon name="next"/>
        </MemberEventLink>)}
      </section>}
      {stops.some(item => !item.groups.length && item.shared) &&
        <p className="sunday-note">Open an event to check availability or register your family.</p>}
    </div>
  </div>
}
