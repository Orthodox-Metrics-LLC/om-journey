import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { demoHeaders, useChms } from '../../chms/api'
import { ROLE_LABELS } from '../../chms/core'
import { useDemo } from '../../data/DemoContext'
import ProductOperator, { type OperatorResult } from './ProductOperator'
import { operationsActions } from './journey-operations'
import { parishActions } from './journey-parish'
import ProductGuide, { type GuideInput, type GuideResult } from './ProductGuide'

const guidePath = '/api/chms/ombrain/guide'
async function requestGuide(input: GuideInput, signal: AbortSignal): Promise<GuideResult> {
  const response = await fetch(guidePath, {
    method: 'POST', signal, cache: 'no-store', redirect: 'error', credentials: 'omit',
    headers: { 'Content-Type': 'application/json', 'X-OM-Journey-Guide': '1' },
    body: JSON.stringify(input),
  })
  if (!response.ok) throw Error('Journey guide unavailable')
  return response.json()
}

function PreviewGuide({ contextKey }: { contextKey: string }) {
  const [enabled, setEnabled] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    void fetch(guidePath, { signal: controller.signal, cache: 'no-store', redirect: 'error', credentials: 'omit' })
      .then(async res => {
        const ready = res.ok && (await res.json())?.enabled === true
        if (!controller.signal.aborted) setEnabled(ready)
      }).catch(() => { /* Keep the launcher hidden when the relay is offline. */ })
    return () => controller.abort()
  }, [])
  return enabled ? <div>
    <ProductGuide product="journey" contextKey={contextKey} request={requestGuide} />
    <small> Preview walkthroughs use fictional data only. Leave real parish details out of questions.</small>
  </div> : null
}

export default function JourneyOperator({ parish }: { parish: boolean }) {
  const api = useChms()
  const app = useDemo()
  const [allowed, setAllowed] = useState<Set<string>>(new Set())
  const [catalog, setCatalog] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle')
  const attempts = useRef(new Map<string, Promise<OperatorResult>>())
  const request = useRef<AbortController | null>(null)
  const started = useRef(false)
  useEffect(() => () => request.current?.abort(), [])
  // Pages do not read the action catalog until someone opens the conversation.
  const load = useCallback(() => {
    if (!parish || started.current) return
    started.current = true
    const pending = new AbortController()
    request.current = pending
    setCatalog('loading')
    void fetch('/api/chms/actions', { signal: pending.signal, headers: demoHeaders(api.role), cache: 'no-store' })
      .then(async response => {
        if (!response.ok) throw Error('Journey actions are unavailable.')
        const { actions } = await response.json() as { actions: { action: string; demo: boolean }[] }
        if (pending.signal.aborted) return
        setAllowed(new Set(actions.filter(item => item.demo).map(item => item.action)))
        setCatalog('ready')
      }).catch(() => {
        started.current = false
        if (!pending.signal.aborted) setCatalog('failed')
      })
  }, [api.role, parish])
  const actions = useMemo(() =>
    parish ? parishActions(api, allowed) : operationsActions(app, attempts.current), [api, app, parish, allowed])
  if (api.state.settings.demo !== true || (!parish && !actions.length)) return null
  const unavailable = actions.length ? '' : catalog === 'ready' ? 'No OMBrain actions are available for this role.' :
    catalog === 'failed' ? 'Actions could not be loaded. Close and reopen OMBrain to try again.' : 'Loading available actions…'
  const actor = parish ? ROLE_LABELS[api.role] : app.profile?.display_name
  return <ProductOperator
    product="OM Journey"
    scope={'Fictional preview · ' + actor}
    contextKey={JSON.stringify([api.context.tenantId, api.context.actorId, app.principalId, app.role, app.state.generation, parish])}
    actions={actions}
    inHeader
    onOpen={load}
    plan={async (body, signal) => {
      if (unavailable) return { kind: 'answer', message: unavailable }
      // Only explicit conversation turns are submitted. The planner never receives the projected parish or files.
      const turn = body as { actions: { id: string }[]; text: string; draft?: { actionId: string } }
      const response = await fetch('/api/chms/ombrain/plan', {
        method: 'POST', headers: { ...demoHeaders(api.role), 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...turn, actions: turn.actions.slice(0, 40) }), signal,
      })
      if (response.ok) return response.json()
      if (response.status !== 503) throw Error('Reopen the current Journey workspace.')
      // A disconnected installation still supports selecting an exact named action by voice or text.
      const normalize = (text: string) => text.toLowerCase().replace(/[.!?]$/, '').trim()
      const matches = actions.filter(item => normalize(item.label) === normalize(turn.text))
      if (!turn.draft && matches.length === 1) {
        return { kind: 'draft', actionId: matches[0].id, fields: {}, message: 'Review the details in this local draft.' }
      }
      return { kind: 'answer', message: 'The local model is offline. Choose an action from the menu or say its name exactly.' }
    }}
  >
    {parish && <PreviewGuide contextKey={JSON.stringify([api.context.tenantId, api.context.actorId, api.role])} />}
    {unavailable && <p role="status">{unavailable}</p>}
  </ProductOperator>
}
