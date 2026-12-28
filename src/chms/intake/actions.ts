import { useEffect, useRef, useState } from 'react'
import { requestId, useChms } from '../api'
import { ChmsError } from '../core'
import { INTAKE_FAMILY_CHANGED } from '../modules/workflows'

/** Drafts live only in the current editor, never in a shared or browser-side cache. */
export function useIntake(dirty: boolean) {
  const { command, busy, refresh } = useChms()
  const [error, problem] = useState('')
  const pending = useRef(false)
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty
  const attempts = useRef(new Map<string, { payload: string; key: string }>())
  const confirmDiscard = () => !pending.current && (!dirtyRef.current || window.confirm('Discard your unsaved request changes?'))
  useEffect(() => {
    function leave(event: Event) { if (!event.defaultPrevented && !confirmDiscard()) event.preventDefault() }
    function unload(event: BeforeUnloadEvent) {
      if (dirtyRef.current || pending.current) { event.preventDefault(); event.returnValue = true }
    }
    window.addEventListener('omj:before-route', leave)
    window.addEventListener('beforeunload', unload)
    return () => {
      window.removeEventListener('omj:before-route', leave)
      window.removeEventListener('beforeunload', unload)
    }
  }, [])
  async function save(action: string, payload: Record<string, unknown>, handleError?: (error: unknown) => boolean) {
    if (pending.current || busy) return
    pending.current = true
    problem('')
    try {
      const body = JSON.stringify(payload)
      const previous = attempts.current.get(action)
      const key = previous?.payload === body ? previous.key : requestId()
      attempts.current.set(action, { payload: body, key })
      const result = await command(action, payload, key)
      attempts.current.delete(action)
      return result
    } catch (reason) {
      if (handleError?.(reason)) return
      problem(reason instanceof Error ? reason.message : 'Your change could not be confirmed. Please try again.')
      if (action === 'workflows.submit' && reason instanceof ChmsError && reason.status === 409 && reason.message === INTAKE_FAMILY_CHANGED) {
        try { await refresh() } catch { /* Keep this draft. The server still verifies the selected home on retry. */ }
      }
    } finally { pending.current = false }
  }
  return { save, busy, error, problem, confirmDiscard, release: () => { dirtyRef.current = false } }
}
