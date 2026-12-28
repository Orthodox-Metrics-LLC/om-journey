import { useEffect, useRef } from 'react'
import type { ChmsRow } from '../core'
import { go } from '../ui'

export const receiptPath = (id:string) => '/stewardship/receipts/'+encodeURIComponent(id)
type Origin = {actor:string; path:string; id:string; index:number; top:number}

// Keep the anchor in this workspace. A shared URL or unrelated visit must never
// inherit the last cashier's place, or navigate back to an unrelated page.
export function useDepositReceipt(actor:string, path:string, giftId:string) {
  const origin = useRef<Origin | null>(null)
  const inspect = (gift:ChmsRow, source:HTMLButtonElement) => {
    const target = { actor, path, id:gift.id, index:history.state?.omjRouteIndex, top:source.getBoundingClientRect().top }
    go(receiptPath(gift.id),() => { origin.current = target; return true })
  }
  useEffect(() => {
    const place = origin.current
    if (!place) return
    const index = window.history.state?.omjRouteIndex
    if (place.actor !== actor || index !== place.index || place.path !== path) {
      if (place.actor !== actor || index !== place.index+1 || place.id !== giftId) origin.current = null
      return
    }
    const frame = requestAnimationFrame(() => {
      const target = Array.from(document.querySelectorAll<HTMLButtonElement>('.deposit-gifts [data-receipt]'))
        .find(node => node.dataset.receipt === place.id)
      if (!target) return
      target.focus({preventScroll:true})
      // A new discrepancy can make the count panel taller than it was before.
      const top = Math.max(85,Math.min(place.top,window.innerHeight-54))
      window.scrollBy(0,target.getBoundingClientRect().top-top)
    })
    return () => cancelAnimationFrame(frame)
  },[actor,path,giftId])
  const place = origin.current
  const fromDeposit = !!place && place.actor === actor && place.id === giftId &&
    typeof history !== 'undefined' && history.state?.omjRouteIndex === place.index+1
  return {inspect,fromDeposit,close:() => fromDeposit ? history.back() : go('/stewardship/giving')}
}
