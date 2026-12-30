import { useEffect, useMemo, useRef, useState } from 'react'
import { demoHeaders, useChms } from '../../chms/api'
import { ROLE_LABELS } from '../../chms/core'
import { useDemo } from '../../data/DemoContext'
import ProductOperator, { type OperatorResult } from './ProductOperator'
import { operationsActions } from './journey-operations'
import { parishActions } from './journey-parish'

export default function JourneyOperator({ parish }: { parish: boolean }) {
  const api = useChms()
  const app = useDemo()
  const [allowed, setAllowed] = useState<Set<string>>(new Set())
  const attempts = useRef(new Map<string, Promise<OperatorResult>>())
  useEffect(() => {
    if (!parish) return
    const pending = new AbortController()
    void fetch('/api/chms/actions', { signal: pending.signal, headers: demoHeaders(api.role), cache: 'no-store' })
      .then(async response => {
        if (!response.ok) return
        const { actions } = await response.json() as { actions: { action: string; demo: boolean }[] }
        if (!pending.signal.aborted) setAllowed(new Set(actions.filter(item => item.demo).map(item => item.action)))
      }).catch(() => { /* Keep unavailable commands hidden. */ })
    return () => pending.abort()
  }, [api.role, parish])
  const actions = useMemo(() =>
    parish ? parishActions(api, allowed) : operationsActions(app, attempts.current), [api, app, parish, allowed])
  if (api.state.settings.demo !== true || !actions.length) return null
  const actor = parish ? ROLE_LABELS[api.role] : app.profile?.display_name
  return <ProductOperator
    product="OM Journey"
    scope={'Fictional preview · ' + actor}
    contextKey={JSON.stringify([api.context.tenantId, api.context.actorId, app.principalId, app.role, app.state.generation, parish])}
    actions={actions}
    plan={async (body, signal) => {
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
  />
}
