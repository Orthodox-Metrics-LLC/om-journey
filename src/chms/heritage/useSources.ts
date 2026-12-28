import { useEffect, useState } from 'react'
import { useChms } from '../api'
import { can } from '../core'
import type { RemembranceSources } from './remembrance'

type SourceRead = RemembranceSources & {review?: { requestId:string; actorId:string; reviewKey:string }}

export function useSources(selection?: {requestId:string; personId:string}) {
  const { context, role, state, refresh } = useChms()
  const { requestId, personId } = selection ?? {}
  const [attempt, retry] = useState(0)
  const [response, setResponse] = useState<{ key: string; data?: SourceRead; error?: string }>()
  const key = JSON.stringify([role, context.actorId, context.tenantId, state.revision, attempt, requestId, personId])
  useEffect(() => {
    const controller = new AbortController()
    if (context.role !== role || !can(context, 'people.read')) return
    async function read() {
      try {
        const headers: Record<string,string> = { 'X-OM-Demo-Role': role, 'X-OM-Tenant': context.tenantId }
        if (requestId && personId) {
          headers['X-OM-Request'] = requestId
          headers['X-OM-Person'] = personId
        }
        const res = await fetch('/api/chms/remembrance', {
          headers,
          cache: 'no-store', signal: controller.signal,
        })
        if (requestId && res.status === 409) {
          if (!controller.signal.aborted) setResponse({key, error:'The request or household changed. Refresh the request before choosing a profile.'})
          return
        }
        if (!res.ok) throw new Error()
        const data: SourceRead = await res.json()
        if (!data.demo || !Array.isArray(data.entries)) throw new Error()
        if (requestId && (data.review?.requestId !== requestId || data.review.actorId !== context.actorId ||
          !data.review.reviewKey || data.entries.length !== 1 || data.entries[0].personId !== personId)) throw new Error()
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
  }, [key, context.role, role, context.actorId, context.tenantId, state.revision, requestId, personId])
  const current = response?.key === key ? response : undefined
  return {
    entries: current?.data?.entries,
    reviewKey: current?.data?.review?.reviewKey,
    error: current?.error,
    recheck: () => retry(v => v + 1),
    reload: async () => { try { await refresh(); retry(v => v + 1) } catch { /* ChMS shows the refresh error */ } },
  }
}
