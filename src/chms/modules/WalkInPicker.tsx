import { useMemo, useRef, useState } from 'react'
import type { ChmsRow } from '../core'
import { familyIndex, familyQuery, familySearch } from '../family/welcome'
import { Button, Field, nameOf } from '../ui'

export type WalkIn = {
  contact: string
  onWelcome: () => void
  onBooked: (booking: string) => void
}

// Office staff only. Search the authorized projection. A family name or shared
// phone helps locate a guest, but neither is evidence that two people match.
export default function WalkInPicker({ flow, people, households, registrations, person, choose }: {
  flow: WalkIn; people: ChmsRow[]; households: ChmsRow[]; registrations: ChmsRow[]
  person?: ChmsRow; choose: (id: string) => void
}) {
  const [query, setQuery] = useState(() => !person && flow.contact ? flow.contact : '')
  const picker = useRef<HTMLDivElement>(null)
  const index = useMemo(() => {
    const homes = new Map(households.filter(h => h.status === 'active').map(h => [h.id, h]))
    const bookings = new Map<string, string>()
    for (const r of registrations) {
      if (r.status === 'cancelled' || r.requiresParticipantReview) continue
      for (const id of r.participantIds ?? [r.personId]) bookings.set(id, r.id)
    }
    return people.map(p => {
      const home = homes.get(p.householdId)
      const household = home?.memberIds?.includes(p.id) ? nameOf(home) : ''
      const search = familyIndex([p.id, nameOf(p), p.ecclesiasticalName, p.phone, household])
      return { id: p.id, name: nameOf(p), household, booking: bookings.get(p.id), search }
    })
  }, [people, households, registrations])
  const ready = familySearch(query).length >= 2
  const match = familyQuery(query)
  const results = ready ? index.filter(row => match(row.search)) : []
  const select = (id: string) => {
    choose(id)
    requestAnimationFrame(() => picker.current?.querySelector<HTMLElement>(id ? 'button' : 'input')?.focus())
  }
  return <div className="ev-picker" ref={picker}>
    {person ? <div className="ev-picked">
      <div><span>First attendee</span><strong>{nameOf(person)}</strong></div>
      <Button size="sm" tone="secondary" onClick={() => select('')}>Change person</Button>
    </div> : <>
      <Field label="Find a guest or family" type="search" placeholder="Name, phone or member ID"
        value={query} onChange={e => setQuery(e.target.value)} />
      <span className="chms-muted" role="status">{!ready ? 'Type at least two characters.' : !results.length
        ? 'No matches. Try another spelling or welcome a new family.' : results.length > 6
          ? `Showing 6 of ${results.length} matches. Type more to narrow the list.`
          : `${results.length} ${results.length === 1 ? 'match' : 'matches'}`}</span>
      {results.slice(0, 6).map(row => <button key={row.id} type="button" className="ev-pick-row"
        onClick={() => row.booking ? flow.onBooked(row.booking) : select(row.id)}>
        <span><strong>{row.name}</strong><small>{row.household ? row.household + ' · ' : ''}{row.id}</small></span>
        <span>{row.booking ? 'View booking' : 'Choose'} <span aria-hidden="true">→</span></span>
      </button>)}
      <div className="ev-picker-new">
        <div className="ev-first-visit">
          <svg viewBox="0 0 64 72" width="54" height="61" aria-hidden="true" fill="none" stroke="currentColor"
            strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 66h56M8 61h48M13 56V29a19 19 0 1 1 38 0v27" />
            <path d="M18 56V29a14 14 0 1 1 28 0v27Z" fill="currentColor" fillOpacity=".08"/>
            <path d="M18 29h28M32 16v13m-10-9 10 9 10-9M18 29l10 6v21m18-27-10 6v21" />
            <path d="M32 3v3M13 6l3 4M2 17l5 2M51 6l-3 4m14 7-5 2" />
            <path d="M24 43v2m16-2v2M9 57h46" strokeWidth="2"/>
          </svg>
          <div><strong>First visit?</strong><p>Start with a name. You can add relatives together.</p></div>
        </div>
        <Button tone="secondary" onClick={flow.onWelcome}>Welcome a new family</Button>
      </div>
    </>}
  </div>
}
