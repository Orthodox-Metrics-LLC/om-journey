import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { useChms } from '../api'
import { Button, download } from '../ui'
import { calendarEventFile, memberCalendar, personalScheduleFile, type CalendarFile } from './calendar'
import './calendar.css'

function DownloadIcon() {
  return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M7 3v4m10-4v4M3 10h18M12 12v6m-3-3 3 3 3-3"/>
    <rect x="3" y="5" width="18" height="16" rx="3"/>
  </svg>
}

type Review = {
  file: CalendarFile; revision: number; trigger: HTMLButtonElement; controller: AbortController
}
const changed = 'The calendar changed. Review the latest dates before downloading.'
const saved = 'Open the .ics file in your calendar app.'

// A conditional read can return a new projection. Wait for React to apply it,
// then compare the actual file, including classification, before saving.
function useCalendarDownload(file: CalendarFile | null, resetChoice?: () => void) {
  const { state, context, checkWork, busy } = useChms()
  const path = window.location.pathname
  const pending = useRef<AbortController | null>(null)
  const [checking, wait] = useState(false)
  const [ready, verify] = useState<Review>()
  const [message, explain] = useState('')
  useLayoutEffect(() => {
    function cancel() {
      pending.current?.abort()
      pending.current = null
    }
    function clear() {
      cancel()
      verify(undefined)
      wait(false)
      explain('')
      resetChoice?.()
    }
    const hide = () => { if (document.hidden) clear() }
    clear()
    window.addEventListener('pagehide',clear)
    document.addEventListener('visibilitychange',hide)
    return () => {
      cancel()
      window.removeEventListener('pagehide',clear)
      document.removeEventListener('visibilitychange',hide)
    }
  }, [path, context.actorId, resetChoice])
  useLayoutEffect(() => {
    explain(last => last === saved ? '' : last)
  }, [state.revision])

  async function save(event: MouseEvent<HTMLButtonElement>) {
    if (!file || pending.current || busy || document.hidden) return
    const trigger = event.currentTarget
    const controller = new AbortController()
    pending.current = controller
    explain('')
    wait(true)
    const timer = window.setTimeout(() => controller.abort(),15000)
    try {
      const result = await checkWork(controller.signal)
      if (pending.current !== controller) return
      if (result === 'current' && !controller.signal.aborted) {
        verify({file,revision:state.revision,trigger,controller})
        return
      }
      explain(changed)
    } catch {
      if (pending.current !== controller) return
      explain('We couldn’t verify the calendar. Check your connection and try again.')
    } finally {
      window.clearTimeout(timer)
    }
    pending.current = null
    wait(false)
    resetChoice?.()
  }

  useLayoutEffect(() => {
    if (!ready || pending.current !== ready.controller) return
    pending.current = null
    wait(false)
    verify(undefined)
    if (document.hidden || location.pathname !== path || !ready.trigger.isConnected ||
        ready.trigger.closest('details:not([open])') || document.querySelector('dialog[open]')) return
    if (!file || busy || ready.revision !== state.revision || ready.file.content !== file.content ||
        ready.file.filename !== file.filename) {
      resetChoice?.()
      explain(changed)
      return
    }
    try {
      download(file.filename,file.content,'text/calendar;charset=utf-8')
      explain(saved)
    } catch { explain('Download unavailable. Check your browser settings.') }
  }, [ready, file, state.revision, busy, path, resetChoice])

  return { save, checking, busy, message:checking ? 'Checking the latest calendar…' : message, clear:() => explain('') }
}

function privacy(file: CalendarFile) {
  if (!file.privateCount) return ''
  return file.privateCount + (file.privateCount === 1 ? ' private date.' : ' private dates.') + ' Keep the file personal.'
}

function SingleDownload({file,personal = false}:{file:CalendarFile | null;personal?:boolean}) {
  const {save,busy,checking,message} = useCalendarDownload(file)
  const help = useId()
  if (!file) return personal ? <small className="chms-muted" role="status">
    {message === changed && 'Your schedule changed. '}You have no confirmed bookings or accepted duties to download.
  </small> : null
  const hint = personal ? 'Your confirmed bookings and accepted duties.' : 'Add this date without registering.'
  const warning = privacy(file)
  return <div className={'om-calendar-download' + (personal ? '' : ' om-calendar-single')}>
    <Button tone="secondary" icon={<DownloadIcon />} disabled={busy} aria-disabled={checking || undefined}
      title={hint} aria-describedby={help} onClick={save}>
      {personal ? <>Download my schedule <span className="chms-count">{file.count}<span className="omj-sr-only">{file.count === 1 ? ' event' : ' events'}</span></span></> : 'Add to calendar'}
    </Button>
    <small id={help} role="status" className={personal || message || warning ? 'chms-muted' : 'omj-sr-only'}>
      {message || (personal || !warning ? hint : '')} {warning}
    </small>
  </div>
}

export function EventCalendarDownload({eventId}:{eventId:string}) {
  const {state,context} = useChms()
  const file = useMemo(() => calendarEventFile(state,context,eventId),[state,context,eventId])
  return <SingleDownload key={eventId} file={file}/>
}

export function PersonalCalendarDownload() {
  const {state,context} = useChms()
  const file = useMemo(() => personalScheduleFile(state,context),[state,context])
  return <SingleDownload file={file} personal/>
}

function ParishCalendarOptions() {
  const {state,context} = useChms()
  const [choice,select] = useState<number>()
  const include = choice === state.revision
  const {file,invitations} = useMemo(() => memberCalendar(state,context,include ? 'withInvitations' : 'parish'),[state,context,include])
  const resetChoice = useCallback(() => select(undefined),[])
  const {save,checking,busy,message,clear} = useCalendarDownload(file,resetChoice)
  const help = useId()
  return <div className="om-calendar-options">
    <p>Upcoming public events and your confirmed private dates.</p>
    {!!invitations && <label>
      <input type="checkbox" checked={include} disabled={checking} onChange={event => {
        select(event.target.checked ? state.revision : undefined)
        clear()
      }}/>
      <span>Include {invitations === 1 ? '1 other private invitation' : invitations + ' other private invitations'}
        <small>These dates are tentative. Adding them won’t reserve a place.</small>
      </span>
    </label>}
    <small id={help} aria-live="polite">{file ? <>
      {file.count} {file.count === 1 ? 'date' : 'dates'} · {privacy(file) || 'Public events only.'}
    </> : 'No dates match these choices.'}</small>
    <Button tone="secondary" disabled={busy || !file} aria-disabled={checking || undefined}
      icon={<DownloadIcon/>} aria-describedby={help} onClick={save}>Download all upcoming events</Button>
    <small role="status">{message}</small>
  </div>
}

export function ParishCalendarDownload() {
  const [open,show] = useState(false)
  return <details className="member-export" onToggle={event => show(event.currentTarget.open)}>
    <summary>Download the parish calendar</summary>
    {open && <ParishCalendarOptions/>}
  </details>
}
