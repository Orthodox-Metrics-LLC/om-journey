import { lazy, Suspense, useEffect, useState } from 'react'
import { can, DEMO_DATE, type ChmsRow } from '../core'
import { useChms } from '../api'
import { Button, Grid, Link, Panel, PersonName, StatusBadge, go } from '../ui'
import { ChmsIcon } from '../ChmsApp'
import { canPrepareWeek, issueSunday, weekPath } from '../communications/week'
import { dayText, shiftDay } from '../modules/event-calendar'
import { assignmentPath, comingSunday, human, isOffice, parishEventTime, sundayPlan } from './day'

const SundayVisits = lazy(() => import('../heritage/SundayVisits'))

function VisitReview({day}:{day:string}) {
  const [review,open] = useState(false)
  return <div className="sunday-visit-tools sunday-private">
    <Button tone="secondary" icon={<ChmsIcon name="candle"/>} aria-expanded={review} onClick={() => open(!review)}>
      {review ? 'Hide visit list' : 'Review cemetery visits'}
    </Button>
    {review && <Suspense fallback={<p role="status">Opening visit list…</p>}><SundayVisits day={day}/></Suspense>}
  </div>
}

function RequestList({ requests, approved = false }: { requests: ChmsRow[]; approved?: boolean }) {
  return <> {requests.map(row =>
    <Link href={'/orthodox/' + row.id} className="chms-list-row" key={row.id}>
      <span><strong>{human(row.type)}</strong><small><PersonName id={row.personId}/></small></span>
      <StatusBadge value={approved ? 'scheduled' : row.status}/>
    </Link>)}
    {!requests.length && <p className="chms-intro">{approved ? 'No confirmed requests for this date.' : 'No requests awaiting scheduling.'}</p>}
  </>
}

export default function Sunday({ path }: { path: string }) {
  const { state, context } = useChms()
  const first = comingSunday()
  const match = path.match(/^\/parish\/sunday\/(\d{4}-\d{2}-\d{2})$/)?.[1]
  const day = issueSunday(match)
  const { events, team, approved, requested } = sundayPlan(state, context, day)
  const zone = state.settings.timezone
  const confirmed = team.filter(row => ['accepted', 'completed'].includes(row.status)).length
  const office = isOffice(context)
  const manager = can(context, 'ministries.manage')
  const [details, includeDetails] = useState(false)
  useEffect(() => {
    const reset = () => includeDetails(false)
    reset()
    window.addEventListener('afterprint', reset)
    return () => window.removeEventListener('afterprint', reset)
  }, [day, context.actorId])
  const privateClass = details ? '' : 'sunday-private'
  const date = dayText(day, {dateStyle:'full'})
  const week = (amount: number) => go('/parish/sunday/' + shiftDay(day, amount * 7))
  return <div className="parish-sunday">
    <nav className="chms-breadcrumb" aria-label="Breadcrumb"><Link href="/parish">Parish home</Link> / Sunday preparation</nav>
    <div className="parish-sunday-heading">
      <div><h1>Prepare for Sunday</h1><p>{state.settings.parishName} · {zone.replaceAll('_', ' ')}</p></div>
      <div className="sunday-print-options sunday-private">
        {canPrepareWeek(context) && <Button tone="secondary" onClick={() => go(weekPath(day))}>Prepare bulletin</Button>}
        <Button icon={<ChmsIcon name="print"/>} onClick={() => window.print()}>Print service plan</Button>
        <label><input type="checkbox" checked={details} aria-describedby="sunday-print-scope"
          onChange={event => includeDetails(event.target.checked)}/>Include private details</label>
      </div>
    </div>
    <p id="sunday-print-scope" className="chms-intro sunday-private">
      {details ? <>{office || manager ? 'Staff' : 'Personal'} copy includes private events, {manager ? 'team names and responses' : 'your assignments'}{office && ' and confirmed requests with applicant names'}.</>
        : 'The printed plan shows public events only. Private details stay off the page unless selected.'}
    </p>
    <div className="parish-week-nav">
      <Button tone="secondary" aria-label="Previous Sunday" disabled={day === first} onClick={() => week(-1)}><ChmsIcon name="prev"/></Button>
      <h2 aria-live="polite">{date}</h2>
      <Button tone="secondary" aria-label="Next Sunday" disabled={day === shiftDay(first, 364)} onClick={() => week(1)}><ChmsIcon name="next"/></Button>
    </div>
    <Grid>
      <div>
        <Panel title="Order of the day" action={<Link href="/events">Open calendar</Link>}>
          {events.map(event => {
            const time = parishEventTime(event, zone)
            const restricted = event.visibility !== 'public'
            return <Link className={'chms-list-row ' + (restricted ? privateClass : '')} key={event.id} href={'/events/' + event.id}>
              {!time.overnight && <div className="parish-time">{time.start}</div>}
              <span><strong>{event.title}</strong><small>{restricted && 'Private · '}{human(event.type)} · {time.overnight ? time.label : 'ends ' + time.end}</small></span>
              <ChmsIcon name="next"/>
            </Link>
          })}
          {!events.length && <p>No published events are visible for this Sunday.</p>}
          {!details && events.length > 0 && !events.some(event => event.visibility === 'public') &&
            <p className="sunday-print-note">No public events for this Sunday.</p>}
        </Panel>
        {office && <Panel title="Confirmed services" className={privateClass} action={<Link href="/remembrance">Remembrance</Link>}>
          <RequestList requests={approved} approved/>
          {approved.some(row => row.type === 'memorial') && <VisitReview key={day} day={day}/>}
        </Panel>}
        {office && <Panel title="Awaiting confirmation" className="sunday-private" action={<Link href="/orthodox">Requests</Link>}>
          <p className="chms-intro">These dates are requests. They stay off both printed plans.</p>
          <RequestList requests={requested}/>
        </Panel>}
      </div>
      <div>
        <Panel title={manager ? 'Service team' : 'Your assignments'} className={privateClass} action={<Link href="/ministries">Ministries</Link>}>
          {team.length > 0 ? <>
            <div className="parish-coverage"><progress value={confirmed} max={team.length} aria-label="Confirmed service assignments"/><span>{confirmed} of {team.length} confirmed</span></div>
            {team.map(row => <Link className="chms-list-row" key={row.id} href={assignmentPath(row)}>
              <span><strong>{row.roleLabel}</strong><small><PersonName id={row.personId}/> · {events.find(event => event.id === row.eventId)?.title || 'Recurring assignment'}</small></span>
              <StatusBadge value={row.status} label={row.status === 'substitute_requested' ? 'Needs cover' : undefined}/>
            </Link>)}
          </> : <p>No service assignments are visible for this Sunday.</p>}
        </Panel>
      </div>
    </Grid>
    <div className="sunday-print-note">{details ? office || manager ? 'Staff copy' : 'Personal copy' : 'Public events'} · Fictional parish data · As of {dayText(DEMO_DATE, { dateStyle: 'medium' })}</div>
  </div>
}
