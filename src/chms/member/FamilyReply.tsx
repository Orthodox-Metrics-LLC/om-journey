import { useEffect, useId, useRef, useState } from 'react'
import { requestId, useChms } from '../api'
import type { ChmsRow } from '../core'
import { Button } from '../ui'
import './reply.css'

type Entry = { id: string; kind: 'question' | 'answer'; message: string; at: string }
const limit = 1500

function ReplyEditor({ id, questionId, onSaved }: { id: string; questionId: string; onSaved: () => void }) {
  const { command, busy } = useChms()
  const inputId = useId()
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const submitting = useRef(false)
  const retry = useRef<{ key: string; message: string } | null>(null)
  const message = draft.trim()
  const dirty = message !== ''
  const remaining = limit - draft.length

  useEffect(() => {
    if (!dirty) return
    function leave(event: Event) {
      if (!event.defaultPrevented && (submitting.current || !window.confirm('Discard your unsaved reply to the parish?'))) event.preventDefault()
    }
    function unload(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = true }
    window.addEventListener('omj:before-route', leave)
    window.addEventListener('beforeunload', unload)
    return () => {
      window.removeEventListener('omj:before-route', leave)
      window.removeEventListener('beforeunload', unload)
    }
  }, [dirty])

  async function submit() {
    if (!dirty || draft.length > limit || busy || submitting.current) return
    submitting.current = true
    setSaving(true)
    setError('')
    try {
      // This editor is keyed to one question. Retry an unchanged reply with the same receipt.
      if (retry.current?.message !== message) retry.current = { key: requestId(), message }
      await command('orthodox.replyRequest', { id, questionId, message }, retry.current.key)
      onSaved()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'We couldn’t save your reply. Your draft is still here.')
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  return <form className="family-reply-form" data-decision-open={dirty || saving} onSubmit={event => { event.preventDefault(); void submit() }} aria-busy={saving}>
    <label htmlFor={inputId}>Your reply</label>
    <p id={inputId + '-privacy'}>Your household and parish reviewers can read this. Use fictional details and leave out confidential information.</p>
    <textarea id={inputId} rows={3} maxLength={limit} required autoComplete="off" disabled={saving}
      value={draft} aria-describedby={inputId + '-privacy ' + inputId + '-count'}
      onChange={event => { setDraft(event.target.value); setError('') }}/>
    {error && <p role="alert">{error}</p>}
    <div className="family-reply-actions">
      <span id={inputId + '-count'}>{remaining.toLocaleString('en-US')} {remaining === 1 ? 'character' : 'characters'} left</span>
      <Button type="submit" busy={saving} disabled={!dirty || busy}>{saving ? 'Saving…' : 'Submit reply'}</Button>
    </div>
  </form>
}

export default function FamilyReply({ request, readOnly=false }: { request: ChmsRow; readOnly?:boolean }) {
  const { context, state } = useChms()
  const [answered, setAnswered] = useState('')
  const receipt = useRef<HTMLParagraphElement>(null)
  useEffect(() => { if (answered) receipt.current?.focus() }, [answered])

  // Keep this to the family-facing correspondence. Staff history and notes are separate.
  const entries: Entry[] = Array.isArray(request.correspondence) ? request.correspondence : []
  if (!entries.length) return null
  const last = entries[entries.length - 1]
  const latestQuestion = last.kind === 'question' ? last : entries[entries.length - 2]
  const saved = answered !== '' && answered === latestQuestion?.id
  const canReply = request.status === 'information_requested' && request.canReply === true && last.kind === 'question' && !!last.id
  const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: state.settings.timezone })
  return <section className="family-reply" aria-label="Questions and replies">
    <ol>
      {entries.map(entry => (entry.kind === 'question' || entry.kind === 'answer') && <li key={entry.id} data-kind={entry.kind}>
        <div><strong>{entry.kind === 'question' ? 'Parish question' : 'Family reply'}</strong>
          {Number.isFinite(Date.parse(entry.at)) && <time dateTime={entry.at}>{date.format(new Date(entry.at))}</time>}
        </div>
        <p>{entry.message}</p>
      </li>)}
    </ol>
    {!readOnly && canReply && !saved && <ReplyEditor key={JSON.stringify([context.actorId, request.id, last.id])}
      id={request.id} questionId={last.id} onSaved={() => setAnswered(last.id)}/>}
    {saved && <p className="family-reply-receipt" role="status" tabIndex={-1} ref={receipt}>Reply saved with your request for parish review.</p>}
  </section>
}
