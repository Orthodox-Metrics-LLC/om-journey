import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { Button, Notice } from '../components/omj'
import { ChmsState, ChmsContext, ChmsRole, CommandResult, demoContext, ROLE_IDS } from './core'
export interface ChmsApi { state: ChmsState; context: ChmsContext; role: ChmsRole; busy: boolean; error: string; notice: string; command: (action: string, payload: Record<string, any>, commandId?: string) => Promise<CommandResult>; refresh: () => Promise<void>; setRole: (role: ChmsRole) => void; clearNotice: () => void }
const ApiContext = createContext<ChmsApi | null>(null)
export function useChms(): ChmsApi { const context = useContext(ApiContext); if (!context) throw new Error('ChMS API provider is not ready.'); return context }
export function requestId(): string { const bytes = new Uint8Array(16); crypto.getRandomValues(bytes); return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('') }
export function ChmsProvider({ children }: { children: React.ReactNode }) {
  const [role, updateRole] = useState<ChmsRole>(() => { const saved = sessionStorage.getItem('omj-chms-demo-role'); return ROLE_IDS.includes(saved as ChmsRole) ? saved as ChmsRole : 'administrator' })
  const [state, updateState] = useState<ChmsState | null>(null)
  const [context, updateContext] = useState<ChmsContext>(demoContext(role))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const activeRole = useRef(role); activeRole.current = role
  const load = useCallback(async () => {
    const requestedRole = role
    try { const response = await fetch('/api/chms/state', { headers: { 'X-OM-Demo-Role': role, 'X-OM-Tenant': '1' }, cache: 'no-store' }); const data = await response.json(); if (!response.ok) throw new Error(data.error ?? 'Local ChMS API could not be loaded.'); if (requestedRole !== activeRole.current) return; updateState(data.state); updateContext(data.context); setError('') }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Local ChMS API could not be loaded.'); throw reason }
  }, [role])
  useEffect(() => { updateState(null); void load().catch(() => {}); }, [load])
  const command = async (action: string, payload: Record<string, any>, commandId = requestId()): Promise<CommandResult> => {
    setBusy(true); setError(''); setNotice('')
    const requestedRole = role
    try {
      const response = await fetch('/api/chms/command', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-OM-Demo-Role': role, 'X-OM-Tenant': '1' }, body: JSON.stringify({ action, payload, commandId }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error ?? 'The parish action was rejected.')
      if (requestedRole === activeRole.current) { updateState(data.state); updateContext(data.context); setNotice(action === 'operations.syncCatalog' ? '' : data.result.message) }
      return data.result
    } catch (reason) { const message = reason instanceof Error ? reason.message : 'The parish action was rejected.'; setError(message); throw new Error(message) }
    finally { setBusy(false) }
  }
  const setRole = (next: ChmsRole) => { if (busy) return; sessionStorage.setItem('omj-chms-demo-role', next); updateRole(next); setNotice(''); setError('') }
  if (!state) return <div className="loading-screen"><span className="brand-mark">OM</span><p>Opening the fictional parish ChMS…</p>{error && <><Notice tone="danger" title="Local ChMS API needs attention">{error}</Notice><Button onClick={() => { void load().catch(() => {}) }}>Retry</Button></>}</div>
  return <ApiContext.Provider value={{ state, context, role, busy, error, notice, command, refresh: load, setRole, clearNotice: () => { setNotice(''); setError('') } }}>{children}</ApiContext.Provider>
}
