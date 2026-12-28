export const openMemorial = (status: string) =>
  ['submitted','triaged','information_requested','approved','scheduled'].includes(status)

// Only a bounded, clergy-only explanation enters the review history.
// No copied names, source identifiers, coordinates or family correspondence.
export const removalReasons = [
  {value:'wrong_profile',label:'Wrong profile',note:'The wrong parish profile was selected.'},
  {value:'household_changed',label:'Household changed',note:'The original household connection no longer applies.'},
  {value:'family_correction',label:'Family correction',note:'The family corrected the identification.'},
  {value:'unconfirmed',label:'Identity uncertain',note:'The parish could not confirm the person’s identity.'},
] as const

export const connectionStatuses = ['linked','check_household','check_placement','no_placement'] as const
export type MemorialConnection = typeof connectionStatuses[number]
