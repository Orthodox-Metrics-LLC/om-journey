import { useEffect, useState } from 'react'
import { useChms } from '../api'
import { can } from '../core'
import type { RemembranceSources } from './remembrance'

export function useSources() {
  const { context, role, state, refresh } = useChms()
  const [attempt, retry] = useState(0)
  const [response, setResponse] = useState<{ key: string; data?: RemembranceSources; error?: string }>()
  const key = [role, context.actorId, context.tenantId, state.revision, attempt].join('/')
  useEffect(() => {
    const controller = new AbortController()
    if (context.role !== role || !can(context, 'people.read')) return
    async function read() {
      try {
        const res = await fetch('/api/chms/remembrance', {
          headers: { 'X-OM-Demo-Role': role, 'X-OM-Tenant': context.tenantId },
          cache: 'no-store', signal: controller.signal,
        })
        if (!res.ok) throw new Error()
        const data: RemembranceSources = await res.json()
        if (!data.demo || !Array.isArray(data.entries)) throw new Error()
        if (controller.signal.aborted) return
        if (data.revision !== state.revision) {
          setResponse({ key, error: 'Parish records changed. Refresh to see the latest details.' })
        } else setResponse({ key, data })
      } catch {
        if (!controller.signal.aborted) setResponse({ key, error: 'Source details are unavailable. Your directory is still here.' })
      }
    }
    const checkFreshness = () => {
      if (document.visibilityState === 'visible') retry(v => v + 1)
    }
    document.addEventListener('visibilitychange', checkFreshness)
    void read()
    return () => {
      controller.abort()
      document.removeEventListener('visibilitychange', checkFreshness)
    }
  }, [key, context.role, role, context.tenantId, state.revision])
  const current = response?.key === key ? response : undefined
  return {
    entries: current?.data?.entries,
    error: current?.error,
    recheck: () => retry(v => v + 1),
    reload: async () => { try { await refresh(); retry(v => v + 1) } catch { /* ChMS shows the refresh error */ } },
  }
}
