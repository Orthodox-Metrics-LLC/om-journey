import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useChms } from '../api'
import { Button, Field, Link, Notice, Panel } from '../ui'
import { portalSummary } from '../modules/portal'
import { memberInbox, type MemberNotice } from './member-week'
import { requestUpdates } from './updates'
import { RequestUpdates } from './RequestUpdates'
import { inboxPreview, inboxText } from './inbox'

function Message({item,date,query,onRead}: {item: MemberNotice; date:string; query:string; onRead:()=>void}) {
  const {busy, command, clearNotice} = useChms()
  const [error, setError] = useState('')
  const [expanded, expand] = useState(false)
  const preview = inboxPreview(item.body, query)
  const heading = useRef<HTMLHeadingElement>(null)
  const toggle = useRef<HTMLButtonElement | null>(null)
  const title = useId()
  useLayoutEffect(() => {
    if (!toggle.current) return
    // The button moves below the full message. Start reading at its title
    // and put the same control back in reach when the reader closes it.
    const next = expanded ? heading.current : toggle.current
    next?.focus({ preventScroll: true })
    next?.scrollIntoView({ block: expanded ? 'start' : 'nearest' })
    toggle.current = null
  }, [expanded])
  const mark = async (origin: HTMLButtonElement) => {
    const stillReading = () => document.activeElement === origin || document.activeElement === document.body
    try {
      setError('')
      await command('communications.markRead', {id:item.id})
      clearNotice()
      if (stillReading()) onRead()
    } catch (reason) {
      if (!origin.isConnected) return
      clearNotice()
      setError(reason instanceof Error ? reason.message : 'Unable to mark this message as read.')
      requestAnimationFrame(() => { if (stillReading()) origin.focus() })
    }
  }
  return <article className="member-letter" data-message={item.source} data-expanded={expanded} aria-labelledby={title}>
    <div><small>{item.personal ? 'For you' : 'Parish news'} · <time dateTime={item.at}>{date}</time></small>
      {!item.read && <span className="member-unread-tag">Unread</span>}
    </div>
    <h3 id={title} ref={heading} tabIndex={-1}>{item.title}</h3>
    <p id={title + '-body'}>{expanded || preview === null ? item.body : preview}</p>
    {(preview !== null || !item.read) && <div className="member-letter-actions">
      {preview !== null && <Button size="sm" tone="secondary" aria-expanded={expanded} aria-controls={title + '-body'}
        aria-describedby={title} onClick={event => {
          toggle.current = event.currentTarget
          expand(!expanded)
        }}>{expanded ? 'Show less' : 'Show message'}</Button>}
      {!item.read && <Button size="sm" tone="quiet" aria-describedby={title} disabled={busy}
        onClick={event => void mark(event.currentTarget)}>Mark as read</Button>}
    </div>}
    {error && <Notice tone="danger">{error}</Notice>}
  </article>
}

export default function MemberInbox() {
  const {state, context} = useChms()
  const items = useMemo(() => memberInbox(state,context), [state,context])
  const updates = useMemo(() => requestUpdates(state,context,portalSummary(state,context)), [state,context])
  const date = useMemo(() => new Intl.DateTimeFormat('en-US', {
    timeZone:state.settings.timezone, dateStyle:'medium',
  }), [state.settings.timezone])
  const searchId = useId()
  const [unread, filter] = useState(false)
  const [search, find] = useState('')
  const query = inboxText(search)
  const visible = items.filter(row => (!unread || !row.read) && (!query ||
    [row.title, row.body].some(text => inboxText(text).includes(query))))
  const list = useRef<HTMLDivElement>(null)
  const [target,focus] = useState<string>()
  const [feedback,say] = useState('')
  useEffect(() => {
    if (target === undefined || !list.current) return
    const letters = Array.from(list.current.querySelectorAll<HTMLElement>('[data-message]'))
    const next = letters.find(article => article.dataset.message === target)
    const heading = (next || letters[0])?.querySelector('h3') || list.current.querySelector('p')
    heading?.focus()
    const remaining = items.filter(item => !item.read).length
    say('Message marked as read. ' + (remaining ? remaining + ' unread.' : 'No unread messages.'))
    focus(undefined)
  },[target,items])
  return <Panel title="Messages & announcements" className="member-inbox" action={<div className="member-inbox-actions">
      {context.role === 'parishioner' && <Link href="/communications/preferences">Message preferences</Link>}
      <Button size="sm" tone="quiet" aria-pressed={unread}
        onClick={() => { say(''); filter(!unread) }}>{unread ? 'Show all' : 'Unread only'}</Button>
    </div>}>
      <RequestUpdates updates={updates} compact/>
      <div className="member-inbox-filter">
        <Field id={searchId} label="Search inbox" type="search" autoComplete="off" placeholder="Search titles and text" value={search}
          onChange={event => { say(''); find(event.target.value) }}/>
        {search && <Button tone="quiet" onClick={() => {
          say('')
          find('')
          document.getElementById(searchId)?.focus()
        }}>Clear search</Button>}
      </div>
      <span className="omj-sr-only" role="status">{feedback || (query ? visible.length + (visible.length === 1 ? ' result' : ' results') : '')}</span>
      <div ref={list}>
        {visible.map((item,index) => <Message key={item.source} item={item} query={query} date={date.format(new Date(item.at))}
          onRead={() => {
            const next = visible[index+1]?.read === false ? visible[index+1] : visible[index-1]
            focus(next?.source ?? item.source)
          }}/>)}
        {!visible.length && <p tabIndex={-1}>{query ? unread ? 'No unread messages match this search.' : 'No messages match this search.' : unread ? updates.length ? 'No unread messages.' : 'You’re all caught up.' : 'Your inbox is empty.'}</p>}
      </div>
    </Panel>
}
