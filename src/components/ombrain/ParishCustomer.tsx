import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { checkParishView } from './parish-session'

const products = { 'om-journey': 'OM Journey', 'om-records': 'OM Records', 'om-cemetery': 'OM Cemetery' }
const statuses = { open: 'Open', in_progress: 'In progress', waiting: 'Waiting', resolved: 'Resolved', closed: 'Closed' }
type Product = keyof typeof products
type Ticket = {
  id: string
  title: string
  status: keyof typeof statuses
  messages: { from: 'customer' | 'staff'; body: string }[]
}
type Workspace = { customer: string; products: Product[]; links: Partial<Record<Product, string>>; tickets: Ticket[] }
type Submission = { request_id: string; message: string } & ({ title: string } | { ticket: string })
type Props = { view: string; onAccessLost: () => void }

// The parent keys this panel to the current view. No cross-account cache, local
// storage, operator drafts, saved parish records or guide transcript are used.
export default function ParishCustomer({ view, onAccessLost }: Props) {
  const [open, setOpen] = useState(false)
  const expanded = useRef(false)
  const [workspace, setWorkspace] = useState<Workspace>()
  const [selected, setSelected] = useState('')
  const [draft, setDraft] = useState<{ title: string; message: string; ticket?: string }>()
  const [retry, setRetry] = useState<Submission>()
  const [busy, setBusy] = useState<'workspace' | 'support'>()
  const [error, setError] = useState('')
  const [receipt, setReceipt] = useState('')
  const pending = useRef<AbortController | null>(null)
  const reading = useRef<AbortController | null>(null)
  const ticket = workspace?.tickets.find(item => item.id === selected)
  const thread = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (thread.current) thread.current.scrollTop = thread.current.scrollHeight
  }, [selected, ticket?.messages.length, ticket?.messages.at(-1)?.body])

  const post = useCallback(async (action: 'workspace' | 'support', input: object, signal: AbortSignal) => {
    if (action === 'support') await checkParishView(view, signal, onAccessLost)
    const response = await fetch('/api/journey/operator/' + action, {
      method: 'POST', mode: 'same-origin', credentials: 'same-origin', redirect: 'error',
      cache: 'no-store', signal,
      headers: { 'Content-Type': 'application/json', 'X-OM-Operator': '1', 'X-Journey-View': view },
      body: JSON.stringify(input),
    })
    const result = await response.json().catch(() => null)
    if (signal.aborted) throw Error()
    if (response.status === 401 || response.status === 403) {
      setWorkspace(undefined)
      setDraft(undefined)
      setSelected('')
      setRetry(undefined)
      setReceipt('')
      if (result?.error !== 'customer_denied') onAccessLost()
      throw Object.assign(Error(), { status: 403 })
    }
    if (!response.ok || result?.ok !== true) throw Object.assign(Error(), { status: response.status })
    return result
  }, [view, onAccessLost])

  const refresh = useCallback(async () => {
    if (pending.current || !expanded.current || document.hidden) return
    const task = new AbortController()
    pending.current = task
    reading.current = task
    setBusy('workspace')
    setError('')
    try {
      const data: Workspace = await post('workspace', {}, task.signal)
      if (!task.signal.aborted) setWorkspace(data)
    } catch (cause) {
      if (task.signal.aborted) return
      setWorkspace(undefined)
      setError((cause as { status?: number }).status === 403
        ? 'Product and support access could not be verified. Check with your administrator.'
        : 'OM Admin is unavailable. You can keep working in Journey.')
    } finally {
      if (pending.current === task) {
        pending.current = null
        reading.current = null
        setBusy(undefined)
      }
    }
  }, [post])

  useLayoutEffect(() => () => { pending.current?.abort(); pending.current = null }, [])
  function hideHistory() {
    // A late read must never repopulate a closed or hidden inbox. Leave an
    // in-flight write alone so the original user can verify its receipt.
    reading.current?.abort()
    if (reading.current) {
      reading.current = null
      pending.current = null
      setBusy(undefined)
    }
    setWorkspace(undefined)
  }
  useEffect(() => {
    if (!open) return
    void refresh()
    const check = () => { if (document.hidden) hideHistory(); else void refresh() }
    document.addEventListener('visibilitychange', check)
    const timer = window.setInterval(check, 60000)
    return () => {
      document.removeEventListener('visibilitychange', check)
      clearInterval(timer)
    }
  }, [open, refresh])

  function clearDraft() {
    setDraft(undefined)
    setRetry(undefined)
    setError('')
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!workspace || !draft || pending.current) return
    const message = draft.message.trim()
    const input = retry ?? { request_id: crypto.randomUUID(), message,
      ...(draft.ticket ? { ticket: draft.ticket } : { title: draft.title.trim() }) }
    const task = new AbortController()
    pending.current = task
    setBusy('support')
    setError('')
    setReceipt('')
    try {
      const result = await post('support', input, task.signal)
      if (task.signal.aborted) return
      if (typeof result.ticket !== 'string' || typeof result.replayed !== 'boolean') throw Error()
      clearDraft()
      setSelected(result.ticket)
      setReceipt(result.ticket + (result.replayed ? ' was already received.' : ' sent to OM support.'))
    } catch (cause) {
      if (task.signal.aborted) return
      const status = (cause as { status?: number }).status
      if (status === 403) setError('Support access could not be verified. Check with your administrator.')
      else if (status === 400) {
        setRetry(undefined)
        setError('Review the subject and message before sending again.')
      } else if (status === 409) {
        setError('This request changed. Refresh your history before starting another request.')
      } else {
        // Reuse both the ID and the exact message after an ambiguous delivery.
        setRetry(input)
        setError('Delivery is unconfirmed. Retry the same request or refresh to check your history.')
      }
      return
    } finally {
      if (pending.current === task) {
        pending.current = null
        setBusy(undefined)
      }
    }
    if (!document.hidden) void refresh()
  }

  const canReply = ticket && ticket.status !== 'closed' && ticket.status !== 'resolved'
  return <section className="parish-customer" aria-label="Products and support">
    <button className="pc-toggle" type="button" aria-expanded={open} aria-controls="pc-details"
      onClick={() => {
        expanded.current = !open
        if (open) hideHistory()
        setOpen(!open)
      }}>
      Products and support <span aria-hidden="true">{open ? '−' : '+'}</span>
    </button>
    <div id="pc-details" hidden={!open}>
      <div className="pc-bar">
        <strong>{workspace ? 'Customer ' + workspace.customer : 'OM Admin'}</strong>
        <button type="button" disabled={!!busy} onClick={() => void refresh()}>
          {busy === 'workspace' ? 'Checking…' : 'Refresh'}
        </button>
      </div>
      {workspace && receipt && <p role="status" className="pc-notice">{receipt}</p>}
      {error && <p role="alert">{error}</p>}
      {workspace && <>
        <nav aria-label="Your products">
          {workspace.products.map(key => key === 'om-journey'
            ? <span key={key} aria-current="page">OM Journey · Current</span>
            : workspace.links[key]
              ? <a key={key} href={workspace.links[key]} target="_blank" rel="noopener noreferrer">
                  {products[key]} <span aria-hidden="true">↗</span>
                </a>
              : <span key={key}>{products[key]} · Link unavailable</span>)}
        </nav>
        {workspace.products.length > 1 && <p>Product links open in a new tab. You may need to sign in again.</p>}
        <div className="pc-bar">
          <h2>My Journey requests</h2>
          {!draft && <button className="pc-primary" type="button" disabled={!!busy} onClick={() => {
            setSelected(''); setReceipt(''); setError(''); setDraft({ title: '', message: '' })
          }}>New request</button>}
        </div>
        {!draft && workspace.tickets.length === 0 && <p>You have no Journey support requests.</p>}
        {workspace.tickets.length > 0 && (!draft || draft.ticket) && <>
          {!draft && <p>Your 20 most recent requests, with up to 20 latest messages each.</p>}
          <ul>{workspace.tickets.filter(item => !draft || item.id === draft.ticket).map(item => <li key={item.id}>
            <button className="pc-row" type="button" aria-expanded={item.id === selected}
              disabled={!!draft || !!busy}
              onClick={() => setSelected(selected === item.id ? '' : item.id)}>
              <span>{item.id} · {item.title}</span><small>{statuses[item.status]}</small>
            </button>
            {item.id === selected && <div className="pc-thread" ref={thread}>
              {item.messages.map((message, index) => <p key={index}>
                <strong>{message.from === 'staff' ? 'OM support' : 'You'}</strong>{message.body}
              </p>)}
              {!draft && canReply && <button type="button" disabled={!!busy} onClick={() => {
                setReceipt(''); setError(''); setDraft({ ticket: item.id, title: '', message: '' })
              }}>Reply</button>}
            </div>}
          </li>)}</ul>
        </>}
      </>}
      {workspace && draft && <form onSubmit={submit} autoComplete="off">
        <h3>{draft.ticket ? 'Reply to ' + draft.ticket : 'New Journey request'}</h3>
        <p id="pc-help">OM support receives your account and parish details with this request. Leave out passwords and private parish records.</p>
        {!draft.ticket && <label>Subject<input autoFocus required maxLength={160} value={draft.title}
          readOnly={!!retry || busy === 'support'} onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>}
        <label>Message<textarea autoFocus={!!draft.ticket} required rows={4} maxLength={2000} value={draft.message} aria-describedby="pc-help"
          readOnly={!!retry || busy === 'support'} onChange={e => setDraft({ ...draft, message: e.target.value })} /></label>
        {retry && <p>Retry uses the original request number to prevent duplicates.</p>}
        {workspace && draft.ticket && !canReply && !retry && <p>This request is no longer open for replies.</p>}
        <div className="pc-bar">
          <button type="button" disabled={!!busy} onClick={clearDraft}>Discard draft</button>
          <button className="pc-primary" type="submit" disabled={!!busy || !workspace || !draft.message.trim() ||
            (!draft.ticket && !draft.title.trim()) || (!!draft.ticket && !canReply && !retry)}>
            {busy === 'support' ? 'Sending…' : retry ? 'Retry delivery' : draft.ticket ? 'Send reply' : 'Send request'}
          </button>
        </div>
      </form>}
    </div>
  </section>
}
