import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useChms } from '../api'
import { ChmsIcon } from '../ChmsApp'
import { Button, Link, Notice, Panel, StatusBadge } from '../ui'
import { can, DEMO_DATE, type ChmsRow } from '../core'
import ParishLandscape from '../home/ParishLandscape'
import { comingSunday } from '../home/day'
import { personalCoverUpdate } from '../ministries/service'
import { useAssignmentChange } from '../ministries/AssignmentChange'
import { assignmentReview } from '../modules/ministries'
import './serving.css'
import { clockText, dayText, eventSpan, shiftDay } from '../modules/event-calendar'
import { eventInProgress, portalAssignmentPayload, portalSummary } from '../modules/portal'
import { currentDuties, dutyLine, familyBookingLabel, memberInbox, weekendEvents } from './member-week'
import { MemberEventLink, MemberNavigationLink, useEventReturn } from './EventBreadcrumb'
import { requestUpdates } from './updates'
import { welcomeHint } from './welcome-forms'
import { RequestUpdates } from './RequestUpdates'
import './member.css'
import './weekend.css'

import { memberSections } from './navigation'

export function MemberHeader({ section, title }: { section: string; title?:string }) {
  const { state, context } = useChms()
  const summary = portalSummary(state, context)
  const {person} = summary
  const updateCount = requestUpdates(state,context,summary).length + summary.requests.filter(request => request.canReply).length
  const unread = memberInbox(state, context).filter(row => !row.read).length
  const current = memberSections.find(item => item.key === section)
  return <>
    {section === 'home' ? <header className="parish-hero member-hero">
      <ParishLandscape/>
      <div className="parish-hello">
        <div className="parish-date"><ChmsIcon name="sunrise"/>{dayText(DEMO_DATE, {weekday:'long', month:'long', day:'numeric'})}</div>
        <h1>Welcome, {person.firstName || 'friend'}</h1>
        <p>{state.settings.parishName}</p>
      </div>
    </header> : <header className="member-heading">
      <h1>{title || current?.title || "My parish"}</h1>
      <MemberNavigationLink href="/my-parish"><ChmsIcon name="prev"/> My parish</MemberNavigationLink>
    </header>}
    {updateCount > 0 && <span id="member-request-count" className="omj-sr-only">{updateCount === 1 ? 'One request has an update' : updateCount + ' requests have updates'}</span>}
    <nav className="member-links" aria-label="My parish">
      {memberSections.map(item => <MemberNavigationLink key={item.key} href={item.path} aria-current={current?.key === item.key ? 'page' : undefined}
        aria-describedby={item.key === 'requests' && updateCount ? 'member-request-count' : undefined}>
        <ChmsIcon name={item.icon}/>{item.label}
        {item.key === 'requests' && updateCount > 0 && <b className="member-request-count" aria-hidden="true">{updateCount > 99 ? '99+' : updateCount}</b>}
        {item.key === 'inbox' && unread > 0 && <b aria-label={unread + ' unread'}>{unread}</b>}
      </MemberNavigationLink>)}
    </nav>
  </>
}

type InvitationProps = {
  row: ChmsRow; event: ChmsRow; inSchedule?: boolean; query?: string; expanded?: boolean
}

export function Invitation(props: InvitationProps) {
  return <InvitationReview key={JSON.stringify(assignmentReview(props.row))} {...props}/>
}

