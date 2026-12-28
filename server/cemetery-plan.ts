import type { GravePlan, PlanRect } from '../src/chms/heritage/remembrance'

// This fixture models Cemetery's centre-rotated design boxes. It is a section
// plan, not a geographical map. The approval and location fields below belong
// to this demo adapter. They are not claims about a live Cemetery API.
type Marker = PlanRect & {
  kind: 'grave'
  id: string
  registerRecordIds?: number[]
  placement?: { rowNo: string; plotNumber: string; grave: string }
}
export type Section = {
  tenantId: string
  sectionCode: string
  approved: boolean
  frame: { width: number; height: number }
  gate: number
  paths: PlanRect[]
  items: Marker[]
}

type RecordLocation = {
  personId: number
  markerId?: string
  sectionCode: string
  rowNo: string
  plotNumber: string
  grave: string
}

const rect = (x:number, y:number, w:number, h:number, rotation = 0): PlanRect => ({ x, y, w, h, rotation })

function sampleSection(sectionCode: string, prefix: string, tilt: number): Section {
  // Empty outlines are static design objects, without names, register
  // references, occupancy or availability for the surrounding plots.
  const items = Array.from({ length: 48 }, (_, i): Marker => {
    const col = i % 8
    const row = Math.floor(i / 8)
    return { kind: 'grave', id: prefix + (i + 1),
      ...rect(31 + col * 42 + (col >= 4 ? 40 : 0), 24 + row * 37 + (row >= 3 ? 29 : 0), 22, 24, tilt) }
  })
  return {
    tenantId: '1', sectionCode, approved: true,
    frame: { width: 418, height: 306 }, gate: 209,
    paths: [rect(191, 0, 36, 306), rect(0, 133, 418, 21)], items,
  }
}

const george = sampleSection('St. George', 'sg-', 0)
george.items[25].placement = { rowNo: '4', plotNumber: '18', grave: 'B' }
george.items[38].placement = { rowNo: '5', plotNumber: '9', grave: 'A' }
const cross = sampleSection('Holy Cross', 'hc-', -8)
cross.items[13].placement = { rowNo: '2', plotNumber: '11', grave: 'A' }
cross.items[13].registerRecordIds = [184]
export const sampleSections = [george, cross]

function inside(box: PlanRect, width: number, height: number) {
  if (!box) return false
  const { x, y, w, h, rotation } = box
  if (![x, y, w, h, rotation].every(Number.isFinite) || w <= 0 || h <= 0 || Math.abs(rotation) > 360) return false
  const rad = rotation * Math.PI / 180
  const dx = (Math.abs(Math.cos(rad)) * w + Math.abs(Math.sin(rad)) * h) / 2
  const dy = (Math.abs(Math.sin(rad)) * w + Math.abs(Math.cos(rad)) * h) / 2
  return x + w / 2 >= dx && x + w / 2 + dx <= width && y + h / 2 >= dy && y + h / 2 + dy <= height
}

const shape = ({ x, y, w, h, rotation }: PlanRect) => rect(x, y, w, h, rotation)

function containsCenter(box: PlanRect, point: PlanRect) {
  const dx = point.x + point.w / 2 - box.x - box.w / 2
  const dy = point.y + point.h / 2 - box.y - box.h / 2
  const angle = -box.rotation * Math.PI / 180
  return Math.abs(dx * Math.cos(angle) - dy * Math.sin(angle)) <= box.w / 2 &&
    Math.abs(dx * Math.sin(angle) + dy * Math.cos(angle)) <= box.h / 2
}

type PlanCheck = { kind: 'unmapped' | 'conflict' } | { kind: 'verified'; plan: GravePlan }
const unmapped = { kind: 'unmapped' } as const
const conflict = { kind: 'conflict' } as const
const validSelection = (ids: unknown): ids is number[] => Array.isArray(ids) &&
  new Set(ids).size === ids.length && ids.every(id => Number.isSafeInteger(id) && id > 0)

// Only an explicit placement or marker register selection can identify a
// grave. Row, plot and space labels can veto the selection, never create it.
// A missing drawing leaves the text placement intact. A conflict with the
// interment puts the whole stop on hold for the parish office.
export function sectionFor(tenant: string, sections: Section[], person: RecordLocation): PlanCheck {
  if (!Array.isArray(sections) || !Number.isSafeInteger(person.personId) || person.personId <= 0 ||
      (person.markerId != null && (typeof person.markerId !== 'string' || !person.markerId.trim()))) return conflict
  const parish = sections.filter(section => section?.tenantId === tenant)
  const matches = parish.filter(section => section.sectionCode === person.sectionCode)
  if (matches.length > 1) return conflict
  const section = matches[0]
  const markers = parish.flatMap(area => Array.isArray(area.items) ? area.items.filter(Boolean) : [])
  const candidates = markers.filter(item => (person.markerId && item.id === person.markerId) ||
    (validSelection(item.registerRecordIds) && item.registerRecordIds.includes(person.personId)))
  if (!section) return candidates.length ? conflict : unmapped
  if (!Array.isArray(section.items) || section.items.some(item => !item ||
    (item.registerRecordIds !== undefined && !validSelection(item.registerRecordIds)))) return conflict
  if (!candidates.length && !person.markerId) return unmapped
  if (candidates.length !== 1) return conflict
  const target = candidates[0]
  const focus = section.items.indexOf(target)
  const location = target.placement
  if (focus === -1 || !location || target.kind !== 'grave' || !target.id ||
      markers.filter(item => item.id === target.id).length !== 1 ||
      (person.markerId && target.id !== person.markerId) ||
      (target.registerRecordIds && !target.registerRecordIds.includes(person.personId)) ||
      location.rowNo !== person.rowNo || location.plotNumber !== person.plotNumber || location.grave !== person.grave) return conflict

  const { width, height } = section.frame ?? {}
  if (section.approved !== true || ![width, height, section.gate].every(Number.isFinite) ||
      width <= 0 || height <= 0 || section.gate < 0 || section.gate > width || section.items.length > 500 ||
      !Array.isArray(section.paths) || section.paths.length > 32 ||
      !section.paths.every(path => inside(path, width, height)) ||
      !section.items.every(item => item.kind === 'grave' && !!item.id && inside(item, width, height))) return unmapped
  if (section.items.some(other => other !== target && containsCenter(other, target))) return conflict
  return { kind: 'verified', plan: { width, height, gate: section.gate, paths: section.paths.map(shape), outlines: section.items.map(shape), focus } }
}
