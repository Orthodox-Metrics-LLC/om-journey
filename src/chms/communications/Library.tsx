import { useRef, useState } from 'react'
import { formatParishDate } from '../../domain/dates'
import { useChms } from '../api'
import { can, type ChmsRow } from '../core'
import { Button, Field, Link, Notice, Panel, StatusBadge, nameOf } from '../ui'
import { useAction, useUnsaved } from './actions'
import { channels, channelOptions, type Start } from './desk'
import type { MemberNotice } from '../member/member-week'
import { Letter } from './Review'
import { officeQuestions, questionQueue } from '../intake/requests'

export function Inbox({ family, unread }: {family?: MemberNotice[]; unread: number}) {
  const { state, context } = useChms()
  const { messages, notifications, deliveries } = state.collections
  const questions = officeQuestions(state,context)
  const { busy, run, error } = useAction()
  const [search, find] = useState('')
  const [filter, choose] = useState('inbox')
  const query = search.trim().toLowerCase()
  const manager = can(context, 'communications.manage')
  const personal = new Set(deliveries.filter(row => row.personId === context.personId).map(row => row.messageId))
  const notices = new Map(notifications.filter(row => row.messageId).map(row => [row.messageId, row]))
  // Public announcements may be unread before a notification exists. Use
  // the same household feed and read status as the personal inbox.
  const familyEntries = family && new Map(family.map(item => [item.id, item]))
  const noteFor = (row: ChmsRow) => {
    const note = notices.get(row.id) || (row.status !== 'sent' ? row : undefined)
    if (!familyEntries) return note
    const item = familyEntries.get(note?.id ?? row.id)
    return item && {status: item.read ? 'read' : 'unread'}
  }
  const letters = messages.filter(row => row.status === 'sent' && (filter === 'all' || row.publicPost || personal.has(row.id) || notices.has(row.id)))
  const represented = new Set(letters.map(row => row.id))
  const items = [...notifications.filter(row => !represented.has(row.messageId)), ...letters].filter(row => {
    const note = noteFor(row)
    if (familyEntries && !note) return false
    return (filter !== 'unread' || note?.status === 'unread') &&
      [row.title, row.body, row.channel, channels[row.channel]].join(' ').toLowerCase().includes(query)
  }).sort((a, b) => Number(noteFor(b)?.status === 'unread') - Number(noteFor(a)?.status === 'unread') ||
    (b.sentAt || b.createdAt).localeCompare(a.sentAt || a.createdAt))
  return <Panel title="Inbox" className="cd-inbox" action={<span className="chms-count">{unread} unread</span>}>
    {!!questions && <Link href={questionQueue} className="cd-questions">
      <span><strong>{questions} open office {questions === 1 ? 'question' : 'questions'}</strong>
        <small>Assigned to your role</small></span>
      <span>Review <span aria-hidden="true">›</span></span>
    </Link>}
    <div className="cd-filters">
      <Field label="Search inbox" type="search" value={search} placeholder="Search titles and text" onChange={event => find(event.target.value)}/>
      <Field label="Show" kind="select" value={filter} onChange={e => choose(e.target.value)} options={[
        { value: 'inbox', label: 'My inbox & parish posts' }, { value: 'unread', label: 'Unread notifications' },
        ...(manager ? [{ value: 'all', label: 'All visible sent messages' }] : []),
      ]}/>
      {!!search && <Button tone="quiet" onClick={() => find('')}>Clear search</Button>}
    </div>
    {error && <Notice tone="danger">{error}</Notice>}
    {items.map(row => {
      const notification = row.status !== 'sent'
      const note = noteFor(row)
      const mine = !!note || personal.has(row.id) || row.publicPost
      return <details className="cd-item" key={row.id}>
        <summary><span><strong>{row.title}</strong>
          <small>{channels[row.channel] || 'Notification'} · {formatParishDate(row.sentAt || row.createdAt, state.settings.timezone)}</small></span>
          {note && <StatusBadge value={note.status}/>}
          <span aria-hidden="true" className="cd-chevron">›</span>
        </summary>
        <div className="cd-reader">
          <p>{row.body}</p>
          {mine && note?.status !== 'read' && <Button busy={busy} tone="secondary" onClick={() => void run('communications.markRead', { id: row.id })}>
            {notification ? 'Mark read' : 'Mark message read'}</Button>}
        </div>
      </details>
    })}
    {!items.length && <p className="cd-empty">{query ? 'No messages match this search.' : filter === 'unread' ? 'You have no unread notifications.' : 'Your parish notices and messages will appear here.'}</p>}
  </Panel>
}

const emptyTemplate = { id: '', name: '', title: '', body: '', channel: 'announcement' }