function InvitationReview({row, event, inSchedule, query, expanded}: InvitationProps) {
  const update = personalCoverUpdate(row)
  const {change, changed} = useAssignmentChange()
  const {state, context, command, busy} = useChms()
  const [declining, decline] = useState(false)
  const [error, setError] = useState('')
  const reviewId = useId()
  const questionId = reviewId + '-question'
  function review(open: boolean) {
    if (busy) return
    decline(open)
    requestAnimationFrame(() => {
      const node = document.getElementById(open ? reviewId : reviewId + '-decline')
      node?.focus({preventScroll:true})
      node?.scrollIntoView({block:'center'})
    })
  }
  const submit = async (answer: 'accept' | 'decline') => {
    if (busy) return
    try {
      setError('')
      await command('ministries.respond', portalAssignmentPayload(state, context, row.id, answer))
      decline(false)
    } catch (reason) { if (!changed(reason)) setError(reason instanceof Error ? reason.message : 'Unable to save this response.') }
  }
  if (change) return <article className="member-duty" data-decision-open="true">
    <div className="member-summary"><div>
      <strong>{row.roleLabel} · {event.title}</strong><small>{dutyLine(row, event, state.settings.timezone)}</small>
    </div></div>
    {change}
  </article>
  return <article className="member-duty" data-decision-open={declining || !!error}>
    {inSchedule ? <div className="weekend-invitation">
      <h3>{row.status === 'pending' ? 'Can you serve?' : row.status === 'accepted' ? 'Your next service' : 'Your assignment'}</h3>
      <MemberEventLink eventId={event.id} assignment={row} expanded={expanded}>{row.roleLabel}<ChmsIcon name="next"/></MemberEventLink>
    </div> : <div className="member-summary">
      <span className="member-emblem"><ChmsIcon name="ministries"/></span>
      <div><strong>{row.roleLabel} · {event.title}</strong><small>{dutyLine(row, event, state.settings.timezone)}</small></div>
    </div>}
    {update && <div className="member-cover-update" role="status">
      <strong>{update.title}</strong><small>{update.detail}</small>
    </div>}
    {query !== undefined && row.status === 'accepted' && !update && <p className="member-cover-help">
      Need cover? Open your assignment to request a substitute.
    </p>}
    {error && <Notice tone="danger">{error}</Notice>}
    {row.status === 'pending' ? declining ? <div id={reviewId} tabIndex={-1} role="group"
      aria-labelledby={questionId} onKeyDown={e => { if (e.key === 'Escape') review(false) }}>
      <p id={questionId}>Your ministry leader will see that you need cover. Decline this invitation?</p>
      <div className="member-buttons">
        <Button aria-describedby={questionId} disabled={busy} onClick={() => void submit('decline')}>Decline invitation</Button>
        <Button aria-describedby={questionId} disabled={busy} tone="secondary" onClick={() => review(false)}>Go back</Button>
      </div>
    </div> : <div className="member-buttons">
      <Button disabled={busy} onClick={() => void submit('accept')}>I can serve</Button>
      <Button id={reviewId+'-decline'} disabled={busy} tone="secondary" onClick={() => review(true)}>I can’t make it</Button>
      {!inSchedule && <MemberEventLink eventId={event.id} assignment={row} query={query} expanded={expanded}>View assignment</MemberEventLink>}
    </div> : <div className="member-buttons">
      {(!update || row.status === 'accepted') && <StatusBadge value={row.status}/>}
      <MemberEventLink eventId={event.id} assignment={row} query={query} expanded={expanded}>View assignment</MemberEventLink>
    </div>}
  </article>
}

export function MemberEvent({event, detail, children, query, mine}: {
  event:ChmsRow; detail?:string; children?:React.ReactNode; query?:string; mine?:boolean
}) {
  const {state} = useChms()
  const zone = state.settings.timezone
  const {first, last} = eventSpan(event, zone)
  const time = clockText(event.start, zone) + ' – ' + (last === first ? '' : dayText(last,{month:'short',day:'numeric'})+' ') + clockText(event.end, zone)
  return <div className="member-event">
    <MemberEventLink className="member-summary" eventId={event.id} query={query} mine={mine}>
      <span className="member-day">{dayText(first, {month:'short'})}<b>{Number(first.slice(-2))}</b></span>
      <div><strong>{event.title}</strong><small>{eventInProgress(event) && 'In progress · '}{dayText(first, {weekday:'short'})} · {time}</small>
        {detail && <small className="member-detail">{detail}</small>}
      </div><ChmsIcon name="next"/>
    </MemberEventLink>
    {children}
  </div>
}

