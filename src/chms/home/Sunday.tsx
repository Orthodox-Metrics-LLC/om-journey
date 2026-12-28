import { can, DEMO_DATE, type ChmsRow } from '../core'
import { useChms } from '../api'
import { Button, Grid, Link, Panel, PersonName, StatusBadge, go } from '../ui'
import { ChmsIcon } from '../ChmsApp'
import { clockText, dayText, shiftDay } from '../modules/event-calendar'
import { assignmentPath, comingSunday, human, isOffice, sundayPlan } from './day'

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
  const parsed = new Date(match + 'T12:00:00Z')
  const day = match && parsed.getUTCDay() === 0 && parsed.toISOString().slice(0,10) === match && match >= first && match <= shiftDay(first, 364) ? match : first
  const { events, team, approved, requested } = sundayPlan(state, context, day)
  const zone = state.settings.timezone
  const confirmed = team.filter(row => ['accepted', 'completed'].includes(row.status)).length
  const office = isOffice(context)
  const date = dayText(day, {dateStyle:'full'})
  const week = (amount: number) => go('/parish/sunday/' + shiftDay(day, amount * 7))
  return <div className="parish-sunday">
    <nav className="chms-breadcrumb" aria-label="Breadcrumb"><Link href="/parish">Parish home</Link> / Sunday preparation</nav>
    <div className="parish-sunday-heading">
      <div><h1>Prepare for Sunday</h1><p>{state.settings.parishName} · {zone.replaceAll('_', ' ')}</p></div>
      <Button icon={<ChmsIcon name="print"/>} onClick={() => window.print()}>Print service plan</Button>
    </div>
    <div className="parish-week-nav">
      <Button tone="secondary" aria-label="Previous Sunday" disabled={day === first} onClick={() => week(-1)}><ChmsIcon name="prev"/></Button>
      <h2 aria-live="polite">{date}</h2>
      <Button tone="secondary" aria-label="Next Sunday" disabled={day === shiftDay(first, 364)} onClick={() => week(1)}><ChmsIcon name="next"/></Button>
    </div>
    <Grid>
      <div>
        <Panel title="Order of the day" action={<Link href="/events">Open calendar</Link>}>
          {events.map(event => <Link className="chms-list-row" key={event.id} href={'/events/' + event.id}>
            <div className="parish-time">{clockText(event.start, zone)}</div>
            <span><strong>{event.title}</strong><small>{human(event.type)} · ends {clockText(event.end, zone)}</small></span>
            <ChmsIcon name="next"/>
          </Link>)}
          {!events.length && <p>No published events are visible for this Sunday.</p>}
        </Panel>
        {office && <Panel title="Confirmed services" action={<Link href="/remembrance">Remembrance</Link>}>
          <RequestList requests={approved} approved/>
        </Panel>}
        {office && <Panel title="Awaiting confirmation" className="sunday-private" action={<Link href="/orthodox">Requests</Link>}>
          <p className="chms-intro">These dates are requests. Only services confirmed by the priest appear on the printed plan.</p>
          <RequestList requests={requested}/>
        </Panel>}
      </div>
      <div>
        <Panel title={can(context, 'ministries.manage') ? 'Service team' : 'Your assignments'} action={<Link href="/ministries">Ministries</Link>}>
          {team.length > 0 ? <>
            <div className="parish-coverage"><progress value={confirmed} max={team.length} aria-label="Confirmed service assignments"/><span>{confirmed} of {team.length} confirmed</span></div>
            {team.map(row => <Link className="chms-list-row" key={row.id} href={assignmentPath(row)}>
              <span><strong>{row.roleLabel}</strong><small><PersonName id={row.personId}/> · {events.find(event => event.id === row.eventId)?.title || 'Recurring assignment'}</small></span>
              <StatusBadge value={row.status} label={row.status === 'substitute_requested' ? 'Needs cover' : undefined}/>
            </Link>)}
          </> : <p>No service assignments are visible for this Sunday.</p>}
        </Panel>
        <p className="chms-intro sunday-private">Print for staff use. The plan includes visible events, team names and responses{office && ', plus confirmed service requests'}. Private notes and contact details stay off the page.</p>
      </div>
    </Grid>
    <div className="sunday-print-note">Staff copy · Fictional parish data · As of {dayText(DEMO_DATE, { dateStyle: 'medium' })}</div>
  </div>
}
