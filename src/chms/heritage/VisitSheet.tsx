import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useChms } from '../api'
import { printableMemorialNames } from '../home/commemorations'
import { useProtectDraft } from '../useProtectDraft'
import { useVisitGate } from './useVisitGate'
import { Button, nameOf } from '../ui'
import type { RemembranceEntry } from './HeritagePage'
import VisitGuide, { visitStops, type VisitProgress } from './VisitGuide'
import { graveLabel, readableDate } from './remembrance'

// Render a separate print tree. No navigation, family details, internal IDs,
// personal contact information, authorization history or staff notes.
function Sheet({ entries }: { entries: RemembranceEntry[] }) {
  const { state, role } = useChms()
  return <div className="rem-paper">
    <p>{state.settings.parishName} · Fictional parish</p>
    <h2 tabIndex={-1}>Clergy visit sheet</h2>
    <p>For parish use · {entries.length === 1 ? '1 name' : entries.length + ' names'} · Grouped by grave location</p>
    <ol>
      {entries.map(({ person, requests, source }) => {
        const register = role === 'priest' && source?.register?.status === 'linked' ? source.register : null
        const scheduled = requests.filter(item => item.status === 'scheduled' && item.scheduleDate)
        return <li key={person.id}>
          <h3>{register?.name ?? nameOf(person)}</h3>
          {register && <p>OM Records · Reposed {readableDate(register.repose)} · Buried {readableDate(register.burial)}</p>}
          <p>{source?.grave ? 'OM Cemetery · ' + graveLabel(source.grave) : source?.placementReview ? 'Placement needs review in OM Cemetery' : 'No confirmed grave available'}</p>
          {scheduled.length ? scheduled.map(item => <p key={item.id}>
            <strong>{printableMemorialNames(item.names) ? item.names.join(', ') : 'Check names with the parish office'}</strong>
            {' · Confirmed memorial · '}{readableDate(item.scheduleDate)}
          </p>)
            : <p>No confirmed memorial date</p>}
        </li>
      })}
    </ol>
  </div>
}

type VisitSheetProps = {
  entries: RemembranceEntry[]
  day?: string
  refreshing: boolean
  error?: string
  recheck: () => void
  onClose: () => void
}

const clearMarks = 'Close the visit sheet and clear the visit marks on this device?'

export function VisitSheet({ entries, day, refreshing, error, recheck, onClose }: VisitSheetProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const [walking,walk] = useState(false)
  const [progress,update] = useState<VisitProgress>({visited:[],covered:false,overview:false})
  const hasMarks = progress.visited.length > 0
  // Marks stay in this sheet, including while names are hidden or rechecked.
  useProtectDraft(hasMarks, false, clearMarks)
  const ordered = [...entries].sort((a, b) => {
    const first = a.source?.grave, second = b.source?.grave
    if (!first || !second) return Number(Boolean(second)) - Number(Boolean(first))
    return graveLabel(first).localeCompare(graveLabel(second), 'en', { numeric: true })
  })
  const stops = visitStops(ordered)
  const cover = useCallback(() => update(current => current.covered ? current : {...current,covered:true}),[])
  const gate = useVisitGate({entries:ordered,day,blocked:refreshing || !!error,cover,recheck})
  const problem = error || gate.issue
  const checking = refreshing || gate.checking || !!problem
  const resume = () => void gate.authorize(() => update(current => ({...current,covered:false})))
  useEffect(() => {
    // During refresh, missing entries are temporary. Reconcile only after a
    // successful source read, and never carry an arrival to a moved marker.
    if (refreshing || error) return
    const keys = new Set(stops.map(stop => stop.key))
    const visited = progress.visited.filter(key => keys.has(key))
    if (visited.length !== progress.visited.length || (progress.current && !keys.has(progress.current))) {
      update({ ...progress, current: undefined, overview: true, changed: true, visited })
    }
  }, [refreshing, error, progress, stops])
  const begin = () => void gate.authorize(() => {
    if (!progress.current && !progress.overview) update({...progress,current:stops[0]?.key})
    walk(true)
  })
  useEffect(() => {
    const dialog = ref.current!
    const opener = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (opener instanceof HTMLElement) opener.focus()
    }
  }, [])
  useEffect(() => {
    const dialog = ref.current
    if (!dialog || (walking && !checking)) return
    dialog.querySelector<HTMLElement>('h2, [role="status"]')?.focus({preventScroll:true})
    dialog.scrollTo(0,0)
  }, [walking, checking, progress.covered, problem])
  const finish = () => {
    if (!hasMarks || window.confirm(clearMarks)) onClose()
  }
  const printing = gate.printing && !walking && !checking && !progress.covered
  return createPortal(<>
    <dialog className="rem-preview" aria-label={walking ? 'Cemetery visit' : 'Clergy visit sheet'} ref={ref}
      data-visit={walking} data-hidden={progress.covered || checking} onCancel={e => {e.preventDefault(); finish()}}>
      {checking ? <div className="visit-covered">
        <p role="status" tabIndex={-1}>{problem || 'Checking the latest parish records…'}</p>
        {problem && <Button onClick={gate.retryCheck}>Check again</Button>}
        <Button tone="quiet" onClick={finish}>Close</Button>
      </div> :
        walking ? <VisitGuide entries={ordered} progress={progress} setProgress={update} resume={resume}
          toSheet={() => void gate.authorize(() => walk(false))} finish={finish}/> :
        progress.covered ? <div className="visit-covered">
          <h2 tabIndex={-1}>Visit sheet hidden</h2>
          <Button onClick={resume}>Show visit sheet</Button>
          <Button tone="quiet" onClick={finish}>Close</Button>
        </div> : <>
          <Sheet entries={ordered}/>
          <div className="rem-print-actions">
            <Button tone="quiet" onClick={finish}>Close</Button>
            {stops.length > 0 && <Button tone="secondary" onClick={begin}>{progress.current || progress.overview ? 'Continue visit' : 'Start visit'}</Button>}
            <Button disabled={!entries.length} onClick={() => void gate.authorize('print')}>Print visit sheet</Button>
          </div>
        </>}
    </dialog>
    <div className="rem-print-only" aria-hidden="true">{printing && <Sheet entries={ordered}/>}</div>
  </>, document.body)
}
