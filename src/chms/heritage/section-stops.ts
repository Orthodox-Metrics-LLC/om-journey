import type { GraveLocation, GravePlan } from './remembrance'

type Stop = { location: GraveLocation }
type Pin = { left:number; top:number }

// Only combine locations from one already verified drawing. A section name,
// plot label or approximate position can never create a second marker.
function layout(plan:GravePlan) {
  return JSON.stringify([plan.width,plan.height,plan.gate,plan.paths,plan.outlines])
}

export function sectionPins(stops:Stop[]) {
  const first = stops[0]?.location
  const plan = first?.plan
  if (stops.length < 2 || !first?.section || !plan || !(plan.width > 0 && plan.height > 0)) return
  const base = layout(plan)
  const pins:Pin[] = []
  for (const {location} of stops) {
    const drawing = location.plan
    if (!drawing || location.section !== first.section || layout(drawing) !== base) return
    const marker = drawing.outlines[drawing.focus]
    if (!marker || !Number.isInteger(drawing.focus)) return
    const left = (marker.x + marker.w / 2) / plan.width
    const top = (marker.y + marker.h / 2) / plan.height
    // Keep a finger-sized target on a 226px drawing, the smallest displayed.
    // Close neighbours and edge markers retain their individual plans.
    const margin = 22 / 226
    const ratio = plan.height / plan.width
    if (![left,top,ratio].every(Number.isFinite) || left < margin || 1-left < margin ||
      Math.min(top,1-top)*ratio < margin ||
      pins.some(pin => Math.abs(pin.left-left) < 2*margin && Math.abs(pin.top-top)*ratio < 2*margin)) return
    pins.push({left,top})
  }
  return {plan,pins}
}

export function sectionGroups<T extends Stop>(stops:T[]) {
  const bySection = new Map<string,T[]>()
  for (const stop of stops) {
    const group = bySection.get(stop.location.section) ?? []
    group.push(stop)
    bySection.set(stop.location.section,group)
  }
  return [...bySection].map(([section,items]) => ({section,items,drawing:sectionPins(items)}))
}