export function SundayPlanLink(position:{query?:string;mine?:boolean;expanded?:boolean}) {
  return <MemberNavigationLink position={position} className="member-plan-sunday" href="/my-parish/events/sunday">
    <ChmsIcon name="sunrise"/><span>Sunday plan</span><small>Times & rooms</small><ChmsIcon name="next"/>
  </MemberNavigationLink>
}

export function MemberHome() {
  const {state, context, busy, error, refresh} = useChms()
  const summary = portalSummary(state, context)
  const inbox = memberInbox(state, context)
  const duties = currentDuties(summary, state.collections.events, state.settings.timezone)
  const invitations = duties.filter(({row}) => row.status === 'pending')
  const showing = (invitations.length ? invitations : duties).slice(0, 2)
  const zone = state.settings.timezone
  const sunday = comingSunday()
  const saturday = shiftDay(sunday,-1)
  const {all,featured} = weekendEvents(summary.openEvents,zone,[saturday,sunday],showing.map(({row}) => row))
  const origin = useEventReturn()
  const [expanded,expand] = useState(origin?.expanded ?? false)
  const weekend = expanded ? all : featured
  const otherEvents = summary.openEvents.filter(event => !all.includes(event))
  const matches = (event: ChmsRow, row: ChmsRow) => row.eventId === event.id && eventSpan(event,zone).first === row.date
  const otherDuties = showing.filter(({row}) => !weekend.some(event => matches(event,row)))
  const bookingLabel = (event:ChmsRow) => familyBookingLabel(summary.registrations.filter(row => row.eventId === event.id))
  const replies = requestUpdates(state,context,summary)
  const updates = inbox.filter(item => !item.personal)
  const questions = summary.requests.filter(request => request.canReply).length
  const unread = inbox.filter(item => !item.read)
  const personal = unread.filter(item => item.personal).length
  const publicCount = unread.length - personal
  const breakdown = [
    personal && personal + (personal === 1 ? ' personal message' : ' personal messages'),
    publicCount && publicCount + (publicCount === 1 ? ' announcement' : ' announcements'),
  ].filter(Boolean).join(' · ')
  const [updated, setUpdated] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const hidden = useRef(document.visibilityState === 'hidden')
  const loading = useRef(false)
  const reload = useCallback(async (manual:boolean) => {
    if (busy || loading.current) return
    if (!manual && (error || document.querySelector('dialog[open],.member-area [data-decision-open=true],.member-area form'))) return
    loading.current = true
    setRefreshing(true); setUpdated(false)
    // Publish only through the shared provider. Its revision and request
    // sequence checks protect newer commands and errors from delayed reads.
    try { await refresh(); if (manual) setUpdated(true) }
    catch { /* The shared notice contains the API error. */ }
    finally { loading.current = false; setRefreshing(false) }
  }, [busy,error,refresh])
  useEffect(() => {
    function resume() {
      if (document.visibilityState === 'hidden') hidden.current = true
      else if (document.visibilityState === 'visible' && hidden.current) {
        hidden.current = false
        void reload(false)
      }
    }
    document.addEventListener('visibilitychange',resume)
    return () => document.removeEventListener('visibilitychange',resume)
  }, [reload])
  return <>
    <div className="member-columns">
      <div>
        <RequestUpdates updates={replies} compact/>
        {questions > 0 && <Link className="member-summary member-help member-question-callout" href="/my-parish/requests">
          <span className="member-emblem"><ChmsIcon name="forms"/></span>
          <div><strong>{questions === 1 ? 'The parish has a question' : questions + ' questions from the parish'}</strong>
            <small>Open your family requests to reply.</small></div><ChmsIcon name="next"/>
        </Link>}
        {weekend.length > 0 && <Panel className="member-weekend" title="This weekend"
          action={<Link href="/events">All events</Link>}>
          {weekend.map(event => {
            const date = eventSpan(event,zone).first
            const service = showing.filter(({row}) => matches(event,row))
            const label = [eventInProgress(event) && 'In progress',bookingLabel(event)].filter(Boolean).join(' · ')
            return <div key={event.id} className="weekend-event">
              <MemberEventLink className="member-summary" eventId={event.id} expanded={expanded}>
                <span className="member-day">{dayText(date, {weekday:'short'})}<b>{Number(date.slice(-2))}</b></span>
                <div><strong>{event.title}</strong>{label && <small>{label}</small>}</div>
                <time dateTime={event.start}>{clockText(event.start,zone)}</time><ChmsIcon name="next"/>
              </MemberEventLink>
              {service.map(({row}) => <Invitation key={row.id} row={row} event={event} inSchedule expanded={expanded}/>)}
            </div>
          })}
          {all.length > featured.length && <Button tone="quiet" aria-expanded={expanded} onClick={() => expand(!expanded)}>
            {expanded ? 'Show weekend highlights' : 'View all ' + all.length + ' weekend events'}
          </Button>}
          <SundayPlanLink expanded={expanded}/>
          <div className="member-cal-foot"><small>{dayText(saturday,{month:'short',day:'numeric'})}–{saturday.slice(0,7) === sunday.slice(0,7) ? Number(sunday.slice(-2)) : dayText(sunday,{month:'short',day:'numeric'})} · Parish time</small><Link href="/my-parish/serve">All duties</Link></div>
        </Panel>}
        {otherDuties.length > 0 && <Panel className="member-feature" title={invitations.length ? 'Can you serve?' : 'Your next service'}
          action={<Link href="/my-parish/serve">All duties</Link>}>
          {otherDuties.map(({row,event}) => <Invitation key={row.id} row={row} event={event}/>)}
        </Panel>}
        <Panel title="Around the parish" action={<Link href="/my-parish/inbox">Open inbox</Link>}>
          {unread.length > 0 && <Link className="member-summary member-unread" href="/my-parish/inbox">
            <span className="member-emblem"><ChmsIcon name="message"/></span>
            <div><strong>{unread.length} unread</strong><small>{breakdown}</small></div>
            <ChmsIcon name="next"/>
          </Link>}
          {updates.slice(0, 2).map(post => <div className="member-post" key={post.id}>
            <strong>{post.title}</strong><p>{post.body}</p>
          </div>)}
          {!unread.length && !updates.length && <p>You’re caught up. New announcements will appear here.</p>}
        </Panel>
        <Link className="member-summary member-help" href="/my-parish/requests">
          <span className="member-emblem"><ChmsIcon name="cross"/></span>
          <div><strong>How can the parish help?</strong><small>{welcomeHint(state,context)
            ? 'New here? Find welcome forms, request a service or ask the office.'
            : 'Request a service, send a question or check on a reply.'}</small></div>
          <ChmsIcon name="next"/>
        </Link>
      </div>
      <Panel title={weekend.length || otherEvents.some(event => eventInProgress(event)) ? 'More at the parish' : 'Coming up'} action={can(context, 'worship.read') && <Link href="/orthodox/calendar">Church dates</Link>}>
        {otherEvents.slice(0,5).map(event => <MemberEvent key={event.id} event={event}
          detail={bookingLabel(event)} />)}
        {!otherEvents.length && <p>There are no other upcoming events to show.</p>}
        <div className="member-cal-foot"><Link href="/my-parish/events">View my plans</Link><small>Times shown in parish time</small></div>
      </Panel>
    </div>
    <div className="member-refresh"><span role="status">{updated && 'Your parish information is up to date.'}</span>
      <Button disabled={busy} busy={refreshing} tone="quiet" onClick={() => void reload(true)}>Refresh my parish</Button></div>
  </>
}
