import { dateInTimeZone } from '../../domain/dates'
import { useChms } from '../api'
import { EventCalendarDownload } from '../calendar-export/PersonalCalendarDownload'
import { type ChmsRow, usd } from '../core'
import { assignmentPath } from '../home/day'
import { personalCoverUpdate } from '../ministries/service'
import { dayText, clockText } from '../modules/event-calendar'
import { invitationFor } from '../modules/registration'
import { currentOperationsCatalog } from '../modules/events'
import { portalSummary, type PortalSummary } from '../modules/portal'
import { Button, go, Link, Notice } from '../ui'
import { currentDuties, dutyLine } from './member-week'
import './family-event.css'

function useFamilyPlans(event:ChmsRow) {
  const {state,context} = useChms()
  // Use the same personal projection as My plans. Never turn a redacted
  // party into a confirmation, or combine separate parties into one status.
  let summary:PortalSummary
  try { summary = portalSummary(state,context) }
  catch { return null }
  const parties = summary.registrations.filter(row => row.eventId === event.id && row.status !== 'cancelled')
  const duties = currentDuties(summary,[event],state.settings.timezone,true)
  return {event,parties,duties}
}

function FamilyPlans({plans}:{plans:ReturnType<typeof useFamilyPlans>}) {
  const {state} = useChms()
  if (!plans) return <Notice tone="warning">We couldn’t verify your family’s bookings. Check with the parish office.</Notice>
  const {event,parties,duties} = plans
  if (!parties.length && !duties.length) return null
  return <section className="ev-family-plans" aria-label="Your plans">
    {parties.length > 0 && <Link href={'/events/'+event.id+'/guests'}>
      <strong>Family bookings</strong>
      {parties.map(row => <span key={row.id}>{row.requiresParticipantReview ? 'Ask the office to review this booking' :
        (row.status === 'checked_in' ? 'Checked in' : row.status === 'confirmed' ? 'Confirmed' : 'Waitlisted') +
        ' · '+row.count+(row.count === 1 ? ' person' : ' people')}</span>)}
      <b aria-hidden="true">›</b>
    </Link>}
    {duties.map(({row}) => {
      const update = personalCoverUpdate(row)
      return <Link key={row.id} href={assignmentPath(row)}>
        <strong>{row.roleLabel} · {update?.title ?? (row.status === 'accepted' ? 'Serving' : 'Reply needed')}</strong>
        <span>{dutyLine(row,event,state.settings.timezone)}</span>
        {update && <span>{update.detail}</span>}
        <b aria-hidden="true">›</b>
      </Link>
    })}
  </section>
}

export default function FamilyEvent({event,venue,accepts}:{event:ChmsRow;venue:string;accepts:boolean}) {
  const {state,context} = useChms()
  const plans = useFamilyPlans(event)
  const zone = state.settings.timezone
  const first = dateInTimeZone(event.start,zone)
  const last = dateInTimeZone(event.end,zone)
  const day = (date:string) => dayText(date,{weekday:'long',month:'short',day:'numeric',year:'numeric'})
  const timeZone = new Intl.DateTimeFormat('en-US',{timeZone:zone,timeZoneName:'short'})
    .formatToParts(new Date(event.start)).find(part => part.type === 'timeZoneName')?.value
  const waiting = event.waitlisted > 0 || event.occupied >= event.capacity
  const left = event.capacity - event.occupied
  const {personal,available} = invitationFor(event,context,plans?.parties ?? [])
  const invitation = waiting ? 'Review waitlist' : personal ? 'Register for yourself' : plans?.parties.length ? 'Add family' : 'Register your family'
  const equipment = currentOperationsCatalog(state).assets.filter(item =>
    item.tenantId === context.tenantId && event.assetIds.includes(item.id))
  return <section className="ev-family" aria-label="Event details">
    <div className="ev-family-time">
      <div>
        <time dateTime={event.start}>{day(first)}<br/>{clockText(event.start,zone)}</time>
        {' – '}<time dateTime={event.end}>{last !== first && day(last)+' '}{clockText(event.end,zone)}</time> {timeZone}
      </div>
      <div><strong>{venue}</strong>
        <span>{event.feeCents ? usd(event.feeCents)+' per person · simulated' : 'Free'}</span>
      </div>
    </div>
    <div className="ev-family-body">
      <FamilyPlans plans={plans}/>
      {event.description && event.description !== 'Fictional parish event. Times are shown in the configured parish timezone.' &&
        <p>{event.description}</p>}
      <div className="ev-family-options">
        <span>{!accepts ? 'Event ended' : waiting ? 'Waitlist open' : left+(left === 1 ? ' seat available' : ' seats available')}</span>
        <div>
          {accepts && plans && available && <Button onClick={() => go('/events/'+event.id+'/register')}>{invitation}</Button>}
          <EventCalendarDownload eventId={event.id}/>
        </div>
      </div>
      <details>
        <summary>{event.type === 'liturgical' ? 'Liturgical' : 'Community'} · {event.visibility === 'private' ? 'Private' : 'Public'} · More details</summary>
        <p>{event.recurrence?.frequency && event.recurrence.frequency !== 'none'
          ? 'Repeats '+event.recurrence.frequency+'. Register for each date separately.' : 'One occurrence.'} Demo clock · {zone.replaceAll('_',' ')}</p>
        <p>{event.occupied} of {event.capacity} seats filled · {event.waitlisted} waitlisted</p>
        {equipment.length > 0 && <p>Equipment · {equipment.map(item => item.name).join(', ')}</p>}
      </details>
    </div>
  </section>
}
