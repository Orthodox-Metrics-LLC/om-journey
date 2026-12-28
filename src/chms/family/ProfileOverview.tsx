import { useState } from 'react'
import { useChms } from '../api'
import { can, DEMO_DATE, type ChmsRow } from '../core'
import { Button, Link, nameOf } from '../ui'
import { displayDay } from './FollowUps'

const label = (text: string) => text.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, char => char.toUpperCase())
type TimelineEntry = { key: string; day: string; title: string; detail: string; href?: string }

function ParishHistory({ person }: { person: ChmsRow }) {
  const { state, context } = useChms()
  const [all, showAll] = useState(false)
  const { memberships, transfers, volunteers, ministries, events, registrations } = state.collections
  const forPerson = (row: ChmsRow) => row.personId === person.id
  const history: TimelineEntry[] = [
    ...memberships.filter(forPerson).map(row => ({
      key: row.id, day: row.effectiveDate, title: row.previousStatus ? 'Membership changed' : 'Parish registration',
      detail: [row.previousStatus, row.status].filter(Boolean).map(label).join(' → '),
    })),
    ...transfers.filter(forPerson).map(row => ({
      key: row.id, day: row.effectiveDate, title: row.direction === 'out' ? 'Transferred to another parish' : 'Returned to the parish',
      detail: [row.parish, label(row.status)].filter(Boolean).join(' · '),
    })),
  ]
  if (can(context, 'ministries.read')) for (const volunteer of volunteers.filter(forPerson)) {
    const ministry = ministries.find(row => row.id === volunteer.ministryId)
    if (ministry && volunteer.joinedDate) history.push({
      key: volunteer.id, day: volunteer.joinedDate, title: nameOf(ministry), detail: volunteer.roleLabel || 'Volunteer', href: '/ministries/' + ministry.id,
    })
  }
  const parishDay = new Intl.DateTimeFormat('en-CA', { timeZone: state.settings.timezone, year: 'numeric', month: '2-digit', day: '2-digit' })
  const upcoming: TimelineEntry[] = []
  if (can(context, 'events.read') && !['deceased', 'transferred'].includes(person.status)) {
    for (const registration of registrations.filter(row => forPerson(row) || row.participantIds?.includes(person.id))) {
      if (!['confirmed', 'waitlisted'].includes(registration.status)) continue
      const event = events.find(row => row.id === registration.eventId && row.status === 'published')
      if (!event || !Number.isFinite(Date.parse(event.start))) continue
      const date = parishDay.format(new Date(event.start))
      if (date >= DEMO_DATE) upcoming.push({
        key: registration.id, day: date, title: nameOf(event), detail: label(registration.status), href: '/events/' + event.id,
      })
    }
  }
  const entries = [...upcoming.sort((a, b) => a.day.localeCompare(b.day)), ...history.sort((a, b) => b.day.localeCompare(a.day))]
  if (!entries.length) return null
  return <section>
    <h3>Parish life</h3>
    <ol className="family-timeline">
      {entries.slice(0, all ? undefined : 5).map(entry => <li key={entry.key}>
        <time dateTime={entry.day}>{displayDay(entry.day)}</time>
        <strong>{entry.href ? <Link href={entry.href}>{entry.title} →</Link> : entry.title}</strong>
        <span>{entry.detail}</span>
      </li>)}
    </ol>
    {entries.length > 5 && <Button tone="quiet" size="sm" onClick={() => showAll(!all)}>{all ? 'Show fewer' : `Show all ${entries.length} entries`}</Button>}
  </section>
}

function ProfileFacts({ title, entries }: { title: string; entries: Array<[string, unknown]> }) {
  const present = entries.filter(([, value]) => value !== '' && value != null)
  if (!present.length) return null
  return <section>
    <h3>{title}</h3>
    <dl className="family-facts">
      {present.map(([field, value]) => <div key={field}><dt>{label(field)}</dt><dd>{typeof value === 'boolean' ? value ? 'Yes' : 'No' : String(value)}</dd></div>)}
    </dl>
  </section>
}

export default function ProfileOverview({ person }: { person: ChmsRow }) {
  const { context } = useChms()
  const full = can(context, 'people.manage') || person.projection === 'family'
  return <div className="family-overview">
    <div>
      <ProfileFacts title="Contact" entries={[['Email', person.email], ['Phone', person.phone], ['Address', person.address]]} />
      <ProfileFacts title="Personal details" entries={[
        ['Ecclesiastical name', person.ecclesiasticalName], ['Baptismal name', person.baptismalName],
        ['Birth date', person.birthDate && displayDay(person.birthDate)], ['Date of repose', person.deceasedDate && displayDay(person.deceasedDate)],
        ['Transfer parish', person.transferParish], ['Tags', person.tags?.join(', ')], ...Object.entries(person.customFields ?? {}),
      ]} />
      {full && <ProfileFacts title="Sharing & consent" entries={[
        ['Show in directory', person.directoryVisible], ['Share contact details', person.directoryVisible && person.directoryContactVisible],
        ['Parish email', person.emailConsent], ['Parish SMS', person.smsConsent],
      ]} />}
      {can(context, 'people.manage') && person.staffNotes && <section><h3>Staff registration notes</h3><p>{person.staffNotes}</p></section>}
      {!full && <p>{person.projection === 'directory' ? 'Only details shared with the parish directory are shown.' : 'This donor view only shows contact details.'}</p>}
    </div>
    {full && <ParishHistory person={person} />}
  </div>
}
