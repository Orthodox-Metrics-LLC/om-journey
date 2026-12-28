import { useEffect, useId, useRef, useState } from 'react'
import { useChms } from '../api'
import { Button, Notice, Panel } from '../ui'
import { portalSummary } from '../modules/portal'
import { memberInbox, type MemberNotice } from './member-week'
import { requestUpdates } from './updates'
import { RequestUpdates } from './RequestUpdates'

function Message({item,onRead}: {item: MemberNotice; onRead:()=>void}) {
  const {state, busy, command, clearNotice} = useChms()
  const [error, setError] = useState('')
  const title = useId()
  const mark = async () => {
    const origin = document.activeElement
    try {
      setError('')
      await command('communications.markRead', {id:item.id})
      clearNotice()
      if (document.activeElement === origin || document.activeElement === document.body) onRead()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to mark this message as read.') }
  }
  return <article className="member-letter" data-message={item.id} aria-labelledby={title}>
    <div><small>{item.personal ? 'Personal message' : 'Parish news'} · {new Intl.DateTimeFormat('en-US', {timeZone:state.settings.timezone, dateStyle:'medium'}).format(new Date(item.at))}</small>
      {!item.read && <span>Unread</span>}
    </div>
    <h3 id={title} tabIndex={-1}>{item.title}</h3><p>{item.body}</p>
    {!item.read && <Button tone="secondary" aria-describedby={title} disabled={busy} onClick={() => void mark()}>Mark as read</Button>}
    {error && <Notice tone="danger">{error}</Notice>}
  </article>
}

export default function MemberInbox() {
  const {state, context} = useChms()
  const items = memberInbox(state,context)
  const updates = requestUpdates(state,context,portalSummary(state,context))
  const [unread, filter] = useState(false)
  const visible = unread ? items.filter(row => !row.read) : items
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
  return <>
    <RequestUpdates updates={updates} compact/>
    <Panel title="Messages & announcements" action={<Button tone="quiet" aria-pressed={unread}
      onClick={() => { say(''); filter(!unread) }}>{unread ? 'Show all' : 'Unread only'}</Button>}>
      <span className="omj-sr-only" role="status">{feedback}</span>
      <div ref={list}>
        {visible.map((item,index) => <Message key={item.id} item={item}
          onRead={() => focus(visible[index+1]?.id ?? visible[index-1]?.id ?? '')}/>)}
        {!visible.length && <p tabIndex={-1}>{unread ? updates.length ? 'No unread messages.' : 'You’re all caught up.' : 'Your inbox is empty.'}</p>}
      </div>
    </Panel>
  </>
}
