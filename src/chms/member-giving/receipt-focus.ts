import type { ChmsApi } from '../api'
import { memberFundsResource } from '../member/navigation'
import { go } from '../ui'
import type { Gift, PersonalGiving } from './giving'

export type GiftReceipt = Pick<Gift, 'id' | 'receipt'>
type Session = Pick<ChmsApi, 'context' | 'role' | 'refresh'>
const giving = '/my-parish/giving'

// One trip from Funds to the lazily loaded history. No receipt details in
// the route, browser history or storage, even when the destination is slow.
const trips = new WeakMap<Session['refresh'], { target: GiftReceipt; owner: string; at: number }>()
const owner = ({ context: c }: Session) => JSON.stringify([c.tenantId, c.role, c.actorId, c.personId, c.householdId])

export function visibleReceipt({ role, context }: Session, profile: PersonalGiving, target: GiftReceipt) {
  if (!target.receipt || !profile.canSimulate || role !== context.role ||
      profile.person.id !== context.personId || profile.person.householdId !== context.householdId) return
  return profile.history.find(item => item.id === target.id && item.receipt === target.receipt &&
    item.method === 'simulated_online' && (item.status === 'posted' || item.status === 'recorded'))
}

export function openHistoryFromFunds(session: Session, profile: PersonalGiving, target?: GiftReceipt) {
  go(giving, () => {
    trips.delete(session.refresh)
    if (location.pathname === memberFundsResource.path && session.role === 'parishioner' &&
        target && visibleReceipt(session, profile, target)) {
      trips.set(session.refresh, { target, owner: owner(session), at: performance.now() })
    }
    return true
  })
}

export function takeFundsReceipt(session: Session) {
  const trip = trips.get(session.refresh)
  trips.delete(session.refresh)
  if (trip && location.pathname === giving && session.role === 'parishioner' && trip.owner === owner(session) &&
      performance.now() - trip.at < 15000) return trip.target
}
