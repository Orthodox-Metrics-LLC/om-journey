import { useEffect, useRef, useState } from 'react'
import { requestId, useChms } from '../api'
import { ChmsError } from '../core'
import { useProtectDraft } from '../useProtectDraft'
import type { WelcomePlan, WelcomeTask } from './welcome'

type Draft = {
  householdId: string
  original: WelcomeTask
  plan: WelcomePlan
  position: number
  reviewed?: boolean
}
type Action = 'complete' | 'reopen' | 'reschedule'
type Problem = { householdId: string; message: string; needsRefresh?: boolean }

const discard = 'Discard your unsaved welcome follow-up changes?'
const changed = 'The task changed. Review the latest follow-up before continuing.'
const unavailable = 'We couldn’t check the latest follow-up. Check your connection and try again.'

export function samePlan(a: WelcomePlan, b: WelcomePlan) {
  return a.title === b.title && a.dueDate === b.dueDate && a.assigneeRole === b.assigneeRole
}

// Preserve only the operator’s intentional changes. A date-only edit must
// never undo a colleague’s new assignment when it is brought up to date.
export function mergePlan(original: WelcomePlan, draft: WelcomePlan, latest: WelcomePlan): WelcomePlan {
  return {
    title: draft.title === original.title ? latest.title : draft.title,
    dueDate: draft.dueDate === original.dueDate ? latest.dueDate : draft.dueDate,
    assigneeRole: draft.assigneeRole === original.assigneeRole ? latest.assigneeRole : draft.assigneeRole,
  }
}

// A single editor belongs to the list or profile, never to a filtered row.
// Its original task is a snapshot, independent of background queue checks.
export function useFollowUpEditor(active = true) {
  const { command, refresh, busy } = useChms()
  const [draft, setDraft] = useState<Draft>()
  const [problem, setProblem] = useState<Problem>()
  const [pending, setPending] = useState(false)
  const running = useRef(false)
  const retry = useRef<{ payload: string; key: string } | undefined>(undefined)
  const dirty = !!draft && !samePlan(draft.original, draft.plan)
  useProtectDraft(active && dirty, active && pending, discard)

  function clear() {
    retry.current = undefined
    setProblem(undefined)
    setDraft(undefined)
  }
  // The list stays mounted under a profile to preserve its filters. The
  // route guard has already confirmed discarding any draft before hiding it.
  useEffect(() => { if (!active) clear() }, [active])

  function release() {
    if (running.current || (dirty && !window.confirm(discard))) return false
    clear()
    return true
  }
  function edit(householdId: string, original: WelcomeTask, position: number) {
    if (!release()) return
    const { title, dueDate, assigneeRole } = original
    setDraft({ householdId, original, plan: { title, dueDate, assigneeRole }, position })
  }
  function resume(latest: WelcomeTask) {
    if (!draft || running.current || problem?.needsRefresh || latest.status !== 'open' || latest.personId !== draft.original.personId) return
    setProblem(undefined)
    setDraft({ ...draft, plan: mergePlan(draft.original, draft.plan, latest), original: latest, reviewed: true })
  }
  async function readLatest(householdId: string) {
    try {
      await refresh()
      setProblem({ householdId, message: changed })
    } catch {
      setProblem({ householdId, message: unavailable, needsRefresh: true })
    }
  }
  async function checkAgain() {
    if (!problem || running.current) return
    running.current = true
    setPending(true)
    try { await readLatest(problem.householdId) }
    finally { running.current = false; setPending(false) }
  }
  async function update(action: Action, householdId: string, current: WelcomeTask) {
    if (busy || running.current || problem?.needsRefresh) return
    if (action === 'reschedule' && (!draft || current.status !== 'open' ||
        householdId !== draft.householdId || current.personId !== draft.original.personId ||
        current.version !== draft.original.version || !dirty)) return
    const payload = action === 'reschedule' && draft
      ? { action, householdId, version: draft.original.version, plan: draft.plan }
      : { action, householdId, version: current.version }
    // A dropped response may follow a successful write. Only an identical
    // retry may reuse its key, even when reapplying a reviewed draft.
    const signature = JSON.stringify(payload)
    if (retry.current?.payload !== signature) retry.current = { payload: signature, key: requestId() }
    running.current = true
    setPending(true)
    setProblem(undefined)
    try {
      await command('people.updateWelcomeTask', payload, retry.current.key)
      clear()
    } catch (error) {
      if (error instanceof ChmsError && error.status === 409) await readLatest(householdId)
      else setProblem({ householdId, message: error instanceof ChmsError ? error.message :
        'We couldn’t confirm the change. Try the same action again to check whether it was saved.' })
    } finally { running.current = false; setPending(false) }
  }
  return {
    draft, dirty, problem, pending, release, edit, resume, update, checkAgain, acceptLatest: clear,
    blocked: busy || pending || !!problem?.needsRefresh,
    change: (plan: WelcomePlan) => { if (draft && !running.current) setDraft({ ...draft, plan }) },
  }
}
export type FollowUpEditor = ReturnType<typeof useFollowUpEditor>
