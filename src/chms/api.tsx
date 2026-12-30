import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import ParishOpening, { type OpeningIssue } from './ParishOpening'
import { type ChmsState, type ChmsContext, type ChmsRole, type CommandResult, ChmsError, COLLECTION_NAMES, DEMO_TENANT, demoContext, ROLE_IDS } from './core'
import { ServiceHandoff } from './member/CertificateHandoff'
import { notifyReferenceChange } from './reference-channel'
import { notifyWork } from './home/work-signal'

export interface ChmsApi {
  state: ChmsState
  context: ChmsContext
  role: ChmsRole
  busy: boolean
  error: string
  notice: string
  command: (action: string, payload: Record<string, any>, commandId?: string) => Promise<CommandResult>
  refresh: () => Promise<void>
  checkWork: (signal:AbortSignal, entering?:boolean, ready?:()=>boolean) => Promise<'current' | 'changed' | 'superseded'>
  setRole: (role: ChmsRole) => void
  clearNotice: () => void
}

const ApiContext = createContext<ChmsApi | null>(null)
export function useChms(): ChmsApi {
  const context = useContext(ApiContext)
  if (!context) throw new Error('ChMS API provider is not ready.')
  return context
}
// Same role preview for all local reads, drafts and commands. This is not authentication.
export const demoHeaders = (role: ChmsRole) => ({ 'X-OM-Demo-Role': role, 'X-OM-Tenant': DEMO_TENANT })
export function requestId(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}
export function ChmsProvider({ children }: { children: React.ReactNode }) {
  const [role, updateRole] = useState<ChmsRole>(() => {
    const saved = sessionStorage.getItem('omj-chms-demo-role')
    return ROLE_IDS.includes(saved as ChmsRole) ? saved as ChmsRole : 'administrator'
  })
  // One provider lifetime per role, including A → B → A. The loading screen
  // replaces the prior workspace before any child can render in the new role.
  return <RoleProvider key={role} role={role} updateRole={updateRole}>{children}</RoleProvider>
}

type Projection = Pick<ChmsApi, 'state' | 'context'>

function affectsAccess(action: string, payload: Record<string, unknown>) {
  switch (action) {
    case 'orthodox.linkReference':
    case 'orthodox.revokeReference':
    case 'orthodox.reviewReference':
    case 'orthodox.reviewRequest':
    case 'orthodox.connectMemorial':
    case 'orthodox.disconnectMemorial':
    case 'orthodox.replyRequest':
    case 'orthodox.cancelRequest':
    case 'people.merge':
    case 'people.addPerson':
    case 'people.createFamily': return true
    case 'people.welcomeHousehold': return Array.isArray(payload.members) && payload.members.length > 0
    // Invalidate the profile half of an open register comparison too.
    case 'people.savePerson': return ['householdId','status','firstName','lastName','birthDate','deceasedDate'].some(field => field in payload)
    case 'people.reviewCorrection': return payload.decision === 'approve'
    case 'people.import': return payload.reviewOnly !== true
    default: return false
  }
}

