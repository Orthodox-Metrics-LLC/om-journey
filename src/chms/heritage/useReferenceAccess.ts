import { useCallback, useEffect, useRef, useState } from 'react'
import { referenceChannel } from '../reference-channel'
import { useChms } from '../api'
import type { ChmsRow } from '../core'

type Check = {
  id:string
  scope:string
  externalId?:string
  pending?:boolean
  error?:string
}

export function useReferenceAccess() {
  const { role, context, state, refresh } = useChms()
  const [check, setCheck] = useState<Check>()
  const controller = useRef<AbortController | null>(null)
  const scope = [role,context.actorId,context.tenantId,state.revision].join('/')
  const selected = check?.scope === scope && role === context.role ? check : undefined
  const hide = useCallback(() => {
    controller.current?.abort()
    controller.current = null
    setCheck(undefined)
  }, [])

  useEffect(() => {
    const onReturn = () => {
      hide()
      if (document.visibilityState === 'visible') void refresh().catch(() => {})
    }
    let channel: BroadcastChannel | undefined
    try {
      channel = new BroadcastChannel(referenceChannel)
      channel.onmessage = event => { if (event.data === 'refresh') onReturn() }
    } catch { /* Browsers without channels also revalidate on return. */ }
    window.addEventListener('blur',hide)
    window.addEventListener('pagehide',hide)
    window.addEventListener('beforeprint',hide)
    document.addEventListener('visibilitychange',onReturn)
    return () => {
      controller.current?.abort()
      channel?.close()
      window.removeEventListener('blur',hide)
      window.removeEventListener('pagehide',hide)
      window.removeEventListener('beforeprint',hide)
      document.removeEventListener('visibilitychange',onReturn)
    }
  }, [hide,refresh,scope])

  useEffect(() => {
    if (!selected?.externalId) return
    const timer = window.setTimeout(hide, 45_000)
    return () => window.clearTimeout(timer)
  },[selected,hide])

  const reveal = async (row: ChmsRow) => {
    hide()
    if (role !== context.role || document.visibilityState !== 'visible' ||
        row.status !== 'linked' || row.tenantId !== context.tenantId) return
    const request = new AbortController()
    controller.current = request
    const id = row.id
    setCheck({id,scope,pending:true})
    const timer = window.setTimeout(() => request.abort(),10_000)
    try {
      const response = await fetch('/api/chms/reference', {
        headers:{'X-OM-Demo-Role':role,'X-OM-Tenant':context.tenantId,'X-OM-Reference':id},
        cache:'no-store',signal:request.signal,
      })
      if (!response.ok) throw new Error()
      const data = await response.json()
      if (!data.demo || data.role !== role || data.tenantId !== context.tenantId ||
          data.id !== id || data.personId !== row.personId || data.type !== row.type ||
          !Number.isSafeInteger(data.revision) || data.revision < state.revision ||
          typeof data.externalId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(data.externalId)) throw new Error()
      if (request.signal.aborted || controller.current !== request || document.visibilityState !== 'visible') return
      setCheck({id,scope,externalId:data.externalId})
    } catch {
      if (controller.current === request) setCheck({id,scope,error:'Could not verify access. Refresh or try again.'})
    } finally {
      window.clearTimeout(timer)
      if (controller.current === request) controller.current = null
    }
  }

  return { selected, hide, reveal }
}
