import { useMemo, useState } from 'react'
import { useChms } from '../api'
import { can, DEMO_DATE } from '../core'
import { ChmsIcon } from '../ChmsApp'
import { DownloadButton, Link } from '../ui'
import { MemberEventLink, useEventReturn } from '../member/EventBreadcrumb'
import { CALENDAR_DISCLAIMER, exportCalendar } from '../modules/orthodox'
import { dayText } from '../modules/event-calendar'
import { CalendarSettings } from './CalendarSettings'
import { churchDates, type ChurchDate, type Convention } from './church-dates'
import { WinterChapel } from './WinterChapel'
import './church-dates.css'

const civilDate = (day:string) => dayText(day,{weekday:'short',month:'short',day:'numeric',year:'numeric'})
const shortDate = (day:string) => dayText(day,{month:'short',day:'numeric'})
const names = {new:'New calendar', old:'Old calendar'}
const kinds = {name_day:'Name day', fast:'Fasting period', feast:'Feast'}

function ParishEvents({date,calendar}:{date:ChurchDate;calendar:Convention}) {
  if (!date.events.length) return <p className="season-empty">No public events scheduled {date.end ? 'during this period' : 'on this date'}.</p>
  const links = <ul className="season-events">
    {date.events.map(event => <li key={event.id}>
      <MemberEventLink eventId={event.id} churchDate={date.id} convention={calendar}>
        <span>{date.end || event.first !== date.start ? shortDate(event.first) + ' · ' : ''}{event.time}</span>
        <strong>{event.title}</strong><ChmsIcon name="next"/>
      </MemberEventLink>
    </li>)}
  </ul>
  return date.end ? <details>
    <summary>{date.events.length} public {date.events.length === 1 ? 'event' : 'events'} during this period</summary>
    {links}
  </details> : links
}

export default function ChurchDates() {
  const {state,context} = useChms()
  const parish = state.settings.calendar
  const origin = useEventReturn()
  const [preview, compare] = useState<Convention|undefined>(origin?.convention)
  const calendar = preview ?? parish
  const dates = useMemo(() => churchDates(state,context,calendar),[state,context,calendar])
  const editor = context.role === 'priest' || context.role === 'administrator'
  const planning = can(context,'events.manage') && calendar === parish
  const events = can(context,'events.read')
  const from = dates[0]?.start, to = dates.at(-1)?.start
  return <section className="church-dates" aria-labelledby="season-name">
    <header className="season-head">
      <WinterChapel/>
      <div>
        <span>Sample church dates · {from?.slice(0,4)}{to && to.slice(0,4) !== from?.slice(0,4) && '–' + to.slice(2,4)}</span>
        <h2 id="season-name">The Nativity season</h2>
        <p>Check dates with your priest or parish calendar.</p>
      </div>
    </header>
    <div className="season-toolbar">
      <div role="group" aria-label="Preview sample dates">
        {(['new','old'] as const).map(key => <button key={key} type="button" aria-pressed={calendar === key}
          onClick={() => compare(key === parish ? undefined : key)}>{names[key]}</button>)}
      </div>
      <p role="status">{calendar === parish ? 'Using the parish choice' : 'Preview only. The parish uses the ' + names[parish] + '.'}</p>
    </div>
    <div className="season-body">
      <ol className="season-timeline" key={calendar}>
        {dates.map(date => <li key={date.id}>
          <div className="season-stamp" aria-hidden="true">
            <span>{dayText(date.start,{month:'short'})}</span>
            <b>{Number(date.start.slice(-2))}</b>
          </div>
          <div className="season-info">
            <p><span>{kinds[date.kind]}</span> · <time dateTime={date.start}>{civilDate(date.start)}</time>
              {date.end && <> – <time dateTime={date.end}>{civilDate(date.end)}</time></>}</p>
            <h3>{date.title}</h3>
            {date.names && <small>{date.names}</small>}
            {events && <ParishEvents date={date} calendar={calendar}/>}
            {planning && date.start >= DEMO_DATE && <Link className="season-create" href={'/events/new/'+date.start}>
              <ChmsIcon name="plus"/>Plan an event on {shortDate(date.start)}
            </Link>}
          </div>
        </li>)}
      </ol>
      <aside className="season-notes" aria-label="About these dates">
        {events && <div>
          <h3>At the parish</h3>
          <p>Public events appear by date, in parish time. Select one for details.</p>
          <Link href="/events">Browse events <span aria-hidden="true">→</span></Link>
        </div>}
        {editor && <CalendarSettings onSave={() => compare(undefined)}/>}
        <div>
          <h3>About this sample</h3>
          <p>{CALENDAR_DISCLAIMER}</p>
          <p>Jurisdiction label · {state.settings.jurisdiction}</p>
          <DownloadButton filename={'orthodox-sample-calendar-'+calendar+'.csv'} content={() => exportCalendar(calendar)}>Export sample dates</DownloadButton>
        </div>
      </aside>
    </div>
  </section>
}
