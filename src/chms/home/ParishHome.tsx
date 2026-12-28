import { useChms } from '../api'
import { can, DEMO_DATE, DEMO_NOW, usd } from '../core'
import { exactSum } from '../management-report'
import { Button, Link, Panel, go } from '../ui'
import { ChmsIcon } from '../ChmsApp'
import { dayText, eventSpan, shiftDay } from '../modules/event-calendar'
import { comingSunday, sundayBriefing, isOffice, parishEventTime, parishTasks, requestBreakdown, shortDate, upcomingEvents, type Category } from './day'
import SundayLinks from './SundayLinks'
import { openDesks } from './search'
import { parishScope, useParishReturn } from './useParishReturn'
import ParishLandscape from './ParishLandscape'
import { RefreshWork } from './WorkUpdates'

function SundayBriefing() {
  const { state, context } = useChms()
  const day = comingSunday()
  const briefing = sundayBriefing(state, context, day)
  if (!briefing.shifts.length && !briefing.review.length && !briefing.waiting.length && !briefing.approved.length) return null
  return <section className="sunday-brief" aria-label="Sunday preparation">
    <span><ChmsIcon name="calendar"/>{dayText(day, {weekday:'long', month:'short', day:'numeric'})}</span>
    <SundayLinks briefing={briefing}/>
  </section>
}

type HomeView = Pick<ReturnType<typeof useParishReturn>, 'view' | 'update'>

function Attention({ view: { active, expanded }, update }: HomeView) {
  const { state, context } = useChms()
  const tasks = parishTasks(state, context)
  const categories: Category[] = ['Requests', 'Team']
  if (isOffice(context)) categories.push('Welcome')
  const selection = active || tasks.find(task => task.urgent)?.category || categories.find(category => tasks.some(task => task.category === category)) || categories[0]
  const visible = tasks.filter(task => task.category === selection)
  const upkeep = selection === 'Requests' && (context.role === 'operations' || context.role === 'maintenance')
  const preview = 5
  function toggleRequests(trigger: HTMLButtonElement) {
    update({ expanded: !expanded })
    if (expanded) return
    // On a phone the extra requests would otherwise open below the fold.
    // Only advance focus on an explicit reveal, never when coming Back.
    requestAnimationFrame(() => {
      if (!trigger.isConnected || trigger.getAttribute('aria-expanded') !== 'true') return
      if (document.activeElement !== trigger && document.activeElement !== document.body) return
      const next = trigger.closest('.parish-attention')?.querySelectorAll<HTMLAnchorElement>('.parish-task')[preview]
      if (!next || next.getBoundingClientRect().bottom <= window.innerHeight) return
      next.focus({preventScroll:true})
      next.scrollIntoView({block:'center'})
    })
  }
  return <Panel title="Needs your attention" className="parish-attention" action={<RefreshWork/>}>
    <div className="parish-tabs" role="group" aria-label="Work to review">
      {categories.map(category => <button key={category} type="button" aria-pressed={selection === category} onClick={() => update({ active: category, expanded: false })}>
        {category} <span>{tasks.filter(row => row.category === category).length}</span>
      </button>)}
    </div>
    {selection === 'Requests' && !!visible.length && <div className="parish-foot parish-request-mix">
      <span>{requestBreakdown(visible)}</span>
      {visible.length > preview && <button type="button" aria-expanded={expanded} onClick={event => toggleRequests(event.currentTarget)}>
        {expanded ? 'Show fewer requests' : 'View all ' + visible.length + ' requests'}<ChmsIcon name="next"/>
      </button>}
    </div>}
    {visible.slice(0, expanded ? visible.length : preview).map(task =>
      <Link key={task.key ?? task.href + task.title} href={task.href} className="chms-list-row parish-task">
        <div className={'parish-symbol is-' + task.icon}><ChmsIcon name={task.icon}/></div>
        <span><strong>{task.title}</strong><small>{[task.detail, task.date && shortDate(task.date)].filter(Boolean).join(' · ')}</small></span>
        <span className={'parish-action' + (task.urgent ? ' urgent' : '')}>{task.action}<ChmsIcon name="next" /></span>
      </Link>)}
    {selection === 'Team' && !!visible.length && <div className="parish-foot"><span>Next seven days</span><Link href="/ministries">Full schedule</Link></div>}
    {!visible.length && upkeep && <div className="parish-quiet parish-upkeep">
      <ChmsIcon name="check"/>
      <strong>{context.role === 'operations' ? 'No parish requests to review' : 'No parish requests assigned'}</strong>
      <p>Repair tasks are tracked separately under your Operations demo profile.</p>
      {context.role === 'operations' ?
        <Link href="/events">Check services and room bookings <ChmsIcon name="arrow"/></Link> :
        <Link href="/overview">View assigned repairs <ChmsIcon name="arrow"/></Link>}
    </div>}
    {!visible.length && !upkeep && <div className="parish-quiet">
      <ChmsIcon name="check"/><strong>{selection === 'Welcome' ? 'No open family follow-ups' : selection === 'Requests' ? 'No pending parish requests' : 'No open shifts to review'}</strong>
      {selection === 'Welcome' && <Link href="/people/welcome">Welcome a family</Link>}
    </div>}
    {selection !== 'Requests' && (visible.length > preview || selection === 'Welcome') && <div className="parish-foot">
      {visible.length > preview && <button type="button" aria-expanded={expanded} onClick={() => update({ expanded: !expanded })}>{expanded ? 'Show fewer' : 'View all ' + visible.length + ' ' + selection.toLowerCase() + ' tasks'}</button>}
      {selection === 'Welcome' && <Link href="/people/follow-ups">All follow-ups</Link>}
    </div>}
  </Panel>
}

