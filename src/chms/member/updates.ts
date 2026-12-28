import type { ChmsContext, ChmsRow, ChmsState } from '../core'
import type { PortalSummary } from '../modules/portal'

export function unreadUpdates(run?:ChmsRow):ChmsRow[] {
  return (run?.notifications ?? []).filter((notice:ChmsRow) => notice.requesterUpdate === true && notice.read === false)
}

// A question already has a dedicated reply prompt. Submissions, local
// receipts, triage notes and the original demo history never count as new decisions.
export function serviceDecisions(row:ChmsRow):ChmsRow[] {
  return (row.notifications ?? []).filter((notice:ChmsRow) =>
    notice.serviceDecision === true && notice.read === false && notice.recipient === 'family')
}

export type Update = {
  id:string; at:string; sent:string; correction:boolean; officeReply:boolean; service?:true
}

/** Group by request, without copying names, questions or answers to the home page. */
export function requestUpdates(state:ChmsState,context:ChmsContext,summary:PortalSummary):Update[] {
  if (state.tenantId !== context.tenantId) return []
  const runs = new Map(state.collections.workflowRuns.map(run => [run.id,run]))
  const corrections = summary.corrections.slice().reverse().filter(row => row.responseUnread === true &&
    row.personal && row.requestedBy === context.actorId && row.requesterPersonId === context.personId &&
    row.tenantId === context.tenantId && row.reviewedAt && ['approved','rejected'].includes(row.status))
    .map(row => ({id:row.id, at:String(row.reviewedAt), sent:row.createdAt, correction:true, officeReply:false}))
  const forms = summary.submissions.slice().reverse().flatMap(row => {
    const run = runs.get(row.workflowRunId)
    if (!run || run.tenantId !== context.tenantId || row.tenantId !== context.tenantId ||
      row.requesterPersonId !== context.personId || run.requesterPersonId !== context.personId ||
      run.submissionId !== row.id || run.personId !== row.personId || run.householdId !== context.householdId ||
      row.householdId !== context.householdId) return []
    const last = unreadUpdates(run).at(-1)
    return last ? [{
      id:row.id, at:String(last.at || row.updatedAt), sent:row.createdAt, correction:false,
      officeReply:row.formType === 'office-inquiry' && last.event === 'completed' && row.reviewDecision === 'answer',
    }] : []
  })
  const services = summary.requests.slice().reverse().flatMap(row => {
    if (row.tenantId !== context.tenantId || row.householdId !== context.householdId || row.canReply ||
      !summary.family.some(person => person.id === row.personId && person.tenantId === context.tenantId)) return []
    const last = serviceDecisions(row).at(-1)
    return last ? [{id:row.id,at:String(last.at),sent:row.createdAt,correction:false,officeReply:false,service:true as const}] : []
  })
  return [...corrections,...forms,...services].sort((a,b) => b.at.localeCompare(a.at))
}
