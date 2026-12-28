import type { ChmsRow } from '../core'

// Classify the current request, including old snapshots marked "standard".
// No user-provided answer, heading or persisted sensitivity flag grants access.
export function schoolRequest(row: ChmsRow): boolean {
  return row.formType === 'sunday-school' || row.formId === 'form-sunday-school'
}

const careKeys = new Set(['emergencycontact','emergencyphone','allergy','allergies','accessneeds','accessibility','medicalneeds'])
export function careField(key: string) {
  return careKeys.has(key.replaceAll('_','').toLowerCase())
}

export function privateIntake(row: ChmsRow) {
  return schoolRequest(row) || row.careRestricted === true || Object.keys(row.data ?? {}).some(careField)
}

export const privateUpdate = 'There is an update to this request. Open it to review the details.'