export function Templates({ compose }: { compose: (start: Start) => void }) {
  const { context, state } = useChms()
  const [draft, change] = useState(emptyTemplate)
  const [dirty, setDirty] = useState(false)
  const { run, busy, error, setError } = useAction()
  const editor = useRef<HTMLFormElement>(null)
  useUnsaved(dirty, busy)
  function edit(row?: ChmsRow) {
    if (dirty && !window.confirm('Discard your unsaved template changes?')) return
    change(row ? { id: row.id, name: row.name, title: row.title, body: row.body, channel: row.channel } : emptyTemplate)
    setDirty(false)
    setError('')
    editor.current?.querySelector('input')?.focus()
  }
  async function save() {
    const result = await run('communications.saveTemplate', draft)
    if (result) { change(emptyTemplate); setDirty(false) }
  }
  return <div className="cd-layout cd-library">
    <Panel title="Saved templates" action={<span className="chms-count">{state.collections.templates.length} available</span>}>
      <p>Open a template to read it. Using it copies the wording into a new message.</p>
      {state.collections.templates.map(row => <details className="cd-item" key={row.id}>
        <summary><span><strong>{row.name}</strong><small>{channels[row.channel]} · {row.scope === 'ministry' ? 'Ministry' : 'Parish'}</small></span>
          <span aria-hidden="true" className="cd-chevron">›</span></summary>
        <Letter source={{ title: row.title, body: row.body, channel: row.channel }}/>
        <div className="cd-buttons">
          <Button disabled={busy} onClick={() => compose({ type: 'template', row })}>Use in compose</Button>
          {(context.role !== 'ministry_leader' || row.scope === 'ministry' && row.ownerActorId === context.actorId) &&
            <Button tone="secondary" disabled={busy} onClick={() => edit(row)}>Edit template</Button>}
        </div>
      </details>)}
      {!state.collections.templates.length && <p>No templates have been saved yet.</p>}
    </Panel>
    <Panel title={draft.id ? 'Edit saved template' : 'Create a reusable template'}>
      <form ref={editor} onChange={() => setDirty(true)} onSubmit={event => { event.preventDefault(); void save() }}>
        <fieldset disabled={busy}>
          <Field label="Template name" value={draft.name} maxLength={120} required onChange={e => change({ ...draft, name: e.target.value })}/>
          <Field label="Default title" value={draft.title} maxLength={180} required onChange={e => change({ ...draft, title: e.target.value })}/>
          <Field label="Channel" value={draft.channel} kind="select" options={channelOptions} onChange={e => change({ ...draft, channel: e.target.value })}/>
          <Field label="Template body" value={draft.body} maxLength={12000} required kind="textarea" rows={6} onChange={e => change({ ...draft, body: e.target.value })}/>
          <p>Use reusable wording. Leave out personal or confidential details.</p>
          {error && <Notice tone="danger">{error}</Notice>}
          <div className="cd-buttons">
            <Button busy={busy} type="submit">Save template (no send)</Button>
            {draft.id && <Button tone="quiet" onClick={() => edit()}>Start a new template</Button>}
          </div>
        </fieldset>
      </form>
    </Panel>
  </div>
}

export function Preferences() {
  const { state, context } = useChms()
  const person = state.collections.people.find(row => row.id === context.personId && row.householdId === context.householdId)
  if (!person || person.status === 'deceased') return <Notice tone="warning">Your parish profile is unavailable. Ask the office to verify your household.</Notice>
  return <Consent key={person.id} person={person}/>
}
function Consent({ person }: { person: ChmsRow }) {
  const { run, error, busy } = useAction()
  const [email, allowEmail] = useState(person.emailConsent === true)
  const [sms, allowText] = useState(person.smsConsent === true)
  const options = [{ value:'false', label:'Opt out' }, { value:'true', label:'Opt in' }]
  const dirty = email !== (person.emailConsent === true) || sms !== (person.smsConsent === true)
  useUnsaved(dirty, busy)
  return <Panel title={'Preferences for ' + nameOf(person)} className="cd-consent">
    <p>Email and text preferences apply to future messages. Parish posts stay available in the app. Existing history and directory settings stay unchanged.</p>
    <form onSubmit={event => { event.preventDefault(); void run('people.preferences', { personId: person.id, directoryVisible: person.directoryVisible === true, emailConsent: email, smsConsent: sms }) }}>
      <div className="cd-pair">
        <Field label="Consent to parish email/newsletters" kind="select" options={options} value={String(email)} disabled={busy}
          onChange={e => allowEmail(e.target.value === 'true')} help={person.email || 'No email on file'}/>
        <Field label="Consent to parish SMS" kind="select" options={options} value={String(sms)} disabled={busy}
          onChange={e => allowText(e.target.value === 'true')} help={person.phone || 'No phone on file'}/>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="cd-buttons"><Button type="submit" disabled={!dirty} busy={busy}>Save communication consent</Button></div>
    </form>
  </Panel>
}
