import { useEffect, useRef, useState } from 'react'
import { formatParishDate } from '../../domain/dates'
import { useChms } from '../api'
import { DEMO_NOW, type ChmsRow } from '../core'
import { Button, Field, Link, Notice, Panel } from '../ui'
import { parishInput, parishInstant } from '../modules/event-calendar'
import { useAction, useAudience, useUnsaved } from './actions'
import { audienceOf, audienceOptions, changeChannel, channelOptions, publicDates, references, startDraft, type Draft, type Start } from './desk'
import { Letter, Reach, Review } from './Review'
import { canPrepareWeek, weekPath } from './week'

function CalendarInsert({ body, append }: { body: string; append: (text: string) => void }) {
  const { state } = useChms()
  const dates = publicDates(state)
  const [id, choose] = useState('')
  const event = dates.find(item => item.value === id)
  if (!dates.length) return null
  const result = [body.trimEnd(), event?.label].filter(Boolean).join('\n\n')
  return <details className="cd-insert">
    <summary>Add a public calendar date</summary>
    <Field label="Published public event" kind="select" value={event?.value || ''} onChange={e => choose(e.target.value)}
      options={[{ value: '', label: 'Choose an upcoming date' }, ...dates]}/>
    {event && <p>{event.label}</p>}
    {result.length > 12000 && <p role="alert">Make room in your message before adding this date.</p>}
    <Button tone="secondary" disabled={!event || result.length > 12000} onClick={() => { append(result); choose('') }}>Add to message</Button>
    <small>Copies the title and parish time. Changes to the event won’t update the text.</small>
  </details>
}

type TargetProps = { draft: Draft; update: (next: Draft) => void }

function Target({ draft, update }: TargetProps) {
  const { context } = useChms()
  const leader = context.role === 'ministry_leader'
  return <>
    {leader && <p>Choose your ministry or one person on its active roster.</p>}
    <div className="cd-pair">
      <Field label="Audience" kind="select" value={draft.audienceKind} options={audienceOptions(draft.channel, leader)}
        onChange={event => {
          const audienceKind = event.target.value
          if (audienceKind !== draft.audienceKind) update({ ...draft, audienceKind, audienceId: leader && audienceKind === 'ministry' ? context.ministryId : '' })
        }}/>
      {draft.audienceKind !== 'all' && <Recipient key={draft.audienceKind} draft={draft} update={update}/>}
    </div>
  </>
}

// Only the dependent search resets. Keep the audience selector mounted for arrow keys.
function Recipient({ draft, update }: TargetProps) {
  const { context, state } = useChms()
  const [search, setSearch] = useState('')
  const list = references(state, context, draft.audienceKind)
  const matches = list.filter(option => option.label.toLowerCase().includes(search.trim().toLowerCase()))
  const missing = !!draft.audienceId && !list.some(row => row.value === draft.audienceId)
  return <>
    {list.length > 15 && <Field label="Find by name" type="search" placeholder="Filter the choices" value={search} onChange={event => {
      // A fresh search must never leave the former recipient silently selected.
      setSearch(event.target.value)
      if (draft.audienceId) update({ ...draft, audienceId: '' })
    }}/>}
    <Field label="Audience reference" kind="select" value={missing ? '' : draft.audienceId} required
      options={[{ value: '', label: matches.length ? 'Choose a recipient or group' : 'No matching choices' }, ...matches]}
      onChange={event => { update({ ...draft, audienceId: event.target.value }); setSearch('') }}
      error={missing ? 'This selection is no longer available. Choose a new audience.' : undefined}
      className={list.length > 15 ? 'cd-wide' : ''}/>
  </>
}

