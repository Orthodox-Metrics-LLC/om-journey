import { useId, useState, type ReactNode } from 'react'
import { useChms } from '../api'
import { ChmsIcon } from '../ChmsApp'
import { type ChmsRow, usd } from '../core'
import { useReferenceAccess } from '../heritage/useReferenceAccess'
import { ReferenceCheck, ReferenceDisclosure } from '../heritage/ReferenceDisclosure'
import { useSources } from '../heritage/useSources'
import { graveLabel } from '../heritage/remembrance'
import { human } from '../home/day'
import { exactSum } from '../management-report'
import { Button, Link, StatusBadge } from '../ui'
import type { Activity, ProfileLinks } from './connections'
import { displayDay } from './FollowUps'
import './profile-connections.css'

function Memorial({ person }: { person: ChmsRow }) {
  const { entries, error, reload } = useSources()
  const matches = entries?.filter(entry => entry.personId === person.id)
  const grave = matches?.length === 1 ? matches[0].grave : null
  const placement = grave?.section && grave.row && (grave.plot || grave.grave) ? grave : null
  return <div className="rem-profile">
    <Link href={'/remembrance/' + person.id}>
      <ChmsIcon name="candle"/>
      <span><strong>Remembrance</strong>
        {placement ? <>OM Cemetery · {graveLabel(placement)} · Sample</> :
          error ? 'Placement unavailable' : entries ? 'No confirmed grave location' : 'Checking OM Cemetery…'}
      </span>
      <strong>Prepare a memorial →</strong>
    </Link>
    {error && <div role="status">{error} <Button size="sm" tone="quiet" onClick={() => void reload()}>Refresh records</Button></div>}
  </div>
}

function Disclosure({ icon, title, summary, children }: {
  icon: string; title: string; summary: string; children: ReactNode
}) {
  const id = useId()
  const [open, toggle] = useState(false)
  return <div className="profile-disclosure">
    <button type="button" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => toggle(!open)}>
      <ChmsIcon name={icon}/>
      <span><strong>{title}</strong><small>{summary}</small></span>
      <ChmsIcon name="next"/>
    </button>
    {open && <div id={id}>{children}</div>}
  </div>
}

function Records({ person, links }: { person: ChmsRow; links: ProfileLinks }) {
  const { references, priest } = links
  const access = useReferenceAccess()
  if (access.listStatus !== 'ready') return <ReferenceCheck access={access}/>
  return <div className="profile-records">
    <div className="profile-record-heading"><ChmsIcon name="book"/><strong>OM Records</strong>
      <Link href={'/orthodox/references/' + person.id}>{priest ? 'Manage or revoke references' : 'Open shared references'} →</Link>
      {access.listChanged && <p role="status">Parish details changed. Review the current shared records and try again.</p>}
    </div>
    <ul>{references.map(row => <li key={row.id}>
      <span>{human(row.type)}<small>{row.visibleToFamily ? 'Household sharing authorized' : 'Priest only'}</small></span>
      <ReferenceDisclosure row={row} access={access} description={human(row.type)}/>
    </li>)}</ul>
  </div>
}

function Activities({ rows }: { rows: Activity[] }) {
  const [all, show] = useState(false)
  return <>
    <ul>{rows.slice(0, all ? undefined : 4).map(row => <li key={row.href}>
      <Link href={row.href}>
        <span><strong>{row.title}</strong><small>{row.detail}{row.date && ' · ' + displayDay(row.date)}</small></span>
        <StatusBadge value={row.status} size="sm"/>
        <ChmsIcon name="next"/>
      </Link>
    </li>)}</ul>
    {rows.length > 4 && <Button size="sm" tone="quiet" onClick={() => show(!all)}>{all ? 'Show fewer' : 'Show all ' + rows.length}</Button>}
  </>
}

function Giving({ gifts }: { gifts: ChmsRow[] }) {
  const posted = gifts.filter(row => row.status === 'posted')
  return <>
    <p>{usd(exactSum(posted.map(row => row.amountCents)))} posted · Individual gifts only</p>
    <Activities rows={gifts.map(row => ({
      title: usd(row.amountCents), href: '/stewardship/receipts/' + encodeURIComponent(row.id),
      date: row.date, detail: 'Gift', status: row.status,
    }))}/>
  </>
}

export default function ProfileConnections({ person, links }: { person: ChmsRow; links: ProfileLinks }) {
  const { departed, references, requests, service, bookings, gifts } = links
  const next = requests[0]
  return <section className="profile-connections" aria-label="Connections">
    <h2>Connections</h2>
    {departed && <Memorial person={person}/>}
    {references.length > 0 && <Records person={person} links={links}/>}
    <div className="profile-activities">
      {next && <Disclosure icon="cross" title="Parish requests"
        summary={[human(next.status), next.date && next.detail + ' ' + displayDay(next.date), requests.length > 1 && '+' + (requests.length - 1) + ' more'].filter(Boolean).join(' · ')}>
        <Activities rows={requests}/>
      </Disclosure>}
      {service.length > 0 && <Disclosure icon="ministries" title="Ministries & service" summary="Teams and assignments">
        <Activities rows={service}/>
      </Disclosure>}
      {bookings.length > 0 && <Disclosure icon="calendar" title="Events" summary={bookings.length + (bookings.length === 1 ? ' registration' : ' registrations')}>
        <Activities rows={bookings}/>
      </Disclosure>}
      {gifts.length > 0 && <Disclosure icon="giving" title="Stewardship" summary="Show private giving details">
        <Giving gifts={gifts}/>
      </Disclosure>}
    </div>
  </section>
}
