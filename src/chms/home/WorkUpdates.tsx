import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useChms } from '../api'
import { Button, Notice } from '../ui'

// Watch read-only lists. Editors, details, printing, private sources and
// registration have their own explicit review / retry boundaries.
const queues = new Set([
  '/parish','/forms','/orthodox','/orthodox/requests','/communications','/communications/inbox',
  '/people/follow-ups','/people/corrections','/my-parish/inbox','/connections',
])
type Update = { check:()=>void; checking:boolean; stale:boolean; confirmed:boolean }
const Queue = createContext<Update|null>(null)

export function WorkUpdates({path,children}:{path:string;children:ReactNode}) {
  const {role,checkWork,busy} = useChms()
  const watch = queues.has(path) && !(path === '/parish' && role === 'parishioner')
  const manual = useRef<()=>void>(() => {})
  const [status,show] = useState<'idle'|'checking'|'confirmed'|'stale'>('idle')

  useEffect(() => {
    show('idle')
    if (!watch) return
    let pending:AbortController | undefined
    let quiet = 0
    const check = async (requested=false,entering=false) => {
      if (pending || document.hidden || window.location.pathname !== path) return
      const controller = new AbortController()
      pending = controller
      const timer = window.setTimeout(() => controller.abort(),15000)
      if (requested) {
        window.clearTimeout(quiet)
        show('checking')
      }
      try {
        const result = await checkWork(controller.signal,entering)
        if (pending !== controller) return
        if (controller.signal.aborted) show('stale')
        else if (result === 'superseded') show(st => st === 'checking' ? 'idle' : st)
        else {
          show(requested ? 'confirmed' : 'idle')
          if (requested) quiet = window.setTimeout(() => show(value => value === 'confirmed' ? 'idle' : value),3000)
        }
      } catch {
        if (pending === controller) show('stale')
      } finally {
        window.clearTimeout(timer)
        if (pending === controller) pending = undefined
      }
    }
    manual.current = () => void check(true)
    const resume = () => {
      if (document.hidden) {
        pending?.abort()
        pending = undefined
        show(value => value === 'checking' ? 'idle' : value)
      } else void check()
    }
    const offline = () => {
      pending?.abort()
      pending = undefined
      show('stale')
    }
    // Avoid a duplicate initial load on a freshly opened tab. Navigation
    // between lists and a return from another tab are checked immediately.
    const timer = window.setInterval(() => void check(),60000)
    document.addEventListener('visibilitychange',resume)
    window.addEventListener('online',resume)
    window.addEventListener('offline',offline)
    window.addEventListener('pageshow',resume)
    void check(false,true)
    return () => {
      document.removeEventListener('visibilitychange',resume)
      window.removeEventListener('online',resume)
      window.removeEventListener('offline',offline)
      window.removeEventListener('pageshow',resume)
      window.clearInterval(timer)
      window.clearTimeout(quiet)
      pending?.abort()
      pending = undefined
      manual.current = () => {}
    }
  }, [watch,path,checkWork])

  const value = watch ? {
    check:() => manual.current(), checking:status === 'checking' || busy,
    stale:status === 'stale', confirmed:status === 'confirmed',
  } : null
  return <Queue.Provider value={value}>
    {value?.stale && <Notice tone="warning" title="Updates paused"
      action={<Button size="sm" tone="secondary" onClick={value.check} disabled={busy}>Check again</Button>}>
      We couldn’t check for changes. This list may be out of date.
    </Notice>}
    {children}
  </Queue.Provider>
}

export function RefreshWork() {
  const update = useContext(Queue)
  if (!update) return null
  return <>
    <button className="parish-refresh" type="button" aria-label="Refresh parish work" title="Refresh parish work"
      aria-busy={update.checking} disabled={update.checking} onClick={update.check}>
      <svg viewBox="0 0 24 24" height="17" width="17" fill="none" stroke="currentColor" strokeWidth="1.8"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {update.confirmed ? <path d="m5 12 4 4 10-10"/> : <path d="M20 9a8.5 8.5 0 1 0 .2 5M20 3v6h-6"/>}
      </svg>
    </button>
    <span className="omj-sr-only" role="status">{update.confirmed && 'Parish work is up to date.'}</span>
  </>
}
