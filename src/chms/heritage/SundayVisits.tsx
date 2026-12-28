import { useState } from 'react'
import { useChms } from '../api'
import { Button, Link, nameOf, Notice } from '../ui'
import { graveLabel, readableDate } from './remembrance'
import { scheduledVisits } from './scheduled-visits'
import { useSources } from './useSources'
import { VisitSheet } from './VisitSheet'
import './remembrance.css'
import './sunday-visits.css'

export default function SundayVisits({day}:{day:string}) {
  const {state,context} = useChms()
  const {entries, error, reload, recheck} = useSources()
  const [excluded,exclude] = useState<string[]>([])
  const [preview,show] = useState<string[]>([])
  const {stops,unresolved} = scheduledVisits(state,context,day,entries ?? [])
  const selected = stops.filter(stop => !excluded.includes(stop.key))
  const reviewed = stops.filter(stop => preview.includes(stop.key))
  // If a service or placement changed after review, do not silently swap in
  // another person or issue an incomplete visit sheet.
  const changed = entries && preview.length !== reviewed.length
  return <div className="sunday-visits">
    <h3>OM Cemetery · {readableDate(day)}</h3>
    {error ? <Notice tone="warning" action={<Button tone="quiet" onClick={reload}>Refresh</Button>}>{error}</Notice> :
      !entries ? <p role="status">Checking confirmed services and locations…</p> : <>
        {stops.length > 0 && <p>Review the confirmed stops to include in this visit.</p>}
        {stops.map(stop => <label key={stop.key}>
          <input type="checkbox" checked={!excluded.includes(stop.key)}
            onChange={event => exclude(event.target.checked ? excluded.filter(key => key !== stop.key) : [...excluded,stop.key])}/>
          <span>{nameOf(stop.person)}<small>{graveLabel(stop.source.grave!)}</small></span>
        </label>)}
        {unresolved.length > 0 && <div className="sv-follow-up">
          <h3>Needs review · {unresolved.length}</h3>
          <p>These requests stay off the visit sheet.</p>
          {unresolved.map(({request,reason}) => <Link key={request.id} href={'/orthodox/' + request.id}>
            <span>{request.names?.join(', ') || 'Memorial'}<small>{reason} →</small></span>
          </Link>)}
        </div>}
        {!unresolved.length && !stops.length && <p>No confirmed memorials for this date.</p>}
        {stops.length > 0 && <Button disabled={!selected.length} onClick={() => {
          show(selected.map(stop => stop.key))
          recheck()
        }}>Preview {selected.length} {selected.length === 1 ? 'stop' : 'stops'}</Button>}
      </>}
    {preview.length > 0 && <VisitSheet day={day} entries={reviewed.map(stop => ({...stop,dates:[]}))}
      refreshing={!entries || !!changed} error={changed ? 'The visit list changed. Close this sheet and review the confirmed stops again.' : error}
      recheck={recheck} onClose={() => show([])}/>}
  </div>
}
