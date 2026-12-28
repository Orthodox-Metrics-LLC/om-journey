import type { ChmsRow } from '../core'

// Blank for someone who has only offered to help at a particular service.
// This text is for display only, never an editable or searchable schedule.
export function regularAvailability(volunteer: ChmsRow) {
  return volunteer.availability || 'No regular availability shared.'
}

// Speak only to the recipient's own assignment. A handoff closes their part of
// the schedule, but tells them nothing about the next volunteer or their reply.
export function personalCoverUpdate(row: ChmsRow) {
  if (row.status === 'substitute_requested') {
    const detail = row.priorStatus === 'accepted' ? 'You’re still scheduled. Check with your ministry leader if you can’t serve.'
      : row.priorStatus === 'pending' ? 'Your invitation is still open. Your ministry leader will review your request.'
      : 'Check with your ministry leader before changing your plans.'
    return { title: 'Cover requested', detail }
  }
  if (row.status === 'substituted') {
    return { title: 'Duty reassigned', detail: 'You’re off this duty. Your ministry leader will handle the next steps.' }
  }
  if (row.response === 'reject_substitute' && ['accepted','pending'].includes(row.status)) {
    const detail = row.status === 'accepted' ? 'You’re still scheduled. Contact your ministry leader if you can’t serve.'
      : 'Your invitation is still open. Please let your ministry leader know if you can serve.'
    return { title: 'Original assignment kept', detail }
  }
  return null
}

export function awaitingReplacement(row: ChmsRow) {
  return !!row.replacesAssignmentId && row.status === 'pending'
}

export function sameDuty(original: ChmsRow, replacement: ChmsRow) {
  return original.replacementAssignmentId === replacement.id && replacement.replacesAssignmentId === original.id &&
    original.ministryId === replacement.ministryId && original.eventId === replacement.eventId && original.date === replacement.date
}
