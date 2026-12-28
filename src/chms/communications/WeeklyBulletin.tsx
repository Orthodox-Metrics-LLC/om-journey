import { useEffect, useMemo, useRef, useState } from 'react'
import { useChms } from '../api'
import { ChmsIcon } from '../ChmsApp'
import { Button, Field, Link, Notice, Panel, go } from '../ui'
import { comingSunday } from '../home/day'
import { dayText, shiftDay } from '../modules/event-calendar'
import { useUnsaved } from './actions'
import { issueContent, weekListings, weekPath } from './week'
import WeekSheet from './WeekSheet'
import './week.css'

type Job = { task: 'compose' | 'print'; signature: string; ready: boolean }
type Props = { sunday: string; write: (message: { title: string; body: string }) => void }

export default function WeeklyBulletin({ sunday, write }: Props) {
  const { state, context, refresh, busy } = useChms()
  const listings = useMemo(() => weekListings(state, context, sunday), [state, context, sunday])
  const [selection, choose] = useState(() => new Set(listings.map(row => row.id)))
  const [copy, edit] = useState({ welcome: '', notice: '' })
  const [preview, show] = useState(false)
  const [dirty, change] = useState(false)
  const [job, check] = useState<Job>()
  const [error, warn] = useState('')
  const pending = useRef(false)
  const previous = useRef<typeof state | null>(null)
  const { parishName, timezone } = state.settings
  const included = listings.filter(row => selection.has(row.id))
  const issue = issueContent(sunday, included, copy)
  const signature = JSON.stringify([parishName, timezone, listings])
  const printing = job?.ready && job.task === 'print' && job.signature === signature && previous.current !== state
  const transferring = job?.ready && job.task === 'compose' && job.signature === signature && previous.current !== state
  const locked = !!job || busy
  const first = comingSunday()
  const move = (days: number) => go(weekPath(shiftDay(sunday, days)))
  const long = issue.body.length > 12000

  useUnsaved(dirty && !transferring, !!job && !transferring)
  function finish() {
    previous.current = null
    pending.current = false
    check(undefined)
  }
  async function begin(task: Job['task']) {
    if (!issue.body || locked || pending.current) return
    pending.current = true
    previous.current = state
    warn('')
    check({ task, signature, ready: false })
    try {
      await refresh()
      check({ task, signature, ready: true })
    } catch {
      finish()
      warn('Could not check the calendar. Your choices are here. Reconnect and try again.')
    }
  }
  useEffect(() => {
    if (!job?.ready) return
    if (job.signature !== signature || previous.current === state) {
      finish()
      warn('The public calendar changed or could not be verified. Review this week and try again.')
      return
    }
    if (job.task === 'compose') {
      finish()
      write({ title: issue.title, body: issue.body })
      return
    }
    const done = () => finish()
    window.addEventListener('afterprint', done)
    const frame = requestAnimationFrame(() => window.print())
    // Some webviews suppress the dialog and never fire afterprint.
    const timeout = window.setTimeout(done, 60_000)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(timeout)
      window.removeEventListener('afterprint', done)
    }
  }, [job, signature, state, write, issue.title, issue.body])

  return <div className="communications-desk week-desk" data-print={printing || undefined} data-preview={preview}>
    <header className="week-tools">
      <Link href={'/parish/sunday/' + sunday}>← Sunday preparation</Link>
      <h1>Parish bulletin</h1>
      <p>Choose the public dates for this week. Print a handout or open a draft for review.</p>
    </header>
    <div className="week-switch" role="group" aria-label="Bulletin view">
      <Button tone={preview ? 'quiet' : 'primary'} aria-pressed={!preview} onClick={() => show(false)}>Edit bulletin</Button>
      <Button tone={preview ? 'primary' : 'quiet'} aria-pressed={preview} onClick={() => show(true)}>Preview handout</Button>
    </div>
    <div className="week-layout">
      <div className="week-editor">
        <Panel title="Select a week">
          <div className="week-nav">
            <Button tone="secondary" aria-label="Previous Sunday" disabled={locked || sunday === first} onClick={() => move(-7)}>←</Button>
            <strong>{issue.date}</strong>
            <Button tone="secondary" aria-label="Next Sunday" disabled={locked || sunday >= shiftDay(first, 364)} onClick={() => move(7)}>→</Button>
          </div>
          <fieldset disabled={locked} className="week-options">
            <legend>Public calendar</legend>
            <p aria-live="polite">{listings.length ? included.length + ' of ' + listings.length + ' events selected' : 'No public events for this week. You can still write a note.'}</p>
            {listings.map(item => <label key={item.id}>
              <input type="checkbox" checked={selection.has(item.id)} onChange={event => {
                const next = new Set(selection)
                if (event.target.checked) next.add(item.id)
                else next.delete(item.id)
                choose(next)
                change(true)
              }}/>
              <span><strong>{item.title}</strong><small>{dayText(item.day, {weekday:'short', month:'short', day:'numeric'})} · {item.time}</small></span>
            </label>)}
          </fieldset>
        </Panel>
        <Panel title="From the parish">
          <p>Only add text approved for everyone. Leave names and private requests out.</p>
          <Field label="Welcome" kind="textarea" rows={2} maxLength={360} disabled={locked} value={copy.welcome}
            placeholder="A few words for this week…" onChange={e => { edit({ ...copy, welcome: e.target.value }); change(true) }}/>
          <Field label="Parish news" kind="textarea" rows={3} maxLength={900} disabled={locked} value={copy.notice}
            placeholder="Reminders, announcements or how to help…" onChange={e => { edit({ ...copy, notice: e.target.value }); change(true) }}/>
        </Panel>
      </div>
      <div className="week-sheet"><WeekSheet issue={issue} parish={parishName} zone={timezone}/></div>
      <div className="week-output">
        {error && <Notice tone="warning" onDismiss={() => warn('')}>{error}</Notice>}
        {long && <Notice tone="warning">This bulletin is too long for a message. Choose fewer events to continue to a draft.</Notice>}
        <div>
          <Button tone="secondary" icon={<ChmsIcon name="print"/>} disabled={!issue.body || locked} onClick={() => void begin('print')}>Print handout</Button>
          <Button disabled={!issue.body || locked || long} onClick={() => void begin('compose')}>Review as message</Button>
        </div>
        <p role="status">{job && !job.ready ? 'Checking the latest public calendar…' :
          'A message copies these dates as text. Review it before saving. Nothing is sent.'}</p>
      </div>
    </div>
    <p className="week-print-help">Choose Print handout to check this week’s calendar before printing.</p>
  </div>
}
