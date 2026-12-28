import { useEffect, useRef, useState } from 'react'
import { requestId, useChms } from '../api'
import { ChmsError } from '../core'
import { referenceChannel } from '../reference-channel'
import type { Audience } from './desk'

export function useLeaderRefresh() {
  const {context,checkWork} = useChms()
  useEffect(() => {
    if (context.role !== 'ministry_leader') return
    let pending: AbortController | undefined
    const verify = () => {
      pending?.abort()
      if (document.visibilityState !== 'visible') return
      pending = new AbortController()
      void checkWork(pending.signal).catch(() => { /* Every command and team export also rechecks access. */ })
    }
    let channel: BroadcastChannel | undefined
    try {
      channel = new BroadcastChannel(referenceChannel)
      channel.onmessage = event => { if (event.data === 'refresh') verify() }
    } catch { /* A return to the workspace still rechecks access. */ }
    document.addEventListener('visibilitychange',verify)
    window.addEventListener('focus',verify)
    return () => {
      channel?.close()
      pending?.abort()
      document.removeEventListener('visibilitychange',verify)
      window.removeEventListener('focus',verify)
    }
  }, [context.role,checkWork])
}

export function useUnsaved(dirty: boolean, saving: boolean) {
  useEffect(() => {
    if (!dirty && !saving) return
    function leave(event: Event) {
      if (!event.defaultPrevented && (saving || !window.confirm('Discard your unsaved communication changes?'))) event.preventDefault()
    }
    function unload(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = true }
    window.addEventListener('omj:before-route', leave)
    window.addEventListener('beforeunload', unload)
    return () => {
      window.removeEventListener('omj:before-route', leave)
      window.removeEventListener('beforeunload', unload)
    }
  }, [dirty, saving])
}

/** Keep the receipt for retries after a lost response. Never persist content in browser storage. */
export function useAction() {
  const { command, busy, context, checkWork } = useChms()
  const [error, setError] = useState('')
  const pending = useRef(false)
  const retry = useRef<{ key: string; input: string } | null>(null)
  async function run(action: string, payload: Record<string, unknown> = {}, onBlocked?: () => void) {
    if (busy || pending.current) return
    setError('')
    pending.current = true
    try {
      const input = JSON.stringify([action, payload])
      if (retry.current?.input !== input) retry.current = { key: requestId(), input }
      const result = await command(action, payload, retry.current.key)
      retry.current = null
      return result
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'This action could not be confirmed. Please try again.')
      if ((context.role === 'ministry_leader' || onBlocked) && reason instanceof ChmsError && [403,404,409].includes(reason.status)) {
        onBlocked?.()
        void checkWork(new AbortController().signal).catch(() => {})
      }
    } finally { pending.current = false }
  }
  return { busy, error, setError, run }
}

interface Checked {
  key: string
  reviewId: string
  revision: number
  eligibleCount: number
  excludedCount: number
  candidateCount: number
  recipients: { personId: string; name: string }[]
}
export type AudienceCheck = ReturnType<typeof useAudience>
export function useAudience(audience: Audience) {
  const { state, clearNotice } = useChms()
  const { busy, run, error, setError } = useAction()
  const [result, setResult] = useState<Checked>()
  const key = JSON.stringify(audience)
  useEffect(() => { setResult(undefined); setError('') }, [key, setError])
  const current = result?.key === key && result.revision === state.revision ? result : undefined
  function reset() { setResult(undefined); setError('') }
  async function preview() {
    reset()
    const response = await run('communications.preview', { ...audience })
    if (!response) return
    // The global banner would keep showing the old counts after switching audiences.
    clearNotice()
    const { reviewId, reviewRevision, eligibleCount, excludedCount, candidateCount, recipients } = response
    // A fresh preview already includes any changes made in another window.
    setResult({ key, reviewId, revision: reviewRevision, eligibleCount, excludedCount, candidateCount, recipients })
  }
  function afterSave() {
    // Saving this draft advances exactly one revision and does not change recipients.
    if (current) setResult({ ...current, revision: current.revision + 1 })
  }
  return { current, stale: !current && !!result, preview, reset, afterSave, busy, error }
}
