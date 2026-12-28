import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useChms } from '../api'
import { referenceChannel } from '../reference-channel'
import type { RemembranceEntry } from './HeritagePage'
import { changedVisit, confirmVisit, unavailableVisit, visitItem } from './visit-review'

type Gate = {
  entries:RemembranceEntry[]
  day?:string
  blocked:boolean
  cover:()=>void
  recheck:()=>void
}

export function useVisitGate({entries,day,blocked,cover,recheck}:Gate) {
  const {state,role,context,refresh} = useChms()
  const [checking,setChecking] = useState(false)
  const [issue,setIssue] = useState('')
  const [printing,setPrinting] = useState(false)
  const active = useRef<AbortController | null>(null)
  const grant = useRef<{used:boolean} | null>(null)
  const scope = JSON.stringify([context.tenantId,context.actorId,role,state.revision,day,entries.map(visitItem)])
  const previous = useRef('')
  const reload = useRef(recheck)
  useLayoutEffect(() => { reload.current = recheck },[recheck])

  const endPrint = useCallback(() => {
    if (!grant.current) return
    grant.current = null
    flushSync(() => setPrinting(false))
  },[])
  const invalidate = useCallback(() => {
    active.current?.abort()
    active.current = null
    grant.current = null
    setPrinting(false)
    setChecking(false)
    cover()
  },[cover])

  useLayoutEffect(() => {
    // A new projection, role or placement cannot inherit permission from
    // a previously displayed sheet or from a check still in flight.
    if (previous.current && (blocked || previous.current !== scope)) invalidate()
    if (!blocked) previous.current = scope
  },[blocked,scope,invalidate])
  useLayoutEffect(() => () => {
    active.current?.abort()
    active.current = null
    grant.current = null
  },[])

  const retryCheck = useCallback(async () => {
    invalidate()
    setIssue('')
    setChecking(true)
    try {
      await refresh()
      reload.current()
    } catch {
      // The parish error banner is behind this dialog. Keep the recovery
      // action here until the office can be reached again.
      setIssue(unavailableVisit)
    } finally { setChecking(false) }
  },[invalidate,refresh])

  useEffect(() => {
    const hide = () => flushSync(invalidate)
    const visibility = () => { if (document.visibilityState !== 'visible') hide() }
    const changed = () => {
      hide()
      if (document.visibilityState === 'visible') void retryCheck()
    }
    const offline = () => { hide(); setIssue(unavailableVisit) }
    const beforePrint = () => {
      if (!grant.current) {
        if (active.current) invalidate()
        return
      }
      if (grant.current.used || document.visibilityState !== 'visible') endPrint()
      else grant.current.used = true
    }
    let channel:BroadcastChannel | undefined
    try {
      channel = new BroadcastChannel(referenceChannel)
      channel.onmessage = event => { if (event.data === 'refresh') changed() }
    } catch { /* The server check is still required on every action. */ }
    window.addEventListener('beforeprint',beforePrint)
    window.addEventListener('afterprint',endPrint)
    window.addEventListener('pagehide',hide)
    window.addEventListener('offline',offline)
    document.addEventListener('visibilitychange',visibility)
    return () => {
      channel?.close()
      window.removeEventListener('beforeprint',beforePrint)
      window.removeEventListener('afterprint',endPrint)
      window.removeEventListener('pagehide',hide)
      window.removeEventListener('offline',offline)
      document.removeEventListener('visibilitychange',visibility)
    }
  },[endPrint,invalidate,retryCheck])

  async function authorize(action:'print' | (()=>void)) {
    if (active.current || grant.current || blocked || !entries.length || document.visibilityState !== 'visible' ||
        role !== context.role || state.tenantId !== context.tenantId) return
    const check = new AbortController()
    const path = location.pathname
    const current = () => !check.signal.aborted && document.visibilityState === 'visible' &&
      location.pathname === path && !!document.querySelector('dialog.rem-preview[open]')
    active.current = check
    const timeout = window.setTimeout(() => {
      if (active.current === check) { invalidate(); setIssue(unavailableVisit) }
    },15000)
    setIssue('')
    setChecking(true)
    try {
      await confirmVisit(context,entries,day,check.signal)
      if (!current()) { if (!check.signal.aborted) invalidate(); return }
      if (action !== 'print') { action(); return }

      // Native print cannot wait for a network check. Keep its separate
      // print tree empty except during this one verified print call.
      const ticket = {used:false}
      grant.current = ticket
      try {
        flushSync(() => { setChecking(false); setPrinting(true) })
        if (grant.current === ticket && current()) window.print()
      } finally { endPrint() }
    } catch (error) {
      if (check.signal.aborted) return
      cover()
      setIssue(error instanceof Error && error.message === changedVisit ? changedVisit : unavailableVisit)
    } finally {
      window.clearTimeout(timeout)
      if (active.current === check) {
        active.current = null
        setChecking(false)
      }
    }
  }
  return {authorize,checking,printing,issue,retryCheck}
}
