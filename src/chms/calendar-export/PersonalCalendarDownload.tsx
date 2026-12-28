import { useId, useMemo, useState } from 'react'
import { useChms } from '../api'
import { Button, download } from '../ui'
import { calendarEventFile, personalScheduleFile, type CalendarFile } from './calendar'
import './calendar.css'

function DownloadIcon() {
  return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M7 3v4m10-4v4M3 10h18M12 12v6m-3-3 3 3 3-3"/>
    <rect x="3" y="5" width="18" height="16" rx="3"/>
  </svg>
}

function CalendarDownload({ file, personal }: { file: CalendarFile; personal?: boolean }) {
  const { busy } = useChms()
  const help = useId()
  const [message, setMessage] = useState('')
  const hint = personal ? 'Confirmed events and duties only · Local .ics file' : 'Download this date as a local .ics file'
  const save = () => {
    try {
      download(file.filename, file.content, 'text/calendar;charset=utf-8')
      setMessage('Open the .ics file in your calendar app.')
    } catch { setMessage('Download unavailable. Check your browser settings.') }
  }
  const button = <Button tone="secondary" icon={<DownloadIcon />} disabled={busy} title={hint}
    aria-describedby={help} onClick={save}>
    {personal ? <>Download my schedule <span className="chms-count">{file.count}<span className="omj-sr-only">{file.count === 1 ? ' event' : ' events'}</span></span></> : 'Add to calendar'}
  </Button>
  if (personal) return <div className="om-calendar-download">
    {button}<small className="chms-muted" role="status" id={help}>{message || hint}</small>
  </div>
  return <>{button}<span className="omj-sr-only" role="status" id={help}>{message || hint}</span></>
}

export function EventCalendarDownload({ eventId }: { eventId: string }) {
  const { state, context } = useChms()
  const file = useMemo(() => calendarEventFile(state, context, eventId), [state, context, eventId])
  return file && <CalendarDownload file={file} />
}

export function PersonalCalendarDownload() {
  const { state, context } = useChms()
  const file = useMemo(() => personalScheduleFile(state, context), [state, context])
  return file ? <CalendarDownload key={state.revision} file={file} personal /> :
    <small className="chms-muted">No event bookings or accepted duties to download.</small>
}
