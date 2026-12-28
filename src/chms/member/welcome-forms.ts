import { can, type ChmsContext, type ChmsState } from '../core'

export type WelcomeForm = 'visitor' | 'new-member'

// These are requests from a signed-in household. Staff still reconcile
// membership. A custom or unpublished form must never start by accident.
export function welcomeForms(state:ChmsState,context:ChmsContext) {
  if (state.tenantId !== context.tenantId || context.role !== 'parishioner' || !can(context,'portal.self')) return {}
  const available = (type:WelcomeForm) => state.collections.forms.some(form =>
    form.tenantId === context.tenantId && form.type === type && form.id === 'form-'+type &&
    form.status === 'published' && form.isPublic === true)
  return {visitor:available('visitor'), registration:available('new-member')}
}

export function welcomeHint(state:ChmsState,context:ChmsContext) {
  const {visitor,registration} = welcomeForms(state,context)
  if (visitor && registration) return 'Visitor welcome, family registration and more'
  if (visitor) return 'Visitor welcome and other forms'
  if (registration) return 'Family registration and other forms'
}

export function welcomeAction(state:ChmsState,context:ChmsContext,text:string) {
  const {visitor,registration} = welcomeForms(state,context)
  const path = '/my-parish/requests/forms'
  const symbol = 'family'
  if (visitor && /^(?:visitor(?: welcome| form)?|(?:let the office know about |plan )?(?:my |our |a )?(?:first )?visit|visiting|i(?: am|['’]m) (?:a visitor|visiting))$/.test(text))
    return {path,symbol,intake:'visitor' as const,label:'Visitor welcome',group:'Tell the office about your visit.'}
  if (registration && /^(?:(?:register|sign up) (?:my |our |a )?(?:new )?family|(?:new )?(?:family|member) registration|join (?:this |the )?(?:parish|church)|become a member)$/.test(text))
    return {path,symbol,intake:'new-member' as const,label:'Family registration',group:'Send your information to the parish office for review.'}
  if ((visitor || registration) && /^(?:|i(?: am|['’]m) new(?: here)?|new here|welcome forms?)$/.test(text))
    return {path,symbol,label:'New to the parish?',group:welcomeHint(state,context)!}
}