function RoleProvider({ role, updateRole, children }: {
  role: ChmsRole; updateRole: (next: ChmsRole) => void; children: React.ReactNode
}) {
  const [issue,report] = useState<OpeningIssue>()
  const opening = useRef<AbortController | null>(null)
  const [projection, show] = useState<Projection>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const latest = useRef<Projection | undefined>(undefined)
  const viewTag = useRef('')
  const firstRead = useRef<{ path:string; at:number } | null>(null)
  const sequence = useRef(0)
  const pending = useRef(0)
  const lifetime = useRef<AbortController | null>(null)

  // A later arrival need not be newer. Both reads and command responses carry
  // a server revision, and the context must always travel with that revision.
  const publish = useCallback(({ state, context }: Projection, quiet = false) => {
    const expected = demoContext(role)
    if (context?.role !== role || context.tenantId !== expected.tenantId || context.actorId !== expected.actorId ||
        context.personId !== expected.personId || context.householdId !== expected.householdId ||
        state?.tenantId !== expected.tenantId || !Number.isSafeInteger(state.revision) || state.revision < 0 ||
        state.schemaVersion !== 1 || !state.settings || !Array.isArray(state.audit) ||
        COLLECTION_NAMES.some(name => !Array.isArray(state.collections?.[name]))) {
      throw new Error('Unable to verify this parish view. Please try again.')
    }
    const previous = latest.current
    if (previous && state.revision < previous.state.revision) return false
    viewTag.current = ''
    const next = { state, context }
    // A restart can replace a demo store at the same revision. Keep object
    // identity only for identical background checks. Commands and manual
    // refreshes must publish a fresh snapshot for calendar and bulletin reviews.
    if (quiet && previous && state.revision === previous.state.revision &&
        JSON.stringify(previous) === JSON.stringify(next)) return true
    latest.current = next
    show(next)
    return true
  }, [role])

  const load = useCallback(async () => {
    const lifetimeSignal = lifetime.current?.signal
    const initial = !latest.current
    if (initial && opening.current && !opening.current.signal.aborted) return
    const attempt = ++sequence.current
    const first = initial ? new AbortController() : undefined
    const stop = () => first?.abort()
    let timer:number | undefined
    if (first) {
      opening.current = first
      report(undefined)
      lifetimeSignal?.addEventListener('abort',stop,{once:true})
      timer = window.setTimeout(stop,20000)
    }
    let problem:OpeningIssue = 'unavailable'
    try {
      const response = await fetch('/api/chms/state', {
        headers: demoHeaders(role), cache: 'no-store',
        signal:first?.signal ?? lifetimeSignal,
      })
      if (response.status === 401 || response.status === 403) problem = 'unverified'
      else if (response.headers.get('Content-Type')?.includes('text/html')) problem = 'address'
      if (initial && (!response.ok || problem === 'address')) throw new Error('Parish service unavailable.')
      const data = await response.json()
      if (lifetimeSignal?.aborted) return
      if (first?.signal.aborted) throw new Error('Parish service timed out.')
      if (!response.ok) throw new Error(data.error ?? 'Local ChMS API could not be loaded.')
      problem = 'unverified'
      if (publish(data)) {
        if (initial) firstRead.current = {path:window.location.pathname === '/' ? '/parish' : window.location.pathname,at:performance.now()}
        viewTag.current = response.headers.get('ETag') ?? ''
        if (attempt === sequence.current) setError('')
      }
    } catch (reason) {
      if (lifetimeSignal?.aborted || attempt !== sequence.current) return
      if (initial) {
        // A gateway can return arbitrary HTML or internal details. Only show
        // a known recovery message before a parish role has been verified.
        report(!navigator.onLine ? 'offline' : first?.signal.aborted ? 'timeout' : problem)
        return
      }
      setError(reason instanceof Error ? reason.message : 'Local ChMS API could not be loaded.')
      throw reason
    } finally {
      if (first) {
        if (opening.current === first) opening.current = null
        lifetimeSignal?.removeEventListener('abort',stop)
        window.clearTimeout(timer)
      }
    }
  }, [publish, role])

  useEffect(() => {
    const controller = new AbortController()
    lifetime.current = controller
    void load().catch(() => {})
    return () => controller.abort()
  }, [load])

  // A quiet queue check must never acknowledge, mask or overwrite an
  // in-flight command, manual refresh, receipt or error from the operator.
  const checkWork = useCallback<ChmsApi['checkWork']>(async (signal, entering, ready) => {
    const boot = firstRead.current
    firstRead.current = null
    if (entering && boot?.path === window.location.pathname && performance.now()-boot.at < 2000) return 'current'
    const version = sequence.current
    const active = () => !signal.aborted && !lifetime.current?.signal.aborted &&
      !pending.current && version === sequence.current && (!ready || ready())
    if (!active()) return 'superseded'
    const before = latest.current
    const tag = viewTag.current
    const response = await fetch('/api/chms/state', {
      headers:{...demoHeaders(role), ...(tag && {'If-None-Match':tag})},
      cache:'no-store', signal,
    })
    if (!active()) return 'superseded'
    if (latest.current !== before) return 'changed'
    if (response.status === 304 && tag && response.headers.get('ETag') === tag) return 'current'
    if (!response.ok) throw new Error('Queue check unavailable.')
    const data = await response.json()
    if (!active()) return 'superseded'
    if (latest.current !== before) return 'changed'
    if (!publish(data,true)) throw new Error('The parish returned an older view.')
    viewTag.current = response.headers.get('ETag') ?? ''
    return before === latest.current ? 'current' : 'changed'
  }, [publish,role])

  const command: ChmsApi['command'] = async (action, payload, commandId = requestId()) => {
    if (lifetime.current?.signal.aborted) throw new Error('This parish view is no longer active.')
    const attempt = ++sequence.current
    pending.current++
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/chms/command', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...demoHeaders(role) },
        body: JSON.stringify({ action, payload, commandId }),
      })
      const data = await response.json()
      if (!response.ok) throw new ChmsError(response.status, data.error ?? 'The parish action was rejected.')
      const current = publish(data)
      notifyWork(action)
      if (affectsAccess(action, payload)) notifyReferenceChange()
      // An invitation or roster change should not interrupt a visit or a print review.
      if (action === 'ministries.roster' || (action === 'ministries.update' && 'leaderPersonId' in payload) ||
          (action === 'ministries.reviewApplication' && payload.decision === 'approve')) notifyReferenceChange('team-refresh')
      if (['ministries.assign','ministries.respond','events.create','events.publish','events.scheduleNext',
        'events.register','events.checkIn','events.undoCheckIn','events.cancelRegistration',
        'events.payRegistration','events.invite','events.setScope'].includes(action)) notifyReferenceChange('event-refresh')
      if (current && attempt === sequence.current && action !== 'operations.syncCatalog') setNotice(data.result.message)
      return data.result
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'The parish action was rejected.'
      if (attempt === sequence.current) setError(message)
      throw reason instanceof Error ? reason : new Error(message)
    } finally {
      pending.current--
      setBusy(pending.current > 0)
    }
  }

  const setRole = (next: ChmsRole) => {
    if (pending.current || role === next || lifetime.current?.signal.aborted) return
    sessionStorage.setItem('omj-chms-demo-role', next)
    updateRole(next)
  }
  if (!projection) return <ParishOpening issue={issue} retry={load}/>
  return <ApiContext.Provider value={{
    ...projection, role, busy, error, notice, command, refresh: load, checkWork, setRole,
    clearNotice: () => { setNotice(''); setError('') },
  }}><ServiceHandoff>{children}</ServiceHandoff></ApiContext.Provider>
}
