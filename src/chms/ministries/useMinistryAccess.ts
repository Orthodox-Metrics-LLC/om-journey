import { useEffect, useRef } from 'react'
import { useChms } from '../api'
import { can } from '../core'
import { referenceChannel } from '../reference-channel'

// Refresh the existing projection in place. Keep local edits while the
// user remains authorized. Defer reads during a command.
export function useMinistryAccess(surface:'ministries'|'communications') {
  const {context,checkWork,busy} = useChms()
  const watch = context.role === 'ministry_leader' || surface === 'ministries' && !can(context,'ministries.manage')
  const deferred = useRef(false)
  useEffect(() => {
    if (!watch) return
    let pending: AbortController | undefined
    const verify = () => {
      pending?.abort()
      pending = undefined
      if (document.visibilityState !== 'visible') return
      deferred.current = busy
      if (busy) return
      const controller = new AbortController()
      pending = controller
      void checkWork(controller.signal).catch(() => {
        // Every command and team export also rechecks access.
      }).finally(() => { if (pending === controller) pending = undefined })
    }
    let channel: BroadcastChannel | undefined
    try {
      channel = new BroadcastChannel(referenceChannel)
      channel.onmessage = event => {
        if (event.data === 'team-refresh' || event.data === 'refresh') verify()
      }
    } catch { /* A return to the workspace still rechecks access. */ }
    document.addEventListener('visibilitychange',verify)
    window.addEventListener('focus',verify)
    window.addEventListener('online',verify)
    if (deferred.current && !busy) verify()
    return () => {
      channel?.close()
      if (pending) deferred.current = true
      pending?.abort()
      document.removeEventListener('visibilitychange',verify)
      window.removeEventListener('focus',verify)
      window.removeEventListener('online',verify)
    }
  }, [watch,checkWork,busy])
}
