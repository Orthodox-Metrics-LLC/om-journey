import { useCallback, useEffect, useRef, useState } from 'react'
import { checkParishView } from './parish-session'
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

type SignIn = 'staff' | 'parish' | 'parish-session'

function ParishSignIn({ signedIn, invalidate }: { signedIn: boolean; invalidate: () => void }) {
  const action = signedIn ? 'logout' : 'start'
  return <form onSubmit={invalidate} method="post" action={'/api/om-journey/v1/auth/' + action}>
    <button type="submit">{signedIn ? 'Sign out of Journey' : 'Sign in with OM Identity'}</button>
  </form>
}

// A standalone entry point for the authenticated workspace. The product
// host owns sign-in. No demo roles, account picker or persistent local data.
export default function ParishWorkspace() {
  const [session, setSession] = useState<Session>()
  const [signIn, setSignIn] = useState<SignIn>()
  const [covered, setCovered] = useState(false)
  const channel = useRef<BroadcastChannel | null>(null)
  const invalidate = () => channel.current?.postMessage('clear')
  const [error, setError] = useState('')
  const pending = useRef<AbortController | null>(null)
  const end = useCallback(() => {
    pending.current?.abort()
    setSession(undefined)
    setSignIn(undefined)
    setError('Your session or access changed. Check your sign-in and try again.')
  }, [])
  // The opaque view binds the signed-in actor, parish, permissions and settings.
  // The tutor only receives the guide input, never an operator draft.
  const view = session?.view
  const requestGuide = useCallback(async (input: GuideInput, signal: AbortSignal): Promise<GuideResult> => {
    if (!view) throw Error('Journey session ended.')
    if (input.question) await checkParishView(view, signal, end)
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
      if (task.signal.aborted) return
      const method = response.headers.get('X-Journey-Signin')
      const parish = method === 'parish' || method === 'parish-session'
      if (response.status === 401 || response.status === 403) {
        end()
        setSignIn(parish ? method : 'staff')
        if (method === 'parish-session') setError('Journey could not verify access to Church 46 for your account.')
        if (method === 'parish') setError(new URLSearchParams(window.location.search).get('signin') === 'failed'
          ? 'Journey could not verify your sign-in. Try again or contact your parish administrator.'
          : 'Use your parish account to continue.')
        return
      }
      if (!response.ok) throw Error()
      const value: Session = await response.json()
      if (value?.churchId !== 46 || !Number.isSafeInteger(value.userId) || value.userId < 1 ||
        !value.view || !value.settings?.organizationName || !value.settings.currency) throw Error()
      if (!task.signal.aborted) {
        setSession(value)
        setSignIn(parish ? method : 'staff')
        setCovered(false)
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
    // A sibling tab can replace the HttpOnly cookie. Nothing on this channel
    // conveys identity or authority. It can only discard an old signed view.
    try { channel.current = new BroadcastChannel('om-journey-session') }
    catch { channel.current = null }
    if (channel.current) {
      channel.current.onmessage = event => {
        if (event.data !== 'clear') return
        end()
        setError('Journey sign-in changed in another tab. Check access before continuing.')
      }
    }
    const check = () => {
      pending.current?.abort()
      setCovered(true)
      if (!document.hidden) void refresh()
    }
    const hide = () => { pending.current?.abort(); setSession(undefined) }
    const timer = window.setInterval(() => { if (!document.hidden) void refresh() }, 60000)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', check)
    return () => {
      pending.current?.abort()
      channel.current?.close()
      channel.current = null
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', check)
    }
  }, [refresh, end])

  return <>
    <header><strong>OM Journey</strong><span>Development · Church 46</span></header>
    {session && covered && <p role="status">Checking your parish access…</p>}
    {session && !covered && signIn === 'parish-session' && <nav aria-label="Journey account">
      <ParishSignIn invalidate={invalidate} signedIn />
    </nav>}
    {session ? <>
      {!covered && <h1>{session.settings.organizationName}</h1>}
      {!covered && <p>Fiscal year begins {session.settings.fiscalYearStart} · {session.settings.currency}</p>}
      <div hidden={covered} inert={covered}>
        {session.customerEnabled === true && <ParishCustomer key={session.view} view={session.view} onAccessLost={end} />}
        {!covered && session.guideEnabled === true && <ProductGuide product="journey" request={requestGuide}
          contextKey={JSON.stringify(['parish',session.userId,session.churchId,session.view])} />}
        <ParishOperator userId={session.userId} sessionKey={session.view} workspaceView={session.view} onAccessLost={end} />
      </div>
    </> : error ? <>
      <h1>Parish access required</h1>
      <p role="alert">{error}</p>
      <nav><button type="button" onClick={() => void refresh()}>Check access</button>
      {signIn === 'staff' && <a href="/omadmin/">OM Admin staff sign-in</a>}
      {signIn && signIn !== 'staff' && <ParishSignIn invalidate={invalidate} signedIn={signIn === 'parish-session'} />}</nav>
    </> : <p role="status">Checking your parish access…</p>}
  </>
}
