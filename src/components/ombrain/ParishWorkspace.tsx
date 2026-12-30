import { useCallback, useEffect, useRef, useState } from 'react'
import ParishOperator from './ParishOperator'

type Session = {
  userId: number
  churchId: 46
  view: string
  settings: { organizationName: string; currency: string; fiscalYearStart: string; revision: number }
}

// A standalone entry point for the authenticated workspace. The product
// host owns sign-in. No demo roles, account picker or persistent local data.
export default function ParishWorkspace() {
  const [session, setSession] = useState<Session>()
  const [error, setError] = useState('')
  const pending = useRef<AbortController | null>(null)
  const end = useCallback(() => {
    pending.current?.abort()
    setSession(undefined)
    setError('Your session or access changed. Check your sign-in and try again.')
  }, [])
  const refresh = useCallback(async () => {
    pending.current?.abort()
    const task = new AbortController()
    pending.current = task
    try {
      const response = await fetch('/api/journey/operator/session', {
        method: 'POST', mode: 'same-origin', credentials: 'same-origin',
        cache: 'no-store', redirect: 'error', signal: task.signal,
        headers: { 'Content-Type': 'application/json', 'X-OM-Operator': '1' },
        body: '{}',
      })
      if (response.status === 401 || response.status === 403) {
        if (!task.signal.aborted) end()
        return
      }
      if (!response.ok) throw Error()
      const value: Session = await response.json()
      if (value?.churchId !== 46 || !Number.isSafeInteger(value.userId) || value.userId < 1 ||
        !value.view || !value.settings?.organizationName || !value.settings.currency) throw Error()
      if (!task.signal.aborted) {
        setSession(value)
        setError('')
      }
    } catch {
      if (!task.signal.aborted) {
        setSession(undefined)
        setError('Journey could not verify your parish access. Try again.')
      }
    }
  }, [end])
  useEffect(() => {
    void refresh()
    const check = () => { if (!document.hidden) void refresh() }
    const hide = () => {pending.current?.abort(); setSession(undefined)}
    const timer = window.setInterval(check, 60000)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', check)
    return () => {
      pending.current?.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', check)
    }
  }, [refresh])

  return <>
    <header><strong>OM Journey</strong><span>Development · Church 46</span></header>
    {session ? <>
      <h1>{session.settings.organizationName}</h1>
      <p>Fiscal year begins {session.settings.fiscalYearStart} · {session.settings.currency}</p>
      <ParishOperator userId={session.userId} sessionKey={session.view} workspaceView={session.view} onAccessLost={end} />
    </> : error ? <>
      <h1>Parish access required</h1>
      <p role="alert">{error}</p>
      <nav><button type="button" onClick={() => void refresh()}>Check access</button>
      <a href="/om-admin/">OM Admin staff sign-in</a></nav>
    </> : <p role="status">Checking your parish access…</p>}
  </>
}
