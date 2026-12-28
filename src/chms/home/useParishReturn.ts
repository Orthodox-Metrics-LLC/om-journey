import { useEffect, useId, useRef, useState } from 'react'
import type { ChmsContext } from '../core'
import type { Category } from './day'

type View = { active: Category | null; expanded: boolean; chosen: string }
type Visit = { scope: string; view: View; link?: string; ordinal: number; action?: string }

// The history entry only receives an opaque key. Keep links in this tab's
// memory, scoped to the signed-in person, and never cache a task or event.
const visits = new Map<string, Visit>()
const empty: View = { active: null, expanded: false, chosen: '' }

export function parishScope(context: ChmsContext) {
  return JSON.stringify([context.tenantId, context.actorId, context.personId, context.role])
}

export function useParishReturn(context: ChmsContext) {
  const root = useRef<HTMLDivElement>(null)
  const key = useId()
  const scope = parishScope(context)
  const [previous] = useState(() => {
    if (typeof window === 'undefined') return undefined
    const entry = visits.get(window.history.state?.omjParishView)
    return entry?.scope === scope ? entry : undefined
  })
  const [view, setView] = useState(previous?.view ?? empty)
  const update = (change: Partial<View>) => setView(current => ({ ...current, ...change }))

  useEffect(() => {
    const save = () => {
      // A popstate notification already points at the destination entry.
      if (window.location.pathname !== '/parish' || !root.current) return
      const focused = document.activeElement
      const target = focused instanceof HTMLElement && root.current.contains(focused) ? focused : null
      const link = target?.getAttribute('href') ?? undefined
      const links = Array.from(root.current.querySelectorAll('a[href]')).filter(node => node.getAttribute('href') === link)
      visits.set(key, { scope, view, link, ordinal: target ? links.indexOf(target) : -1, action: target?.dataset.parishAction })
      if (visits.size > 20) visits.delete(visits.keys().next().value!)
      window.history.replaceState({ ...window.history.state, omjParishView: key }, '')
    }
    window.addEventListener('omj:before-route', save)
    return () => window.removeEventListener('omj:before-route', save)
  }, [key, scope, view])

  useEffect(() => {
    if (!previous || previous.scope !== scope || (!previous.link && !previous.action)) return
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement
      if (!root.current || (active !== document.body && active?.id !== 'journey-workspace')) return
      const links = Array.from(root.current.querySelectorAll<HTMLAnchorElement>('a[href]'))
        .filter(node => node.getAttribute('href') === previous.link)
      const action = Array.from(root.current.querySelectorAll<HTMLButtonElement>('[data-parish-action]'))
        .find(node => node.dataset.parishAction === previous.action)
      const target = links[previous.ordinal] ?? links[0] ?? action ?? root.current.querySelector<HTMLElement>('[aria-pressed="true"]')
      target?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [previous, scope])

  return { root, view, update }
}
