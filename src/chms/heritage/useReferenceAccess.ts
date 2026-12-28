import { useCallback, useEffect, useRef, useState } from 'react'
import { referenceChannel } from '../reference-channel'
import { useChms } from '../api'
import { businessDate, DEMO_DATE, type ChmsRow } from '../core'
import { reviewableLink, type RegisterPreview } from './register'

type Check = {
  id:string
  scope:string
  requestId?:string
  preview?:RegisterPreview
  externalId?:string
  pending?:boolean
  error?:string
}

function validPreview(preview: RegisterPreview, row: ChmsRow, request: ChmsRow) {
  const { card, previous } = preview
  if (preview.requestId !== request.id || (previous !== null && (previous.requestId !== request.id ||
      !['reviewed','follow_up'].includes(previous.outcome)))) return false
  if (card === null) return true
  if (!card || typeof card.name !== 'string' || !card.name.trim() || businessDate(card.date) > DEMO_DATE) return false
  if (card.kind === 'marriage') return row.type === 'marriage' && ['bride','groom'].includes(card.party)
  return businessDate(card.birthDate) <= card.date && (card.kind === 'chrismation' ? row.type === 'chrismation' :
    row.type === 'baptism' && ['baptism','reception','baptism_and_chrismation'].includes(card.kind))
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
    if (!selected?.externalId && !selected?.preview) return
    const timer = window.setTimeout(hide, 45_000)
    return () => window.clearTimeout(timer)
  },[selected,hide])

  const reveal = async (row: ChmsRow, review?:ChmsRow) => {
    hide()
    if (role !== context.role || document.visibilityState !== 'visible' ||
        row.status !== 'linked' || row.tenantId !== context.tenantId ||
        review && (role !== 'priest' || !reviewableLink(row, review))) return
    const request = new AbortController()
    controller.current = request
    const id = row.id
    const target = {id,scope,requestId:review?.id}
    setCheck({...target,pending:true})
    const timer = window.setTimeout(() => request.abort(),10_000)
    try {
      const response = await fetch(review ? '/api/chms/register-preview' : '/api/chms/reference', {
        headers:{'X-OM-Demo-Role':role,'X-OM-Tenant':context.tenantId,'X-OM-Reference':id,
          ...(review ? {'X-OM-Request':review.id,'X-OM-Person':row.personId} : {})},
        cache:'no-store',signal:request.signal,
      })
      if (!response.ok) throw new Error()
      const data = await response.json()
      if (data.demo !== true || data.role !== role || data.tenantId !== context.tenantId ||
          data.id !== id || data.personId !== row.personId || data.type !== row.type ||
          !Number.isSafeInteger(data.revision) || data.revision < state.revision) throw new Error()
      if (request.signal.aborted || controller.current !== request || document.visibilityState !== 'visible') return
      if (review) {
        if (data.revision !== state.revision || !validPreview(data, row, review)) throw new Error()
        setCheck({...target, preview:{card:data.card, previous:data.previous, requestId:review.id}})
      } else {
        if (typeof data.externalId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(data.externalId)) throw new Error()
        setCheck({...target,externalId:data.externalId})
      }
    } catch {
      if (controller.current === request) setCheck({...target,error:'Could not verify access. Refresh or try again.'})
    } finally {
      window.clearTimeout(timer)
      if (controller.current === request) controller.current = null
    }
  }

  return { selected, hide, reveal }
}
