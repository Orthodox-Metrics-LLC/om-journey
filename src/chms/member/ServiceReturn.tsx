import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useChms } from '../api'
import { Button, Notice } from '../ui'
import { checkedOnReturn, checkOnReturn, checkServices } from './service-confirmation'

// A lost response can leave a saved request out of the local list. Check the
// current household before showing the list, without replaying any submission.
export function ServiceReturn({ children }: { children: ReactNode }) {
  const { checkWork, refresh } = useChms()
  const [status, setStatus] = useState(() => checkOnReturn(refresh) ? 'checking' : 'ready')
  const feedback = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (status !== 'checking') return
    const controller = new AbortController()
    let active = true
    void checkServices(checkWork, controller).then(result => {
      if (!active) return
      if (result === 'unavailable') setStatus('offline')
      else {
        checkedOnReturn(refresh)
        setStatus('updated')
      }
    })
    return () => { active = false; controller.abort() }
  }, [status, checkWork, refresh])
  useEffect(() => {
    if (!feedback.current) return
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement
      if (active !== document.body && active?.tagName !== 'H1' && active?.id !== 'journey-workspace') return
      feedback.current?.focus({ preventScroll: true })
      feedback.current?.scrollIntoView({ block: 'center' })
    })
    return () => cancelAnimationFrame(frame)
  }, [status])
  if (status === 'ready') return children
  if (status === 'checking') return <p role="status" data-service-recovery>Checking your family requests…</p>
  return <>
    <div ref={feedback} tabIndex={-1} data-service-recovery={status === 'offline' || undefined}>
      {status === 'offline' ? <Notice tone="warning" action={<Button tone="secondary"
        onClick={() => setStatus('checking')}>Refresh family requests</Button>}>
        We couldn’t check whether your request was saved. Reconnect and refresh before submitting again.
      </Notice> : <p role="status">Family requests refreshed. Check the list before submitting again.</p>}
    </div>
    {status === 'updated' && children}
  </>
}
