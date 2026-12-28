import { useEffect, useRef, useState } from 'react'
import { useChms } from '../api'
import { ChmsError } from '../core'
import { ASSIGNMENT_CHANGED } from '../modules/ministries'
import { Button, Notice } from '../ui'

// Never retry a decision against the new status. Let the person see what
// happened before refreshing, even when the duty will leave their schedule.
export function useAssignmentChange() {
  const { clearNotice, refresh, busy } = useChms()
  const [message, setMessage] = useState('')
  const [reading, setReading] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (message) panel.current?.focus()
  }, [message])
  function changed(reason: unknown) {
    if (!(reason instanceof ChmsError) || reason.status !== 409 || !reason.message.startsWith(ASSIGNMENT_CHANGED)) return false
    clearNotice()
    setMessage(reason.message)
    return true
  }
  async function review() {
    setReading(true)
    try { await refresh(); setMessage('') }
    catch { /* The provider shows the read failure. Keep the review button available. */ }
    finally { setReading(false) }
  }
  const change = message && <div tabIndex={-1} ref={panel}>
    <Notice tone="warning" action={<Button tone="secondary" busy={reading} disabled={busy} onClick={() => void review()}>
      Review latest assignment
    </Button>}>{message}</Notice>
  </div>
  return { change, changed }
}
