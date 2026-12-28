import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { can, type ChmsRow } from '../core'
import { useChms } from '../api'
import { Button, Grid, Link, Notice, Panel, PersonName, StatusBadge, go } from '../ui'
import { Commemoration, PrayerReview, useSundayPrayers } from './SundayPrayers'
import { SundayPaper, useSundayPrint } from './SundayPaper'
import { ChmsIcon } from '../ChmsApp'
import { canPrepareWeek, issueSunday, weekPath } from '../communications/week'
import { dayText, shiftDay } from '../modules/event-calendar'
import { assignmentPath, comingSunday, human, isOffice, parishEventTime, serviceSection, shiftSection, sundayGroups, sundayPlan } from './day'
import SundayLinks from './SundayLinks'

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
      <span data-sunday-section={serviceSection(row)}><strong>{human(row.type)}</strong><small><PersonName id={row.personId}/></small></span>
      <StatusBadge value={approved ? 'scheduled' : row.status}/>
    </Link>)}
    {!requests.length && <p className="chms-intro">{approved ? 'No confirmed requests for this date.' : 'No requests awaiting scheduling.'}</p>}
  </>
}

export default function Sunday({ path }: { path: string }) {
  const { state, context, busy } = useChms()
  const first = comingSunday()
  const match = path.match(/^\/parish\/sunday\/(\d{4}-\d{2}-\d{2})$/)?.[1]
  const day = issueSunday(match)
  const plan = sundayPlan(state, context, day)
  const { events, team, approved, requested } = plan
  const briefing = sundayGroups(plan, context)
  const zone = state.settings.timezone
  const confirmed = team.filter(row => ['accepted', 'completed'].includes(row.status)).length
  const office = isOffice(context)
  const manager = can(context, 'ministries.manage')
  const roster = manager ? [...briefing.cover, ...briefing.pending, ...briefing.confirmed, ...team.filter(row => !shiftSection(row))] : team
  const {details, includeDetails, checking, print, message, paper, sheet} = useSundayPrint(path)
  const prayers = useSundayPrayers(day)
  const memorials = approved.some(row => row.type === 'memorial')
  const [namesOnly, choosePrint] = useState(false)
  async function preparePrint(names:boolean) {
    if (checking || busy || prayers.loading || (names && !prayers.list?.count)) return
    choosePrint(names)
    await print()
    if (names) prayers.hide()
  }
  // Both actions share one verified print slot. A stale private job must
  // never fall back to printing a different sheet or the staff plan.
  const ready = !!sheet && (!namesOnly || !!prayers.list?.count)
  const date = dayText(day, {dateStyle:'full'})
  const week = (amount: number) => go('/parish/sunday/' + shiftDay(day, amount * 7))
  const page = useRef<HTMLDivElement>(null)
  const privacy = useRef<HTMLInputElement>(null)
  const jump = useCallback((section: string) => {
    // Restrict fragment navigation to projected rows. Never put a name,
    // assignment or request ID in a Sunday URL.
    const rows = page.current?.querySelectorAll<HTMLElement>('[data-sunday-section]')
    const target = rows && Array.from(rows).find(row => row.dataset.sundaySection === section)?.closest('a')
    if (!target) return
    target.focus({preventScroll:true})
    const bounds = target.getBoundingClientRect()
    if (bounds.top < 150 || bounds.bottom > window.innerHeight - 140) target.scrollIntoView({block:'start'})
  }, [])
  useEffect(() => {
    const section = location.hash.slice(1)
    if (!section || history.state?.scrollY) return
    // Let the shell finish its route scroll first. Don't steal focus if the
    // user has already moved on while this workspace was loading.
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement
      if (active === document.body || active?.id === 'journey-workspace' || active === page.current?.querySelector('h1')) jump(section)
    })
    return () => cancelAnimationFrame(frame)
  }, [path, jump])
  return <div className="parish-sunday" ref={page}>
    <nav className="chms-breadcrumb" aria-label="Breadcrumb"><Link href="/parish">Parish home</Link> / Sunday preparation</nav>
    <div className="parish-sunday-heading">
      <div><h1>Prepare for Sunday</h1><p>{state.settings.parishName} · {zone.replaceAll('_', ' ')}</p></div>
      <div className="sunday-tools sunday-private">
        {canPrepareWeek(context) && <button type="button" onClick={() => go(weekPath(day))}><ChmsIcon name="book"/>Prepare bulletin</button>}
        <button type="button" disabled={checking} onClick={() => privacy.current?.focus()}><ChmsIcon name="print"/>Print options</button>
      </div>
    </div>
    <div className="sunday-week">
      <div className="parish-week-nav">
        <Button tone="secondary" aria-label="Previous Sunday" disabled={day === first} onClick={() => week(-1)}><ChmsIcon name="prev"/></Button>
        <h2 aria-live="polite">{date}</h2>
        <Button tone="secondary" aria-label="Next Sunday" disabled={day === shiftDay(first, 364)} onClick={() => week(1)}><ChmsIcon name="next"/></Button>
      </div>
      <SundayLinks briefing={briefing} jump={jump}/>
    </div>
    <Grid>
      <div>
        <Panel title="Order of the day" action={<Link href="/events">Open calendar</Link>}>
          {events.map(event => {
            const time = parishEventTime(event, zone)
            const restricted = event.visibility !== 'public'
            return <Link className="chms-list-row" key={event.id} href={'/events/' + event.id}>
              {!time.overnight && <div className="parish-time">{time.start}</div>}
              <span><strong>{event.title}</strong><small>{restricted && 'Private · '}{human(event.type)} · {time.overnight ? time.label : 'ends ' + time.end}</small></span>
              <ChmsIcon name="next"/>
            </Link>
          })}
          {!events.length && <p>No published events are visible for this Sunday.</p>}
        </Panel>
        {office && !!requested.length && <Panel title="Awaiting confirmation" className="sunday-private" action={<Link href="/orthodox">Requests</Link>}>
          <p className="chms-intro">Requested dates stay off printed plans until confirmed.</p>
          <RequestList requests={[...briefing.review, ...briefing.waiting]}/>
        </Panel>}
        {office && <Panel title="Confirmed services" action={<Link href="/remembrance">Remembrance</Link>}>
          <RequestList requests={approved} approved/>
          {memorials && <PrayerReview day={day} review={prayers} disabled={checking || busy}
            message={namesOnly && !prayers.list && !prayers.loading ? message : ''} onPrint={() => preparePrint(true)}/>}
          {memorials && <VisitReview key={day} day={day}/>}
        </Panel>}
      </div>
      <div>
        <Panel title={manager ? 'Service team' : 'Your assignments'} action={<Link href="/ministries">Ministries</Link>}>
          {team.length > 0 ? <>
            <div className="parish-coverage"><progress value={confirmed} max={team.length} aria-label="Confirmed service assignments"/><span>{confirmed} of {team.length} confirmed</span></div>
            {roster.map(row => <Link className="chms-list-row" key={row.id} href={assignmentPath(row)}>
              <span data-sunday-section={manager ? shiftSection(row) : undefined}><strong>{row.roleLabel}</strong><small><PersonName id={row.personId}/> · {events.find(event => event.id === row.eventId)?.title || 'Recurring assignment'}</small></span>
              <StatusBadge value={row.status} label={row.status === 'substitute_requested' ? 'Needs cover' : undefined}/>
            </Link>)}
          </> : <p>No service assignments are visible for this Sunday.</p>}
        </Panel>
      </div>
    </Grid>
    <div className="sunday-print-options sunday-private">
      <div>
        <label><input ref={privacy} type="checkbox" disabled={checking} checked={details} aria-describedby="sunday-print-scope"
          onChange={event => includeDetails(event.target.checked)}/>Include private details</label>
        <p id="sunday-print-scope" className="chms-intro">
          {details ? <>{office || manager || can(context, 'events.manage') ? 'Staff' : 'Personal'} copy includes private events, {manager ? 'team names and responses' : 'your assignments'}{office && ' and confirmed requests with applicant names'}.</>
            : 'The printed plan shows public events only. Private details stay off the page unless selected.'}
        </p>
        {message && (!namesOnly || !memorials) && <Notice tone="warning">{message}</Notice>}
      </div>
      <Button icon={<ChmsIcon name="print"/>} disabled={busy || prayers.loading} aria-disabled={checking || undefined}
        aria-describedby="sunday-print-scope" onClick={() => preparePrint(false)}>{checking && !namesOnly ? 'Checking plan…' : 'Print service plan'}</Button>
    </div>
    <div className="sunday-paper" ref={paper} data-verified={ready || undefined}>
      {ready && sheet ? namesOnly && prayers.list ? <Commemoration day={day} list={prayers.list}/> :
        <SundayPaper day={day} privateCopy={sheet.privateCopy}/> :
        <p>To print the latest Sunday plan, close this preview and choose <strong>Print service plan</strong>.</p>}
    </div>
  </div>
}
