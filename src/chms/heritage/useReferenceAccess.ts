import { useCallback, useEffect, useRef, useState } from 'react'
import { referenceChannel } from '../reference-channel'
import { useChms } from '../api'
import { go } from '../ui'
import { canAskAboutRecord } from './records-question'
import { useCertificateStart, useRecordsQuestionStart } from '../member/CertificateHandoff'
import { canRequestCopy } from './certificate'
import { businessDate, DEMO_DATE, type ChmsRow } from '../core'
import { reviewableLink, type RegisterPreview } from './register'

type Check = {
  id:string
  scope:string
  requestId?:string
  preview?:RegisterPreview
  externalId?:string
  pending?:boolean
  copy?:boolean
  asking?:boolean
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
  const { role, context, state, refresh, checkWork, busy } = useChms()
  const startCertificate = useCertificateStart()
  const startQuestion = useRecordsQuestionStart()
  const [listChanged, reportChange] = useState(false)
  const [check, setCheck] = useState<Check>()
  const controller = useRef<AbortController | null>(null)
  const household = role !== 'priest'
  const [listStatus, setListStatus] = useState<'checking'|'ready'|'offline'>(household ? 'checking' : 'ready')
  const listing = useRef<AbortController | null>(null)
  const scopeAt = (revision: number) => [role,context.actorId,context.tenantId,revision].join('/')
  const scope = scopeAt(state.revision)
  const selected = check?.scope === scope && role === context.role ? check : undefined
  const hide = useCallback(() => {
    controller.current?.abort()
    controller.current = null
    setCheck(undefined)
    reportChange(false)
  }, [])

  // A household can enter from a page that wasn't listening for withdrawals.
  // Verify the projection before rendering even the register type or subject.
  const checkList = useCallback(async (entering = false, denied = false) => {
    hide()
    listing.current?.abort()
    listing.current = null
    setListStatus('checking')
    if (document.hidden) return
    const request = new AbortController()
    listing.current = request
    const timer = window.setTimeout(() => request.abort(),10_000)
    try {
      const result = await checkWork(request.signal,entering)
      if (listing.current !== request) return
      if (request.signal.aborted || result === 'superseded' || (denied && result === 'current')) throw new Error()
      setListStatus('ready')
      if (denied) reportChange(true)
    } catch {
      if (listing.current === request) setListStatus('offline')
    } finally {
      window.clearTimeout(timer)
      if (listing.current === request) listing.current = null
    }
  },[checkWork,hide])

  useEffect(() => () => {
    controller.current?.abort()
    controller.current = null
  },[scope])

  useEffect(() => {
    const onReturn = () => {
      if (household) { void checkList(); return }
      hide()
      if (document.visibilityState === 'visible') void refresh().catch(() => {})
    }
    const restored = (event:PageTransitionEvent) => { if (event.persisted) onReturn() }
    const cancelPending = () => { if (controller.current) hide() }
    let channel: BroadcastChannel | undefined
    try {
      channel = new BroadcastChannel(referenceChannel)
      channel.onmessage = event => { if (event.data === 'refresh') onReturn() }
    } catch { /* Browsers without channels also revalidate on return. */ }
    window.addEventListener('blur',hide)
    window.addEventListener('pagehide',hide)
    window.addEventListener('pageshow',restored)
    window.addEventListener('beforeprint',hide)
    window.addEventListener('omj:before-route', cancelPending)
    window.addEventListener('popstate', cancelPending)
    document.addEventListener('visibilitychange',onReturn)
    // Don't start a read if this view is replaced during the same mount.
    let mounted = true
    if (household) queueMicrotask(() => { if (mounted) void checkList(true) })
    return () => {
      mounted = false
      listing.current?.abort()
      listing.current = null
      channel?.close()
      window.removeEventListener('blur',hide)
      window.removeEventListener('pagehide',hide)
      window.removeEventListener('pageshow',restored)
      window.removeEventListener('beforeprint',hide)
      window.removeEventListener('omj:before-route', cancelPending)
      window.removeEventListener('popstate', cancelPending)
      document.removeEventListener('visibilitychange',onReturn)
    }
  }, [hide,refresh,household,checkList])

  useEffect(() => {
    if (!selected?.externalId && !selected?.preview) return
    const timer = window.setTimeout(hide, 45_000)
    return () => window.clearTimeout(timer)
  },[selected,hide])

  const mayAsk = (row: ChmsRow) => canAskAboutRecord(state, context, row)
  const ask = async (row: ChmsRow) => {
    hide()
    if (busy || role !== context.role || document.visibilityState !== 'visible' || !mayAsk(row)) return
    const request = new AbortController()
    controller.current = request
    const target = {id:row.id,scope,asking:true}
    setCheck({...target,pending:true})
    const timer = window.setTimeout(() => request.abort(),10_000)
    try {
      // Check the same projected list the reader saw, without requesting,
      // disclosing or sending a register key or even a reference ID.
      const result = await checkWork(request.signal)
      if (controller.current !== request || document.visibilityState !== 'visible') return
      if (result === 'changed') {
        setCheck(undefined)
        reportChange(true)
        return
      }
      if (request.signal.aborted || result !== 'current') throw new Error()
      hide()
      go('/my-parish/requests/contact',startQuestion)
    } catch {
      if (controller.current === request) setCheck({...target,error:'We couldn’t check your shared records. Try again.'})
    } finally {
      window.clearTimeout(timer)
      if (controller.current === request) controller.current = null
    }
  }

  const mayRequestCopy = (row: ChmsRow) => canRequestCopy(state, context, row)
  const verify = async (row: ChmsRow, review?:ChmsRow, copy = false) => {
    hide()
    if (role !== context.role || document.visibilityState !== 'visible' ||
        row.status !== 'linked' || row.tenantId !== context.tenantId ||
        copy && !mayRequestCopy(row) ||
        review && (role !== 'priest' || !reviewableLink(row, review))) return
    const request = new AbortController()
    controller.current = request
    const id = row.id
    const target = {id,scope,requestId:review?.id,copy}
    setCheck({...target,pending:true})
    const timer = window.setTimeout(() => request.abort(),10_000)
    try {
      const endpoint = copy ? '/api/chms/reference/certificate' : review ? '/api/chms/register-preview' : '/api/chms/reference'
      const response = await fetch(endpoint, {
        headers:{'X-OM-Demo-Role':role,'X-OM-Tenant':context.tenantId,'X-OM-Reference':id,
          ...(review ? {'X-OM-Request':review.id,'X-OM-Person':row.personId} : {})},
        cache:'no-store',signal:request.signal,
      })
      if (household && controller.current === request && [401,403,404].includes(response.status)) {
        void checkList(false,true)
        return
      }
      if (!response.ok) throw new Error()
      const data = await response.json()
      if (data.demo !== true || data.role !== role || data.tenantId !== context.tenantId ||
          data.personId !== row.personId ||
          !Number.isSafeInteger(data.revision) || data.revision < state.revision) throw new Error()
      if (request.signal.aborted || controller.current !== request || document.visibilityState !== 'visible') return
      if (copy) {
        if (data.type !== 'certificate') throw new Error()
        if (data.revision !== state.revision) {
          // The person or household may have changed since this card loaded.
          // Only a card that remains authorized can show the retry prompt.
          setCheck({ ...target, scope:scopeAt(data.revision), error:'The parish details changed. Check the name and try again.' })
          void refresh().catch(() => {})
          return
        }
        hide()
        go('/my-parish/requests/service', () => startCertificate(row.personId))
        return
      }
      if (data.id !== id || data.type !== row.type) throw new Error()
      if (review) {
        if (data.revision !== state.revision || !validPreview(data, row, review) ||
            (row.reviewedFor?.includes(review.id) && !data.previous)) throw new Error()
        setCheck({...target, preview:{card:data.card, previous:data.previous, requestId:review.id}})
      } else {
        if (typeof data.externalId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(data.externalId)) throw new Error()
        setCheck({...target,externalId:data.externalId})
      }
    } catch {
      if (controller.current === request) {
        setCheck({...target,error:'Could not verify access. Refresh or try again.'})
        if (copy) void refresh().catch(() => {})
      }
    } finally {
      window.clearTimeout(timer)
      if (controller.current === request) controller.current = null
    }
  }

  const reveal = (row: ChmsRow, review?: ChmsRow) => verify(row, review)
  const requestCopy = (row: ChmsRow) => verify(row, undefined, true)
  return { selected, hide, reveal, mayRequestCopy, requestCopy, mayAsk, ask, listChanged, listStatus, retryList:() => void checkList() }
}
