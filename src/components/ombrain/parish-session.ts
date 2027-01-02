// Before posting draft text check the original page against the current
// browser session with an empty request. The actual operation still checks
// the same view independently, including if the cookie changes between calls.
export async function checkParishView(view: string, signal: AbortSignal, lost?: () => void) {
  try {
    const response = await fetch('/api/journey/operator/session', {
      method: 'POST', mode: 'same-origin', credentials: 'same-origin', redirect: 'error',
      cache: 'no-store', signal, body: '{}',
      headers: { 'Content-Type': 'application/json', 'X-OM-Operator': '1', 'X-Journey-View': view },
    })
    const current = response.ok && await response.json()
    if (!view || current?.view !== view || current.churchId !== 46 || signal.aborted) throw Error()
  } catch {
    if (!signal.aborted) lost?.()
    throw Error('Journey could not verify the original session.')
  }
}
