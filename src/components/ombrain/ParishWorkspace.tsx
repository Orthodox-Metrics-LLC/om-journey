import { useCallback, useEffect, useRef, useState } from 'react'
import ParishCustomer from './ParishCustomer'
import ParishOperator from './ParishOperator'
import ProductGuide, { type GuideInput, type GuideResult } from './ProductGuide'

type Session = {
  userId: number
  churchId: 46
  view: string
  guideEnabled?: boolean
  customerEnabled?: boolean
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
  // The opaque view binds the signed-in actor, parish, permissions and settings.
  // The tutor only receives the guide input, never an operator draft.
  const view = session?.view
  const requestGuide = useCallback(async (input: GuideInput, signal: AbortSignal): Promise<GuideResult> => {
    if (!view) throw Error('Journey session ended.')
    const response = await fetch('/api/journey/operator/guide', {
      method: 'POST', mode: 'same-origin', credentials: 'same-origin',
      cache: 'no-store', redirect: 'error', signal,
      headers: { 'Content-Type': 'application/json', 'X-OM-Operator': '1', 'X-Journey-View': view },
      body: JSON.stringify(input),
    })
    if (response.status === 401 || response.status === 403) {
      const reason = await response.json().catch(() => null)
      if (!signal.aborted && reason?.error !== 'guide_denied') end()
    }
    if (!response.ok || signal.aborted) throw Error('Journey guide unavailable.')
    return response.json()
  }, [view, end])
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
      {session.customerEnabled === true && <ParishCustomer key={session.view} view={session.view} onAccessLost={end} />}
      {session.guideEnabled === true && <ProductGuide product="journey" request={requestGuide}
        contextKey={JSON.stringify(['parish',session.userId,session.churchId,session.view])} />}
      <ParishOperator userId={session.userId} sessionKey={session.view} workspaceView={session.view} onAccessLost={end} />
    </> : error ? <>
      <h1>Parish access required</h1>
      <p role="alert">{error}</p>
      <nav><button type="button" onClick={() => void refresh()}>Check access</button>
      <a href="/omadmin/">OM Admin staff sign-in</a></nav>
    </> : <p role="status">Checking your parish access…</p>}
  </>
}
