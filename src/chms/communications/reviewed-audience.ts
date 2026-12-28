import type { ChmsContext, ChmsRow, ChmsState } from '../core'

// A preview can span immutable state updates (saving a draft, someone opting out).
// Keep the upper bound private to the running demo. Restarting the service, a
// different store and a generic state export cannot restore an old review.
type Target = ChmsRow | { channel:string; audienceKind:string; audienceId:string }
type Audience = { target:string; people:Set<string> }
type Review = { expires:number; owner:string; queue:boolean; items:Map<string,Audience> }
const reviews = new WeakMap<ChmsState,Map<string,Review>>()
const ttl = 30 * 60_000
const limit = 48
const owner = ({ tenantId,actorId,role,personId,ministryId }:ChmsContext) =>
  JSON.stringify([tenantId,actorId,role,personId,ministryId])

export function carryAudienceReviews(previous:ChmsState, next:ChmsState) {
  const existing = reviews.get(previous)
  if (!existing) return
  const active = new Map([...existing].filter(([,item]) => item.expires > Date.now()))
  if (active.size) reviews.set(next,active)
}

export function targetKey({channel,audienceKind,audienceId}:Target) {
  return JSON.stringify([channel,audienceKind,audienceId])
}

export function reviewedAudience(target:Target, people:{id:string}[]): Audience {
  return {target:targetKey(target), people:new Set(people.map(row => row.id))}
}

export function rememberReview(state:ChmsState, context:ChmsContext, queue:boolean, items:Map<string,Audience>) {
  const active = reviews.get(state) ?? new Map<string,Review>()
  const id = globalThis.crypto.randomUUID()
  if (active.size >= limit) active.delete(active.keys().next().value!)
  active.set(id,{expires:Date.now() + ttl, owner:owner(context),queue,items})
  reviews.set(state,active)
  return id
}

export function takeReview(state:ChmsState, context:ChmsContext, queue:boolean, id:unknown) {
  if (typeof id !== 'string') return
  const active = reviews.get(state)
  const review = active?.get(id)
  if (!active || !review || review.expires <= Date.now() || review.queue !== queue || review.owner !== owner(context)) return
  // Commands work on their own copy. A failed write leaves the previous
  // state intact, while successful retries use the saved command result.
  active.delete(id)
  return review.items
}
