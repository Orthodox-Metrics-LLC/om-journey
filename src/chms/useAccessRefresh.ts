import { useEffect, useRef } from 'react'
import { useChms } from './api'
import { referenceChannel } from './reference-channel'

export type AccessScope = 'person' | 'ministry' | 'event'

// Events can have ministry-based invitations. A change to a person can
// affect every scope, while event check-ins should leave other work alone.
export function watchAccess(scope:AccessScope, changed:()=>void) {
  let channel: BroadcastChannel | undefined
  try {
    channel = new BroadcastChannel(referenceChannel)
    channel.onmessage = ({data}) => {
      if (data === 'refresh' || (scope !== 'person' && data === 'team-refresh') ||
          (scope === 'event' && data === 'event-refresh')) changed()
    }
  } catch { /* Return and reconnect checks still work without a channel. */ }
  document.addEventListener('visibilitychange',changed)
  window.addEventListener('focus',changed)
  window.addEventListener('online',changed)
  window.addEventListener('pageshow',changed)
  return () => {
    channel?.close()
    document.removeEventListener('visibilitychange',changed)
    window.removeEventListener('focus',changed)
    window.removeEventListener('online',changed)
    window.removeEventListener('pageshow',changed)
  }
}

// Refresh the projection in place, leaving local fields intact. Queue a
// single recheck after an active command instead of racing its receipt.
export function useAccessRefresh(scope:AccessScope = 'person', enabled = true, paused = false) {
  const {checkWork,busy} = useChms()
  const deferred = useRef(false)
  const wait = busy || paused
  useEffect(() => {
    if (!enabled) return
    let pending: AbortController | undefined
    const verify = () => {
      pending?.abort()
      pending = undefined
      if (document.visibilityState !== 'visible') return
      deferred.current = wait
      if (wait) return
      const controller = new AbortController()
      pending = controller
      void checkWork(controller.signal).catch(() => {
        // This background read never authorizes an action or a download.
      }).finally(() => { if (pending === controller) pending = undefined })
    }
    const stop = watchAccess(scope,verify)
    if (deferred.current && !wait) verify()
    return () => {
      stop()
      if (pending) deferred.current = true
      pending?.abort()
    }
  }, [scope,enabled,checkWork,wait])
}
