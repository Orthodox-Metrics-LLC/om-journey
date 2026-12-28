import { currentRosterMember } from '../modules/member-scope'
import { DEMO_DATE, type ChmsRole, type ChmsRow, type ChmsState } from '../core'

export type Decision = 'triage' | 'request_information' | 'approve' | 'reject' | 'schedule' | 'complete'
type NextStep = { title: string; reason: string; action: string; decisions: Decision[] }

export const decisionHelp: Record<Decision,string> = {
  triage: 'Save a note for the office and priest. The date stays unconfirmed.',
  request_information: 'Saving will post only your question in My Parish. Queue staff can read both fields.',
  approve: 'Add a date to confirm in one step, or leave it empty to approve without scheduling.',
  schedule: 'Use the date agreed with the family. Saving will confirm it in My Parish.',
  complete: 'Save only after the service or request has been fulfilled. This closes the request.',
  reject: 'This closes the request. Only the outcome can appear in My Parish. Your reason stays private to the priest.',
}

// The server still validates every transition. This is staff guidance derived
// only from the request visible to the current role.
export function recipientStatus(state: ChmsState, request: ChmsRow) {
  const local = (row: ChmsRow) => row.tenantId === state.tenantId
  const applicant = state.collections.people.find(row => local(row) && row.id === request.personId)
  const home = state.collections.households.find(row => local(row) && row.id === request.householdId)
  if (!local(request) || !home || !applicant || applicant.householdId !== home.id) return 'changed'
  return currentRosterMember(applicant, home) ? 'current' : 'inactive'
}

export function nextStep(request: ChmsRow, role: ChmsRole, recipient: ReturnType<typeof recipientStatus> = 'current'): NextStep | null {
  const priest = role === 'priest'
  if (!priest && role !== 'administrator' && role !== 'secretary') return null
  const status = request.status
  const pending: Decision[] = ['triage','request_information']
  if (priest) pending.push('approve','reject')
  const latest = request.correspondence?.at(-1)
  const finished = (title:string,reason:string): NextStep => ({title,reason,action:'',decisions:[]})
  if (['approved','scheduled'].includes(status) && !request.approvedBy) {
    return finished('Check the approval','This request is missing its priest authorization. Review the history with the parish office.')
  }
  if (recipient !== 'current' && ['submitted','triaged','information_requested','approved','scheduled'].includes(status)) {
    const title = 'Check the applicant’s household'
    if (recipient === 'changed') return finished(title, 'The original household no longer matches this applicant. Review the parish profile before continuing.')
    const reason = 'The applicant needs a current place on the active household roster to receive questions, approval or scheduling.'
    const decisions: Decision[] = pending.filter(value => value === 'triage' || value === 'reject')
    if (['submitted','triaged','information_requested'].includes(status))
      return {title, reason, action:'Review office options', decisions}
    if (status === 'approved' || !priest) return finished(title, reason)
    return {title, reason:'The family cannot see this update in My Parish. Record completion only after the service is fulfilled.',
      action:'Review completion', decisions:['complete']}
  }
  if (request.type === 'memorial' && request.memorialReviewRequired &&
      ['submitted','triaged','information_requested','approved','scheduled'].includes(status)) {
    const title = 'Check the memorial connection'
    const reason = priest ? 'Review the connection in Remembrance before confirming a date or closing this request.' :
      'Ask the priest to review the connection in Remembrance. The service details are unchanged.'
    if (status === 'approved' || status === 'scheduled' && !priest) return finished(title,reason)
    if (status === 'scheduled') return {title,reason,action:'Review completion',decisions:['complete']}
    return {title,reason,action:'Review office options',decisions:pending.filter(value => value !== 'approve')}
  }
  switch (status) {
    case 'submitted':
      if (latest?.kind === 'answer') return {
        title:'The family replied', reason:'Read the latest answer before continuing the review.',
        action:'Continue review', decisions:pending,
      }
      return priest
        ? {title:'Ready to review', reason:'Check the details, then approve, decline or ask the family a question.', action:'Review options', decisions:pending}
        : {title:'Prepare for the priest', reason:'Check the details, then add a note or ask the family a question.', action:'Start triage', decisions:pending}
    case 'triaged':
      return priest
        ? {title:'Ready for your decision', reason:'Check the triage note in the history before deciding.', action:'Review options', decisions:pending}
        : {title:'Awaiting priest review', reason:'Triage is saved. You can add a note or ask for missing details.', action:'Update triage', decisions:pending}
    case 'information_requested':
      return {title:'Waiting for the family', reason:latest?.kind === 'question'
        ? 'The family can reply in My Parish. Saving a decision closes the current question.'
        : 'Check whether the family still needs a question in My Parish.', action:'Review options', decisions:pending}
    case 'approved':
      return priest
        ? {title:'Confirm the date', reason:'The request is approved. Check the agreed date with the family.', action:'Schedule', decisions:['schedule']}
        : finished('Awaiting a date','The request is approved. Only the priest can confirm the agreed date.')
    case 'scheduled':
      if (!priest) return finished('Date confirmed','The priest records completion. No office decision is due.')
      return {title:'Date confirmed', reason:request.scheduleDate > DEMO_DATE
        ? 'This date is still ahead. Record completion only after the service or request is fulfilled.'
        : 'Check that the service or request was fulfilled before recording completion.',
        action:'Review completion', decisions:['complete']}
    case 'completed': return finished('Request complete','The history shows when the request was completed.')
    case 'cancelled': return finished('This request is cancelled.','The history shows when the request was cancelled.')
    case 'rejected': return finished('Request declined','This request is closed. The history is retained.')
    default: return finished('Check request history','No processing action is available for this status.')
  }
}
