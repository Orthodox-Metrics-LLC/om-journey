import { useEffect, useRef, useState } from 'react'
import { formatParishDate } from '../../domain/dates'
import { useChms } from '../api'
import { ChmsError, type ChmsRow } from '../core'
import { INTAKE_CHANGED } from '../modules/workflows'
import { Button } from '../ui'
import { privateIntake } from './privacy'
import { label, roleLabel, terminal } from './requests'
import './review-activity.css'

// A decision is tied to the activity this reviewer has actually seen. A fresh
// response from another action (even “Mark read”) may include a new family note.
export function useRequestReview(record?: ChmsRow) {
  const { state, context, refresh } = useChms()
  const run = record && state.collections.workflowRuns.find(row =>
    row.tenantId === context.tenantId && row.id === record.workflowRunId && row.submissionId === record.id)
  const history: ChmsRow[] | undefined = run?.history
  const length = history?.length ?? 0
  const [seen, setSeen] = useState(length)
  const [check, setCheck] = useState<'idle' | 'checking' | 'retry' | 'changed'>('idle')
  const changes = history?.slice(seen) ?? []
  const failed = check === 'retry' || !history || length < seen || (check === 'changed' && !changes.length)
  const blocked = !!record && (failed || check !== 'idle' || changes.some(entry => entry.actorId !== context.actorId))
  useEffect(() => {
    // Accept only the reviewer's own intervening actions, such as Start review.
    if (!blocked && length > seen) setSeen(length)
  }, [blocked, length, seen])

  async function checkAgain() {
    setCheck('checking')
    try {
      await refresh()
      setCheck('changed')
    } catch { setCheck('retry') }
  }
  function conflict(reason: unknown) {
    if (!(reason instanceof ChmsError)) return false
    if (reason.status === 403) {
      // Reassignment can remove access entirely. Drop the old projection as
      // soon as the server returns the updated scope.
      void refresh().catch(() => {})
      return false
    }
    if (reason.status !== 409 || reason.message !== INTAKE_CHANGED) return false
    void checkAgain()
    return true
  }
  function accept() {
    if (!failed && check !== 'checking') {
      setSeen(length)
      setCheck('idle')
    }
  }
  const latest = history?.slice().reverse().find(entry => entry.event === 'note_added' && entry.visibility === 'requester' &&
    entry.actorId && entry.actorId === record?.requesterActorId && entry.actorId !== context.actorId)
  return { record, latest, changes, blocked, expectedHistoryLength: length, failed, checking: check === 'checking',
    conflict, accept, checkAgain }
}

type Activity = ReturnType<typeof useRequestReview>

function Update({ entry, record }: { entry: ChmsRow; record: ChmsRow }) {
  const { state } = useChms()
  const fromRequester = entry.actorId && entry.actorId === record.requesterActorId
  const message = entry.event === 'note_added' && entry.notes
  return <div className="iq-update">
    <small>{[fromRequester ? 'Requester' : roleLabel(entry.actorRole), formatParishDate(entry.at, state.settings.timezone),
      entry.visibility === 'staff' ? 'Private staff note' : !message && label(entry.event)].filter(Boolean).join(' · ')}</small>
    {message && (record.careRestricted ? <p>Private details withheld.</p> :
      privateIntake(record) || entry.visibility === 'staff' ?
        <details><summary>Read private update</summary><p>{entry.notes}</p></details> : <p>{entry.notes}</p>)}
  </div>
}

export function ReviewActivity({ review, drafts = [], onAccept }: {
  review: Activity
  drafts?: [string, string][]
  onAccept?: () => void
}) {
  const { record, latest, changes, blocked, failed, checking } = review
  const { busy } = useChms()
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    if (blocked && !checking) {
      panel.current?.focus({ preventScroll: true })
      panel.current?.scrollIntoView({ block: 'start' })
    }
  }, [blocked, checking])
  if (!record || (!blocked && (!latest || terminal(record)))) return null
  const closed = terminal(record)
  const savedDrafts = drafts.filter(([, text]) => text)
  const title = !blocked ? 'Latest requester note' : checking ? 'Checking for updates…'
    : failed ? 'Check this request again' : closed ? 'This request is already closed' : 'Review new activity'
  return <section className="iq-review-activity" data-changed={blocked} aria-label={title} tabIndex={-1} ref={panel}>
    <h3>{title}</h3>
    {!blocked && latest && <Update entry={latest} record={record}/>}
    {blocked && !checking && <>
      {failed ? <>
        <p>We couldn’t verify the latest activity. Your changes haven’t been submitted.</p>
        <Button tone="secondary" disabled={busy} onClick={() => void review.checkAgain()}>Check for updates</Button>
      </> : <>
        <p>{closed ? 'Your draft stays here until you leave this screen.' : 'This request changed. Check the updates before continuing.'}</p>
        {changes.map(entry => <Update key={entry.sequence} entry={entry} record={record}/>)}
        {!!savedDrafts.length && <details><summary>View unsaved draft</summary>
          {savedDrafts.map(([field, text]) => <div key={field}><small>{field}</small><p>{text}</p></div>)}
        </details>}
        {!closed && <Button tone="secondary" disabled={busy} onClick={() => { review.accept(); onAccept?.() }}>
          I’ve reviewed the updates
        </Button>}
      </>}
    </>}
  </section>
}
