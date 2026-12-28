import { useEffect, useId, useRef, useState } from 'react'
import { useChms } from '../api'
import { can, type ChmsRow } from '../core'
import { Button } from '../ui'
import { displayDay } from './FollowUps'
import type { ProfileContact } from './profile-details'

const label = (text: string) => text.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, char => char.toUpperCase())
type TimelineEntry = { key: string; day: string; title: string; detail: string }

function ParishHistory({ person }: { person: ChmsRow }) {
  const { state } = useChms()
  const [all, showAll] = useState(false)
  const { memberships, transfers } = state.collections
  const forPerson = (row: ChmsRow) => row.tenantId === state.tenantId && row.personId === person.id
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
  const entries = history.sort((a, b) => b.day.localeCompare(a.day))
  if (!entries.length) return null
  return <section>
    <h3>Parish life</h3>
    <ol className="family-timeline">
      {entries.slice(0, all ? undefined : 5).map(entry => <li key={entry.key}>
        <time dateTime={entry.day}>{displayDay(entry.day)}</time>
        <strong>{entry.title}</strong>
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

function CopyContact({ label, value }: ProfileContact) {
  const [feedback, setFeedback] = useState<'copied' | 'selected' | 'manual' | ''>('')
  const text = useRef<HTMLSpanElement>(null)
  const id = useId()
  const copied = feedback === 'copied'
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setFeedback(''), 2300)
    return () => window.clearTimeout(timer)
  }, [copied])
  async function copy(button: HTMLButtonElement) {
    try {
      await navigator.clipboard.writeText(value)
      setFeedback('copied')
    } catch {
      // Embedded browsers may disallow clipboard writes. Select just the value
      // for a keyboard or native copy action, never a label or another contact.
      const node = text.current
      if (!node?.isConnected || (document.activeElement !== button && document.activeElement !== document.body)) return
      const selection = window.getSelection()
      if (selection) {
        node.focus({ preventScroll: true })
        const range = document.createRange()
        range.selectNodeContents(node)
        selection.removeAllRanges()
        selection.addRange(range)
      }
      setFeedback(selection?.toString() === value ? 'selected' : 'manual')
    }
  }
  return <div className="family-contact-item">
    <div><span className="family-contact-label">{label}</span>
      <span ref={text} id={id} tabIndex={-1} onCopy={() => setFeedback('')} onBlur={() => setFeedback('')}>{value}</span>
    </div>
    <button type="button" className="family-copy" aria-label={(copied ? 'Copied ' : 'Copy ') + label.toLowerCase()}
      aria-describedby={id} onClick={event => void copy(event.currentTarget)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {copied ? <path d="m4 12 5 5L20 6"/> : <><rect x="8" y="8" width="13" height="13" rx="2.5"/><path d="M15 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2"/></>}
      </svg>
      {copied ? 'Copied' : 'Copy'}
    </button>
    <span role="status" className={copied || !feedback ? 'omj-sr-only' : 'family-copy-help'}>
      {copied && label + ' copied.'}
      {feedback === 'selected' && label + ' selected. Use Copy on your device.'}
      {feedback === 'manual' && 'Select the ' + label.toLowerCase() + ' and use Copy on your device.'}
    </span>
  </div>
}

export function ContactShortcuts({ contacts }: { contacts: ProfileContact[] }) {
  if (!contacts.length) return null
  return <div className="family-contact-shortcuts" role="group" aria-label="Contact shortcuts">
    {contacts.map(contact => <CopyContact key={contact.label + contact.value} {...contact} />)}
  </div>
}

export default function ProfileOverview({ person, contacts }: { person: ChmsRow; contacts: ProfileContact[] }) {
  const { context } = useChms()
  const full = can(context, 'people.manage') || person.projection === 'family'
  const onFile: Array<[string, unknown]> = [['Email', person.email], ['Phone', person.phone], ['Address', person.address]]
  return <div className="family-overview">
    <div>
      {person.status !== 'deceased' && <ProfileFacts title="Contact" entries={onFile.filter(([label]) => !contacts.some(item => item.label === label))} />}
      <ProfileFacts title="Personal details" entries={[
        ['Ecclesiastical name', person.ecclesiasticalName], ['Baptismal name', person.baptismalName],
        ['Birth date', person.birthDate && displayDay(person.birthDate)], ['Date of repose', person.deceasedDate && displayDay(person.deceasedDate)],
        ['Transfer parish', person.transferParish], ['Tags', person.tags?.join(', ')], ...Object.entries(person.customFields ?? {}),
      ]} />
      {full && person.status !== 'deceased' && <ProfileFacts title="Sharing & consent" entries={[
        ['Show in directory', person.directoryVisible], ['Share contact details', person.directoryVisible && person.directoryContactVisible],
        ['Parish email', person.emailConsent], ['Parish SMS', person.smsConsent],
      ]} />}
      {can(context, 'people.manage') && person.staffNotes && <section><h3>Staff registration notes</h3><p>{person.staffNotes}</p></section>}
      {!full && <p>{person.projection === 'directory' ? 'Only details shared with the parish directory are shown.' : 'Only the contact details available to your role are shown here.'}</p>}
    </div>
    {full && <ParishHistory person={person} />}
  </div>
}
