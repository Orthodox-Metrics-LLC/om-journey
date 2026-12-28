import { useState } from 'react'
import { useChms } from '../api'
import { Button, Notice, Panel } from '../ui'
import { memberInbox, type MemberNotice } from './member-week'

function Message({item}: {item: MemberNotice}) {
  const {state, busy, command, clearNotice} = useChms()
  const [error, setError] = useState('')
  const mark = async () => {
    try {
      setError('')
      await command('communications.markRead', {id:item.id})
      clearNotice()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to mark this message as read.') }
  }
  return <article className="member-letter">
    <div><small>{item.personal ? 'Personal message' : 'Parish news'} · {new Intl.DateTimeFormat('en-US', {timeZone:state.settings.timezone, dateStyle:'medium'}).format(new Date(item.at))}</small>
      {!item.read && <span>Unread</span>}
    </div>
    <h3>{item.title}</h3><p>{item.body}</p>
    {!item.read && <Button tone="secondary" disabled={busy} onClick={() => void mark()}>Mark as read</Button>}
    {error && <Notice tone="danger">{error}</Notice>}
  </article>
}

export default function MemberInbox() {
  const {state, context} = useChms()
  const items = memberInbox(state,context)
  const [unread, filter] = useState(false)
  const visible = unread ? items.filter(row => !row.read) : items
  return <Panel title="Messages & announcements" action={<Button tone="quiet" aria-pressed={unread} onClick={() => filter(!unread)}>{unread ? 'Show all' : 'Unread only'}</Button>}>
    <div aria-live="polite">
      {visible.map(item => <Message key={item.id} item={item}/>)}
      {!visible.length && <p>{unread ? 'You’re all caught up.' : 'Your inbox is empty.'}</p>}
    </div>
  </Panel>
}