function Agenda({ view: { chosen }, update }: HomeView) {
  const { state, context } = useChms()
  const timezone = state.settings.timezone
  const choose = (day: string) => update({ chosen: day })
  const events = upcomingEvents(state).map(event => ({ event, ...eventSpan(event, timezone) }))
  const dates = Array.from({ length: 7 }, (_, i) => shiftDay(DEMO_DATE, i))
  const onDay = (date: string) => events.filter(row => date >= row.first && date <= row.last)
  const display = chosen ? onDay(chosen) : events
  return <Panel title="Coming up" className="parish-agenda" action={<Link href={chosen ? '/events?day='+chosen : '/events'}>Calendar <ChmsIcon name="arrow"/></Link>}>
    <div className="parish-days" role="group" aria-label="Filter upcoming events by parish date">
      {dates.map(date => {
        const count = onDay(date).length
        return <button type="button" key={date} aria-pressed={date === chosen} title={dayText(date,{dateStyle:'full'})}
          aria-label={dayText(date,{weekday:'short'}) + ' ' + Number(date.slice(-2)) + ' ' + dayText(date,{month:'long',year:'numeric'}) + ', ' + count + (count === 1 ? ' event' : ' events')}
          aria-current={date === DEMO_DATE ? 'date' : undefined} onClick={() => choose(date === chosen ? '' : date)}>
          <span>{dayText(date, { weekday: 'short' })}</span>{' '}<strong>{Number(date.slice(-2))}</strong><i data-busy={count > 0} />
        </button>
      })}
    </div>
    <div aria-live="polite">
      {chosen && <div className="parish-foot"><strong>{shortDate(chosen)}</strong><button type="button" onClick={() => choose('')}>Show upcoming</button></div>}
      {display.slice(0, chosen ? display.length : 4).map(({event, first}) => <Link key={event.id} href={'/events/' + event.id} className="chms-list-row parish-event">
        <div className="event-day"><span>{dayText(first, {month:'short'})}</span><b>{Number(first.slice(-2))}</b></div>
        <span><strong>{event.title}</strong><small>{parishEventTime(event, timezone).label}</small></span>
        <ChmsIcon name="next"/>
      </Link>)}
      {!display.length && <div className="parish-quiet">No upcoming events {chosen ? 'on this day.' : 'in your calendar.'}
        {chosen && can(context,'events.manage') &&
          <Link href={'/events/new/'+chosen}>Plan an event for {dayText(chosen,{month:'short',day:'numeric'})} →</Link>}
      </div>}
    </div>
  </Panel>
}

