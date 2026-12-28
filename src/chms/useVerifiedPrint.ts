import { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useChms } from './api'

type Sheet = { revision:number; privateCopy:boolean }

// A checkbox is a preference for the next print, never permission to print
// the live workspace. Only the app action can open this single-use sheet.
export function useVerifiedPrint(path:string, { changed, unavailable }: { changed:string; unavailable:string }) {
  const { state, context, busy, checkWork } = useChms()
  const [details, includeDetails] = useState(false)
  const [message, explain] = useState('')
  const [checking, wait] = useState(false)
  const [sheet, prepare] = useState<Sheet | null>(null)
  const paper = useRef<HTMLDivElement>(null)
  const pending = useRef<AbortController | null>(null)
  useLayoutEffect(() => {
    function reset() {
      pending.current?.abort()
      pending.current = null
      prepare(null)
      includeDetails(false)
      explain('')
      wait(false)
    }
    const discard = () => flushSync(reset)
    const hide = () => { if (document.hidden) discard() }
    reset()
    window.addEventListener('afterprint', discard)
    window.addEventListener('pagehide', discard)
    document.addEventListener('visibilitychange', hide)
    return () => {
      pending.current?.abort()
      pending.current = null
      window.removeEventListener('afterprint', discard)
      window.removeEventListener('pagehide', discard)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [path, context.actorId, context.tenantId, context.personId, context.role])

  async function print() {
    if (pending.current || busy || document.hidden) return
    const controller = new AbortController()
    pending.current = controller
    explain('')
    wait(true)
    const timer = window.setTimeout(() => controller.abort(), 15000)
    const current = () => pending.current === controller && !document.hidden && location.pathname === path &&
      !document.querySelector('dialog[open], body > .rem-print-only')
    try {
      const result = await checkWork(controller.signal)
      if (!current()) return
      if (controller.signal.aborted) throw new Error()
      if (result !== 'current') { explain(changed); return }
      // Native print can start before a queued React update paints. Commit
      // only the reviewed revision, without enabling a second print later.
      flushSync(() => prepare({revision:state.revision, privateCopy:details}))
      if (!current() || !paper.current?.hasAttribute('data-verified')) { explain(changed); return }
      window.print()
    } catch {
      if (current()) explain(unavailable)
    } finally {
      window.clearTimeout(timer)
      if (pending.current === controller) {
        pending.current = null
        flushSync(() => { prepare(null); includeDetails(false); wait(false) })
      }
    }
  }
  return { details, includeDetails, message, checking, print, paper,
    sheet: sheet?.revision === state.revision && !busy ? sheet : null }
}
