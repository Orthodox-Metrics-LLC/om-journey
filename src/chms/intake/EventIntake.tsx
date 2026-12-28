import { formatParishDate } from '../../domain/dates'
import { useChms } from '../api'
import { can, DEMO_NOW, type ChmsRow } from '../core'
import { requestMember } from '../modules/member-scope'
import { registrationCandidates, reviewParty } from '../modules/registration'
import { Button, nameOf, Notice, PersonName, usd } from '../ui'

interface Props {
  record: ChmsRow
  matches: ChmsRow[]
  blocked: boolean
  others: string[]
  choose: (ids: string[]) => void
  register: (payload: Record<string,unknown>) => void
}

// Intake records one named applicant and a headcount. Never infer the rest
// of the party from household order or from a previously selected family.
export default function EventIntake({ record, matches, blocked, others, choose, register }: Props) {
  const { context, state, busy } = useChms()
  const { eventId, attendees: count } = record.data
  const { personId: primary, householdId } = record
  const { events, people, households, registrations } = state.collections
  const event = events.find(row => row.tenantId === context.tenantId && row.id === eventId)
  if (!event) return <Notice>Check this event with the parish office before registering.</Notice>
  const home = households.find(row => row.tenantId === context.tenantId && row.id === householdId)
  const eligible = registrationCandidates(people,context,false,event).filter(row => requestMember(row,home))
  const { person, family, enrolled, payload } = reviewParty(eventId, { primary, others }, eligible, home ? [home] : [], registrations)
  function guestName(row: ChmsRow) {
    const name = nameOf(row)
    return eligible.some(other => other.id !== row.id && nameOf(other) === name) ? name + ' · ' + row.id : name
  }
  const when = formatParishDate(event.start,state.settings.timezone)
  const full = event.waitlisted > 0 || event.capacity - event.occupied < count
  const summary = <><strong>{event.title}</strong><small>{when} · {count} {count === 1 ? 'seat' : 'seats'}</small></>
  if (matches.length) return <div className="iq-party">
    {summary}
    {matches.map(booking => <p key={booking.id}>
      <strong>{booking.id} · {booking.status}</strong><br/>
      {(booking.participantIds ?? [booking.personId]).map((id:string) => {
        const member = eligible.find(row => row.id === id)
        return member ? guestName(member) : 'Protected parish identity'
      }).join(', ')}
    </p>)}
  </div>
  if (event.status !== 'published' || event.registrationOpen === false || event.end <= DEMO_NOW)
    return <Notice>Registration is closed for this event. Review the request with the family.</Notice>
  if (enrolled.has(primary))
    return <Notice>The applicant already has a booking. Review the event roster before registering anyone else.</Notice>
  if (count > 1 && !home)
    return <Notice>Ask the parish office to confirm the named attendees from the household roster.</Notice>
  // Roles with no household projection can still fulfill the one named
  // applicant. The server verifies the request and membership at booking.
  const single = count === 1 && !can(context,'people.read') && !home
  const party = single ? { eventId, personId:primary, householdId:'', count:1, participantIds:[primary] } : payload
  if (!person && !single)
    return <Notice>Check the applicant’s current household with the parish office before registering.</Notice>
  const short = count > 1 && family.filter(row => !enrolled.has(row.id)).length < count - 1
  return <form className="iq-party" onSubmit={event => {
    event.preventDefault()
    if (!blocked && !busy && party && party.count === count) register(party)
  }}>
    {summary}
    <p>First attendee · <strong>{person ? guestName(person) : <PersonName id={primary}/>}</strong></p>
    <fieldset disabled={busy || blocked}>
      {count > 1 && <>
        <legend>Who else is coming?</legend>
        <small>Check the names with the family. The form only specified a total.</small>
        {family.map(member => {
          const selected = others.includes(member.id)
          const booked = enrolled.has(member.id)
          return <label key={member.id}>
            <input type="checkbox" checked={selected} disabled={booked || (!selected && others.length >= count - 1)}
              onChange={event => choose(event.target.checked ? [...others,member.id] : others.filter(id => id !== member.id))}/>
            <span>{guestName(member)}{booked && ' · Already registered'}</span>
          </label>
        })}
        {!party && <Notice tone="warning">A choice is no longer available.
          <Button tone="quiet" onClick={() => choose([])}>Choose attendees again</Button>
        </Notice>}
        {short && <Notice>There aren’t enough eligible attendees here. Review the roster with the family.</Notice>}
      </>}
      <p role="status" aria-atomic="true">
        {count > 1 && (party?.count ?? 1) + ' of ' + count + ' selected'}
        {party?.count === count && <>
          {count > 1 && ' · '}{full ? 'Waitlist only' : event.feeCents ? usd(event.feeCents * count) + ' total · Simulation' : 'Free'}
        </>}
      </p>
      <Button type="submit" busy={busy} disabled={!party || party.count !== count}>
        {full ? 'Join event waitlist' : count === 1 ? 'Register this attendee' : 'Register selected attendees'}
      </Button>
    </fieldset>
  </form>
}
