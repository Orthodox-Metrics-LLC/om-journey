import type { ChmsRow } from '../core'

// Keep this tiny vocabulary next to the ministry search, so “sing” works
// equally well in the workspace switcher and in a family's Serve tab.
const activities:Record<string,string> = {
  'choir':'sing singing choir singer choral music harmony soprano alto tenor bass',
  'chanters':'sing singing psalms chant chanter music',
  'readers':'read reading epistle lector',
  'hospitality':'welcome greet greeter newcomers visitors serve meals host coffee hour kitchen',
  'prosphora':'bake baking bread kitchen',
  'charitable outreach':'help donations charity give food pantry',
  'sunday school':'teach teaching teacher classes children catechism classroom',
  'youth':'teens teenagers youth group',
  'grounds':'garden gardening yard landscape landscaping',
  'altar servers':'altar sanctuary serving',
  'festival committee':'festival fair booth',
}

export function activityTerms(group:ChmsRow) {
  const name = String(group.name ?? '').toLowerCase().trim()
  return Object.hasOwn(activities,name) ? activities[name] : ''
}
