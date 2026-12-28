import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useChms } from '../api'
import { Button, nameOf } from '../ui'
import type { RemembranceEntry } from './HeritagePage'
import { graveLabel, readableDate } from './remembrance'

// Render a separate print tree. No navigation, family details, internal IDs,
// personal contact information, authorization history or staff notes.
function Sheet({ entries }: { entries: RemembranceEntry[] }) {
  const { state, role } = useChms()
  const ordered = [...entries].sort((a, b) => {
    const first = a.source?.grave, second = b.source?.grave
    if (!first || !second) return Number(Boolean(second)) - Number(Boolean(first))
    return graveLabel(first).localeCompare(graveLabel(second), 'en', { numeric: true })
  })
  return <div className="rem-paper">
    <p>{state.settings.parishName} · Fictional parish</p>
    <h2>Clergy visit sheet</h2>
    <p>For parish use · {entries.length === 1 ? '1 name' : entries.length + ' names'} · Grouped by grave location</p>
    <ol>
      {ordered.map(({ person, requests, source }) => {
        const register = role === 'priest' && source?.register?.status === 'linked' ? source.register : null
        const scheduled = requests.filter(item => item.status === 'scheduled' && item.scheduleDate)
        return <li key={person.id}>
          <h3>{register?.name ?? nameOf(person)}</h3>
          {register && <p>OM Records · Reposed {readableDate(register.repose)} · Buried {readableDate(register.burial)}</p>}
          <p>{source?.grave ? 'OM Cemetery · ' + graveLabel(source.grave) : 'No confirmed grave available'}</p>
          {scheduled.length ? scheduled.map(item => <p key={item.id}><strong>{item.names.join(', ')}</strong> · Confirmed memorial · {readableDate(item.scheduleDate)}</p>)
            : <p>No confirmed memorial date</p>}
        </li>
      })}
    </ol>
  </div>
}

export function VisitSheet({ entries, onClose }: { entries: RemembranceEntry[]; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    const opener = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (opener instanceof HTMLElement) opener.focus()
    }
  }, [])
  return createPortal(<>
    <dialog className="rem-preview" aria-label="Clergy visit sheet" ref={ref} onCancel={onClose}>
      <Sheet entries={entries}/>
      <div className="rem-print-actions">
        <Button tone="secondary" onClick={onClose}>Close</Button>
        <Button disabled={!entries.length} onClick={() => window.print()}>Print visit sheet</Button>
      </div>
    </dialog>
    <div className="rem-print-only" aria-hidden="true"><Sheet entries={entries}/></div>
  </>, document.body)
}