function DailyAction() {
  const { context } = useChms()
  const action = can(context, 'people.manage') ? ['Welcome a family', '/people/welcome', 'plus']
    : can(context, 'giving.manage') ? ['Open deposits', '/stewardship/deposits', 'giving']
    : can(context, 'operations.manage') ? ['Maintenance tasks', '/maintenance', 'forms']
    : can(context, 'operations.assigned') ? ['Assigned work', '/overview', 'forms']
    : can(context, 'ministries.manage') ? ['Service schedule', '/ministries', 'ministries']
    : can(context, 'finance.summary') ? ['Finance summary', '/stewardship/finance', 'giving']
    : null
  if (!action) return null
  const [label, path, icon] = action
  return <Button className="parish-primary" data-parish-action="daily" icon={<ChmsIcon name={icon}/>} onClick={() => go(path)}>{label}</Button>
}

export default function ParishHome() {
  const { context } = useChms()
  return <ParishDay key={parishScope(context)}/>
}

function ParishDay() {
  const { state, context } = useChms()
  const { root, view, update } = useParishReturn(context)
  const desks = openDesks(state, context, view.chosen)
  const c = state.collections
  const name = c.people.find(person => person.id === context.personId)?.firstName
  const hour = Number(new Intl.DateTimeFormat('en-US', {timeZone: state.settings.timezone, hour: 'numeric', hourCycle: 'h23'}).format(new Date(DEMO_NOW)))
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const net = exactSum(c.financialEntries.filter(row => row.status === 'posted').map(row => row.direction === 'expense' ? -row.amountCents : row.amountCents))
  return <div className="parish-home" ref={root}>
    <header className="parish-hero">
      <ParishLandscape/>
      <div className="parish-hello">
        <div className="parish-date"><ChmsIcon name="sunrise"/>{dayText(DEMO_DATE, {dateStyle:'full'})}</div>
        <h1>{greeting}{name && ', ' + name}</h1>
        <div className="parish-actions">
          <DailyAction/>
          <Button className="parish-secondary" data-parish-action="sunday" icon={<ChmsIcon name="book"/>} tone="secondary" onClick={() => go('/parish/sunday')}>Prepare for Sunday</Button>
        </div>
      </div>
    </header>
    <div className="parish-day-links">
      {desks.length > 0 && <div className="parish-desks">
        {desks.map(event => <Link className="parish-live" key={event.id} href={'/events/' + event.id + '/check-in'}>
          <ChmsIcon name="people"/><span>Check in · {event.title}</span><ChmsIcon name="arrow"/>
        </Link>)}
      </div>}
      <SundayBriefing/>
    </div>
    <div className="chms-dashboard-grid"><Attention view={view} update={update}/><Agenda view={view} update={update}/></div>
    <section className="parish-shortcuts" aria-label="Parish shortcuts">
      {isOffice(context) && <Link href="/remembrance"><div className="parish-symbol is-candle"><ChmsIcon name="candle"/></div><span><strong>Remembrance</strong><small>Memorials & grave locations</small></span><ChmsIcon name="next"/></Link>}
      {can(context, 'people.read') && <Link href="/people"><div className="parish-symbol is-family"><ChmsIcon name="people"/></div><span><strong>{c.people.length} parishioners</strong><small>{c.households.length} households</small></span><ChmsIcon name="next"/></Link>}
      {(can(context, 'finance.read') || can(context,'finance.summary')) && <Link href="/stewardship?tab=finance"><div className="parish-symbol is-giving"><ChmsIcon name="giving"/></div><span><strong>{usd(net)}</strong><small>Net of all posted activity</small></span><ChmsIcon name="next"/></Link>}
      {!isOffice(context) && <Link href="/my-parish"><div className="parish-symbol is-family"><ChmsIcon name="family"/></div><span><strong>My Parish</strong><small>Family, requests & service</small></span><ChmsIcon name="next"/></Link>}
    </section>
  </div>
}
