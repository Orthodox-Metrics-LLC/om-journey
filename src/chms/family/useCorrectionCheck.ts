import { useEffect, useRef, useState } from 'react'
import { useChms } from '../api'
import { watchAccess } from '../useAccessRefresh'

// Corrections can contain a family's former address or contact details.
// Check a direct link on entry and hide the text while rechecking a return.
export function useCorrectionCheck() {
  const { checkWork, busy } = useChms()
  const [status, setStatus] = useState<'checking'|'ready'|'offline'>('checking')
  const retry = useRef<() => void>(() => {})
  const deferred = useRef(true)
  useEffect(() => {
    let active:AbortController | undefined
    const check = async (entering = false) => {
      active?.abort()
      setStatus('checking')
      deferred.current = busy || document.hidden
      if (deferred.current) return
      const controller = new AbortController()
      active = controller
      const timer = window.setTimeout(() => controller.abort(),15000)
      try {
        const result = await checkWork(controller.signal,entering)
        if (active === controller) setStatus(controller.signal.aborted || result === 'superseded' ? 'offline' : 'ready')
      } catch {
        if (active === controller) setStatus('offline')
      } finally {
        if (active === controller) active = undefined
        window.clearTimeout(timer)
      }
    }
    retry.current = () => { void check() }
    const stop = watchAccess('person',retry.current)
    if (deferred.current && !busy) void check(true)
    return () => {
      stop()
      if (active) deferred.current = true
      active?.abort()
      active = undefined
    }
  },[checkWork,busy])
  return {status,recheck:() => retry.current()}
}