export default function Composer({ start, history }: { start?: Start; history: (id: string) => void }) {
  const { state, context } = useChms()
  const [draft, update] = useState(() => startDraft(context, start))
  const [source, setSource] = useState(start)
  const [templateId, setTemplate] = useState(start?.type === 'template' ? start.row.id : '')
  const [savedId, setSaved] = useState('')
  const [dirty, setDirty] = useState(start?.type === 'bulletin' && !!start.issue)
  const [show, toggle] = useState(false)
  const { busy, error, run, setError } = useAction()
  const check = useAudience(audienceOf(draft))
  const { timezone } = state.settings
  const saved = state.collections.messages.find(row => row.id === savedId)
  const heading = useRef<HTMLHeadingElement>(null)
  const lastEdited = useRef<HTMLElement | null>(null)
  const template = state.collections.templates.find(row => row.id === templateId)
  useUnsaved(dirty && !saved, busy)
  useEffect(() => { if (!savedId && source) heading.current?.focus() }, [savedId, source])

  function edit(next: Draft) {
    setDirty(true)
    setError('')
    update(next)
  }
  function begin(from?: Start) {
    check.reset()
    lastEdited.current = null
    setSaved('')
    setSource(from)
    setTemplate(from?.type === 'template' ? from.row.id : '')
    update(startDraft(context, from))
    toggle(false)
    setError('')
    setDirty(false)
  }
  function loadTemplate(row: ChmsRow) {
    if (dirty && !window.confirm('Replace this unsaved message with the selected template?')) return
    const prepared = startDraft(context, { type: 'template', row })
    // A general template must never broaden a previously chosen audience.
    const next = row.ministryId ? prepared : { ...changeChannel(draft, row.channel, context), title: row.title, body: row.body }
    edit({ ...next, sendAt: '' })
    setTemplate(row.id)
    setSource({ type: 'template', row })
  }
  function resumeWriting() {
    toggle(false)
    requestAnimationFrame(() => {
      const field = lastEdited.current
      if (field?.getClientRects().length && !field.matches(':disabled')) field.focus()
      else heading.current?.focus()
    })
  }
  async function save() {
    if (busy || savedId) return
    try {
      const sendAt = draft.sendAt ? parishInstant(draft.sendAt, timezone) : ''
      const result = await run('communications.compose', { ...draft, sendAt })
      if (!result?.record) return
      check.afterSave()
      setDirty(false)
      setSaved(result.record.id)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Check the scheduled time.') }
  }

  if (saved) return <Review fromComposer row={saved} check={check} history={() => history(saved.id)}
    close={() => begin()} copy={() => begin({ type: 'copy', row: saved })}/>
  return <div className="cd-composer">
    <div className="cd-mobile-toggle" role="group" aria-label="Compose or preview">
      <Button tone={show ? 'quiet' : 'primary'} aria-pressed={!show} onClick={() => toggle(false)}>Write</Button>
      <Button tone={show ? 'primary' : 'quiet'} aria-pressed={show} onClick={() => toggle(true)}>Phone preview</Button>
    </div>
    <div className="cd-layout" data-preview={show}>
      <form className="cd-form" onChangeCapture={event => {
        if (event.target instanceof HTMLElement && event.target.matches('input, textarea, select')) lastEdited.current = event.target
      }} onKeyDown={event => {
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement && event.target.type === 'search') event.preventDefault()
      }} onSubmit={event => { event.preventDefault(); void save() }}>
        <fieldset disabled={busy}>
          <Panel>
            <div className="cd-heading">
              <h2 ref={heading} tabIndex={-1}>{source?.type === 'copy' ? 'New copy' : draft.channel === 'bulletin' ? 'Write a bulletin' : 'Write a message'}</h2>
              {dirty && <small>Unsaved</small>}
            </div>
            {source?.type === 'copy' && <p>This creates a separate draft. The original message and its schedule stay unchanged.</p>}
            {draft.channel === 'bulletin' && !dirty && !draft.title && !draft.body && canPrepareWeek(context) &&
              <p><Link href={weekPath()}>Build a printable bulletin from the public calendar →</Link></p>}
            {source?.type === 'bulletin' && source.issue && <p>These dates are a copy. Recheck them before simulating delivery.</p>}
            <div className="cd-pair">
              <div>
                <Field label="Channel" kind="select" options={channelOptions} value={draft.channel}
                  onChange={event => edit(changeChannel(draft, event.target.value, context))}/>
              </div>
              <div>
                <Field label="Start from a saved template" kind="select" value={templateId}
                  options={[{ value: '', label: 'No template' }, ...state.collections.templates.map(row => ({ value: row.id, label: row.name }))]}
                  onChange={event => setTemplate(event.target.value)}/>
                {template && <div className="cd-buttons"><Button type="button" tone="secondary"
                  onClick={() => loadTemplate(template)}>Apply template</Button></div>}
              </div>
            </div>
            <Field label="Title" required value={draft.title} maxLength={180} placeholder="Give your message a clear title" onChange={event => edit({ ...draft, title: event.target.value })}/>
            <Field label="Message body" required value={draft.body} kind="textarea" rows={7} maxLength={12000}
              placeholder="Share news, times or a next step…" onChange={event => edit({ ...draft, body: event.target.value })}/>
            <div className="cd-meter"><small>Plain text · Fictional details only</small><small>{draft.body.length.toLocaleString('en-US')} / 12,000</small></div>
            {['announcement', 'bulletin', 'newsletter', 'email'].includes(draft.channel) && <CalendarInsert body={draft.body} append={body => edit({ ...draft, body })}/>}
          </Panel>
          <Panel title="Who should receive it?">
            <Target draft={draft} update={edit}/>
            <Reach audience={audienceOf(draft)} check={check}/>
          </Panel>
          <Panel title="Save for review">
            <Field label="Scheduled time (optional)" type="datetime-local" min={parishInput(DEMO_NOW, timezone)} value={draft.sendAt}
              onChange={event => edit({ ...draft, sendAt: event.target.value })}
              help={'Parish time · ' + timezone + '. Fixed demo clock · ' + formatParishDate(DEMO_NOW, timezone)}/>
            <p>{draft.sendAt ? 'Queued items wait for a manual simulation. The demo clock does not advance.' : 'Saving a draft never delivers a message. You can review it before confirming a simulation.'}</p>
            {error && <Notice tone="danger">{error}</Notice>}
            <div className="cd-buttons"><Button type="submit" busy={busy}>{draft.sendAt ? 'Save SIMULATED scheduled message' : 'Save draft (no send)'}</Button></div>
          </Panel>
        </fieldset>
      </form>
      <aside className="cd-phone" aria-label="Phone preview">
        <h2>Phone preview</h2>
        <Letter source={draft} live/>
        <small>Layout preview only. The saved message contains plain text.</small>
        <Button tone="secondary" className="cd-back" onClick={resumeWriting}>Back to writing</Button>
      </aside>
    </div>
  </div>
}
