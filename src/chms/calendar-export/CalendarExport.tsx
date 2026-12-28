import { useEffect, useId, useRef, useState } from 'react'
import { useChms } from '../api'
import type { ChmsRow } from '../core'
import { eventsCsv } from '../modules/events'
import { Button, download, Notice } from '../ui'
import { visibleCalendarFile } from './calendar'

type Format = 'ics' | 'csv'
type Task = { format:Format; signature:string; checked:boolean }

export default function CalendarExport({heading,events,filtered,close}:{
  heading:string; events:ChmsRow[]; filtered:boolean; close:()=>void
}) {
  const {state,context,busy,refresh} = useChms()
  const current = useRef<HTMLDialogElement>(null)
  const previous = useRef<typeof state|null>(null)
  const [scope,change] = useState<'view'|'all'>('view')
  const [privateDates,include] = useState(false)
  const [drafts,includeDrafts] = useState(false)
  const [job,request] = useState<Task>()
  const [error,problem] = useState('')
  const [saved,success] = useState('')
  const title = useId()
  const inScope = (scope === 'view' ? events : state.collections.events)
    .filter(row => row.tenantId === context.tenantId && ['published','draft'].includes(row.status))
  const privateCount = inScope.filter(event => event.visibility === 'private').length
  const draftCount = inScope.filter(event => event.status === 'draft').length
  const selected = inScope.filter(row => (row.visibility === 'public' || privateDates && row.visibility === 'private') &&
    (row.status === 'published' || drafts))
  const file = visibleCalendarFile(state,context,selected.map(row => row.id))
  const csv = eventsCsv(selected)
  const signature = JSON.stringify([context.role,context.tenantId,scope,privateDates,drafts,csv,file?.content])
  function clear() { success(''); problem('') }
  function choose(next:'view'|'all') {
    change(next)
    include(false)
    includeDrafts(false)
    clear()
  }
  useEffect(() => {
    const dialog = current.current!
    const before = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (before instanceof HTMLElement && before.isConnected) before.focus({preventScroll:true})
    }
  },[])
  async function prepare(format:Format) {
    if (busy || job || previous.current) return
    clear()
    previous.current = state
    request({format,signature,checked:false})
    try {
      await refresh()
      request({format,signature,checked:true})
    } catch {
      previous.current = null
      request(undefined)
      problem('Could not verify the calendar. Reconnect and try again.')
    }
  }
  useEffect(() => {
    if (!job?.checked || !previous.current) return
    const confirmed = previous.current !== state && signature === job.signature
    previous.current = null
    request(undefined)
    if (!confirmed) {
      include(false)
      includeDrafts(false)
      problem('The calendar changed. Check your selection and try again.')
      return
    }
    try {
      if (job.format === 'ics' && file) {
        download(scope === 'all' ? 'parish-events.ics' : file.filename,file.content,'text/calendar;charset=utf-8')
        success('Open the .ics file in your calendar app.')
      } else if (job.format === 'csv' && selected.length) {
        download('parish-events.csv',csv)
        success('The event list is ready in your downloads.')
      }
    } catch { problem('Download unavailable. Check your browser settings.') }
  },[state,signature,job,file,csv,selected.length])

  return <dialog ref={current} aria-labelledby={title} className="ev-export" onCancel={event => {event.preventDefault();close()}}>
    <header>
      <h2 id={title}>Export calendar</h2>
      <button type="button" aria-label="Close export" onClick={close}>×</button>
    </header>
    <fieldset disabled={busy || !!job}>
      <legend>Which dates?</legend>
      <label>
        <input type="radio" name="dates" checked={scope === 'view'} onChange={() => choose('view')}/>
        <span><b>Current view</b><small>{heading}{filtered && ' · Filtered'}</small></span>
      </label>
      <label>
        <input type="radio" name="dates" checked={scope === 'all'} onChange={() => choose('all')}/>
        <span><b>All dates</b><small>Ignores the selected period and filters</small></span>
      </label>
      {privateCount > 0 && <label><input type="checkbox" checked={privateDates} onChange={event => {include(event.target.checked);clear()}}/>
        <span><b>Include private invitations</b><small>Keep this file private. Anyone with the file can read these events.</small></span>
      </label>}
      {draftCount > 0 && <label><input type="checkbox" checked={drafts} onChange={event => {includeDrafts(event.target.checked);clear()}}/>
        <span>Include drafts in the CSV</span>
      </label>}
    </fieldset>
    <div aria-live="polite" className="ev-export-result">
      {error ? <Notice tone="warning">{error}</Notice> : saved || (job ? 'Checking the latest calendar…' :
        !selected.length ? 'No dates match these choices.' : 'Calendar files include published events. Neither file includes guest names.')}
    </div>
    <footer>
      <Button disabled={!file || busy || !!job} busy={job?.format === 'ics'} onClick={() => void prepare('ics')}>
        Calendar (.ics) · {file?.count ?? 0}
      </Button>
      <Button tone="secondary" disabled={!selected.length || busy || !!job} busy={job?.format === 'csv'} onClick={() => void prepare('csv')}>
        Event list (.csv) · {selected.length}
      </Button>
    </footer>
  </dialog>
}
