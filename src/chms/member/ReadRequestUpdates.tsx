import { useEffect, useRef, useState } from 'react'
import { useChms } from '../api'
import type { ChmsRow } from '../core'
import { useIntake } from '../intake/actions'
import { Button, Notice } from '../ui'
import { unreadUpdates } from './updates'

/** Acknowledge only the personal updates visible when the member clicked.
 * An update that arrives during the save must remain unread. */
export default function ReadRequestUpdates({record,jump}:{record:ChmsRow;jump:()=>void}) {
  const {state,clearNotice} = useChms()
  const run = state.collections.workflowRuns.find(row => row.id === record.workflowRunId && row.submissionId === record.id)
  const notices = unreadUpdates(run)
  const {error,save,busy} = useIntake(false)
  const [done,finish] = useState(false)
  const result = useRef<HTMLSpanElement>(null)
  useEffect(() => { if (done) result.current?.focus({preventScroll:true}) }, [done])
  async function mark() {
    finish(false)
    for (const notice of notices) {
      if (!await save('workflows.acknowledge',{ id:record.id,notificationId:notice.id })) return
      clearNotice()
    }
    finish(true)
  }
  if (!notices.length && !done) return null
  return <div className="iq-row iq-linked" data-private="true">
    {notices.length > 0 ? <>
      <strong>{notices.length === 1 ? 'New update' : notices.length + ' new updates'}</strong>
      {notices.some(item => item.event === 'note_added' || item.event === 'completed' && record.reviewDecision !== 'answer') &&
        <Button tone="quiet" onClick={jump}>Read latest notes</Button>}
      <Button tone="secondary" busy={busy} onClick={() => void mark()}>Mark {notices.length === 1 ? 'update' : 'updates'} read</Button>
    </> : <span ref={result} tabIndex={-1} role="status">Updates marked as read.</span>}
    {error && <Notice tone="danger">{error}</Notice>}
  </div>
}
