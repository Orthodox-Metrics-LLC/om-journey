import { DEMO_DATE, type ChmsRole, type ChmsRow } from '../core'

export type Decision = 'triage' | 'request_information' | 'approve' | 'reject' | 'schedule' | 'complete'
type NextStep = { title: string; reason: string; action: string; decisions: Decision[] }

export const decisionHelp: Record<Decision,string> = {
  triage: 'Save a note for the office and priest. The date stays unconfirmed.',
  request_information: 'Saving will post only your question in My Parish. Queue staff can read both fields.',
  approve: 'Add a date to confirm in one step, or leave it empty to approve without scheduling.',
  schedule: 'Use the date agreed with the family. Saving will confirm it in My Parish.',
  complete: 'Save only after the service or request has been fulfilled. This closes the request.',
  reject: 'This closes the request. The family will see the outcome. Your reason stays private to the priest.',
}

// The server still validates every transition. This is staff guidance derived
// only from the request visible to the current role.
export function nextStep(request: ChmsRow, role: ChmsRole): NextStep | null {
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
