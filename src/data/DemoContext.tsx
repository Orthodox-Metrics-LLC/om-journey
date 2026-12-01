import { createContext, useContext } from 'react'
import type { DemoState, JourneyRepository } from './repository.ts'
import type { DemoAuthorizationState } from '../auth/access.ts'
import type { Action, RoleId } from '../auth/role-policy.ts'

export interface DemoContextValue {
  repository: JourneyRepository
  state: DemoState
  authorization: DemoAuthorizationState
  principalId: string
  role: RoleId | null
  profile: { tenant_id: string; principal_id: string; display_name: string } | null
  can: (action: Action) => boolean
  switchPerson: (principalId: string) => boolean
  interaction: { dirty: boolean; busy: boolean }
  setInteraction: (value: { dirty: boolean; busy: boolean }) => void
  refresh: () => void
}

export const DemoContext = createContext<DemoContextValue | null>(null)

export function useDemo() {
  const value = useContext(DemoContext)
  if (!value) throw new Error('useDemo must be used inside DemoContext.')
  return value
}
