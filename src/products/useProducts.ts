import { useEffect, useRef, useState } from 'react'

export const apps = 'https://apps.orthodoxplatform.com'
const portal = 'https://orthodoxmetrics.com'
export const canConnect = location.origin === apps && window.top === window.self
export type Product = {
  key: string
  actions: string[]
  counts?: Record<string, number>
}
type Account = {
  userId: number
  churchId: number | null
  parish: string
  partial: boolean
  products: Product[]
}

function valid(data: Account) {
  return Number.isSafeInteger(data.userId) && data.userId > 0 &&
    (data.churchId === null || (Number.isSafeInteger(data.churchId) && data.churchId > 0)) &&
    typeof data.parish === 'string' && Array.isArray(data.products) &&
    data.products.every(p => typeof p?.key === 'string' && Array.isArray(p.actions) &&
      p.actions.every(a => typeof a === 'string') &&
      (!p.counts || Object.values(p.counts).every(n => Number.isSafeInteger(n) && n >= 0)))
}

// A shared workstation may still have another person's Cemetery session.
// If none exists, let Cemetery start its normal Keycloak flow on navigation.
// An existing session must refer to the same registered parish and account.
async function cemeteryContext(account: Account, signal: AbortSignal) {
  const response = await fetch('/apps/cemetery/api/context?churchId=' + account.churchId, {
    method: 'GET', cache: 'no-store', credentials: 'same-origin', redirect: 'error',
    referrerPolicy: 'no-referrer', signal,
  })
  if (response.status === 401) return true
  if (!response.ok) throw Error()
  const data = await response.json()
  return data.registeredTenants === true && Number(data.user?.id) === account.userId &&
    Number(data.churchId) === account.churchId
}

// A user gesture opens a first-party portal window. No demo profile, bearer
// token, record details or arbitrary destinations cross the site boundary.
export function useProducts() {
  const [account, setAccount] = useState<Account | null>(null)
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)
  const operation = useRef<(() => void) | null>(null)
  useEffect(() => {
    function clear() {
      operation.current?.()
      setAccount(null)
      setPending(false)
      setMessage('')
    }
    window.addEventListener('pagehide', clear)
    const resume = (event: PageTransitionEvent) => { if (event.persisted) clear() }
    window.addEventListener('pageshow', resume)
    return () => {
      window.removeEventListener('pagehide', clear)
      window.removeEventListener('pageshow', resume)
      operation.current?.()
    }
  }, [])
  useEffect(() => {
    if (!account) return
    const timer = window.setTimeout(() => {
      setAccount(null)
      setMessage('Reconnect to see current parish access.')
    }, 5 * 60_000)
    return () => window.clearTimeout(timer)
  }, [account])

  function request(product?: string, action?: string, existing = false) {
    if (!canConnect || operation.current) return
    const intent = product && action && account ? 'open' : 'list'
    const nonce = crypto.randomUUID()
    if (intent === 'list') setAccount(null)
    // Start the shared parish realm once. The portal owns the complete
    // authorization flow. Subsequent launches use its first-party session.
    const signIn = !existing && !account && intent === 'list'
    const path = signIn ? '/api/auth/oidc/orthodoxmetrics/start?next=%2Fdashboard%2Fjourney-access' : '/portal/journey-access'
    const popup = window.open(portal + path, '_blank')
    if (!popup) {
      setMessage('Allow pop-ups for Journey and try again.')
      return
    }
    setPending(true)
    setMessage('Checking parish access…')
    let sent = false
    const controller = new AbortController()
    const tidy = (close = true) => {
      operation.current = null
      controller.abort()
      window.clearInterval(watch)
      window.clearTimeout(slow)
      window.clearTimeout(timeout)
      window.removeEventListener('message', receive)
      if (close && !popup.closed) popup.close()
    }
    const finish = (status: string, launched = false) => {
      tidy(!launched)
      setPending(false)
      setMessage(status)
    }
    async function receive(event: MessageEvent) {
      if (!popup || event.origin !== portal || event.source !== popup) return
      const data = event.data
      if (data?.type === 'om.products.ready' && !sent) {
        sent = true
        if (product === 'om-cemetery' && account) {
          try {
            const match = await cemeteryContext(account, AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]))
            if (controller.signal.aborted) return
            if (!match) {
              finish('Cemetery is open under a different account or parish. Sign out of that session before continuing.')
              return
            }
          } catch {
            if (!controller.signal.aborted) finish('Cemetery could not verify this parish. Check your access and try again.')
            return
          }
        }
        popup.postMessage({
          type: 'om.products.request', nonce, intent,
          ...(intent === 'open' && account && { userId: account.userId, churchId: account.churchId, product, action }),
        }, portal)
        return
      }
      if (!sent || data?.nonce !== nonce) return
      if (intent === 'list' && data.type === 'om.products.list' && valid(data)) {
        setAccount(data)
        finish('')
      } else if (intent === 'open' && data.type === 'om.products.opening') {
        finish('Opened in a new tab.', true)
      } else if (data.type === 'om.products.denied') {
        setAccount(null)
        finish('Your parish or access may have changed. Reconnect to check your account.')
      }
    }
    operation.current = tidy
    window.addEventListener('message', receive)
    const watch = window.setInterval(() => {
      if (popup.closed) finish('The account window closed or was separated by your browser. If you signed in, use your existing portal session.')
    }, 400)
    const slow = window.setTimeout(() => setMessage('Finish signing in on the parish portal tab. If it did not open, cancel and try again.'), 6000)
    const timeout = window.setTimeout(() => finish('The account check timed out. Please try again.'), 180000)
  }
  function disconnect() {
    operation.current?.()
    setPending(false)
    setMessage('')
    setAccount(null)
  }
  return { account, message, pending, request, disconnect, useSession: () => request(undefined, undefined, true) }
}
