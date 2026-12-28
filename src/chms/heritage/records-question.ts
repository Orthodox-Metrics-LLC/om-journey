import type { ChmsContext, ChmsRow, ChmsState } from '../core'
import { OFFICE_INQUIRY_ID } from '../modules/workflows'
import { certificateApplicant } from './certificate'

// Public wording only. The prefix never comes from a record or an ID.
export const recordsTopic = 'Church records'
export const topicLine = recordsTopic + '\n\n'

// The shortcut only fits a published, single-question office form. Custom
// forms with extra fields keep their normal entry point and validation.
export function acceptsRecordsQuestion(form?: ChmsRow) {
  const field = form?.fields?.[0]
  return form?.id === OFFICE_INQUIRY_ID && form.type === 'office-inquiry' &&
    form.status === 'published' && form.isPublic === true && form.fields?.length === 1 &&
    field?.key === 'question' && field.type === 'textarea' && field.required === true &&
    (field.maxLength ?? 2000) > topicLine.length
}

export function canAskAboutRecord(state: ChmsState, context: ChmsContext, row: ChmsRow) {
  // The family roster check is shared with copy requests. No register
  // lookup, clergy-only link, or burial placement is needed for a question.
  return context.role === 'parishioner' && row.tenantId === context.tenantId &&
    row.status === 'linked' && row.recordSystem === 'OM Records' && row.type === row.recordType &&
    ['baptism', 'marriage', 'chrismation', 'certificate'].includes(row.type) &&
    row.visibleToFamily === true && !row.requestId && row.authorizedRole === 'priest' && !!row.authorizedAt &&
    state.collections.sacramentalReferences.includes(row) && certificateApplicant(state, context, row.personId) &&
    state.collections.forms.some(form => form.tenantId === context.tenantId && acceptsRecordsQuestion(form))
}
