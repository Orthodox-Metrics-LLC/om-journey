import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { requestId, useChms } from '../api'
import { ChmsError, type ChmsRow } from '../core'
import { samePreferences } from '../modules/preference-version'
import { Button, Field, Notice } from '../ui'
import { useProtectDraft } from '../useProtectDraft'
import { currentMember, directoryStatus, preferences, privacyPayload, reviewPreferences, savedSettings, type PreferenceScope, type Settings } from './details'
import './preferences.css'

const discard = 'Discard your unsaved preferences?'
type Draft = { original: ChmsRow; choices: Settings }
const changed = (choices: Settings, current: ChmsRow) => preferences.some(({key}) => choices[key] !== (current[key] === true))

export function usePreferences(person: ChmsRow, scope: PreferenceScope) {
  const { state, context, command, refresh, busy } = useChms()
  const [draft, edit] = useState<Draft>()
  const [error, explain] = useState('')
  const [unverified, block] = useState(false)
  const [saving, wait] = useState(false)
  const [reviewed, acknowledge] = useState(false)
  const noticeRef = useRef<HTMLParagraphElement>(null)
  const pending = useRef(false)
  const retry = useRef<{key: string; payload: string} | null>(null)
  const stale = !!draft && !samePreferences(draft.original, person)
  const settings = draft?.choices ?? savedSettings(person)

  function change(choices: Settings) {
    if (pending.current || stale || unverified) return
    explain('')
    edit(changed(choices,person) ? { original: draft?.original ?? person, choices } : undefined)
  }
  function resume(choices?: Settings) {
    if (pending.current || unverified) return
    edit(choices && changed(choices,person) ? {original:person,choices} : undefined)
    acknowledge(true)
    retry.current = null
    explain('')
  }
  async function load() {
    block(true)
    try {
      await refresh()
      block(false)
    } catch {
      // Until checked, the person or their contact details may be out of scope.
      block(true)
    }
  }
  async function submit() {
    if (!draft || busy || pending.current || (stale && !unverified)) return false
    pending.current = true
    wait(true)
    explain('')
    try {
      if (unverified) { await load(); return false }
      const current = scope === 'profile' ? person : currentMember(state,context,person.id)
      const payload = privacyPayload(draft.original, draft.choices, current, scope)
      const signature = JSON.stringify(payload)
      if (retry.current?.payload !== signature) retry.current = {key:requestId(),payload:signature}
      await command('people.preferences',payload,retry.current.key)
      retry.current = null
      acknowledge(false)
      edit(undefined)
      return true
    } catch (reason) {
      if (reason instanceof ChmsError && [403,404,409].includes(reason.status)) {
        await load()
      } else {
        explain(reason instanceof ChmsError ? reason.message : 'We couldn’t confirm your changes. Save again to check this request.')
      }
      return false
    } finally {
      pending.current = false
      wait(false)
    }
  }

  const blocked = stale || unverified
  const review = unverified ? <div className="preference-review" role="alert">
    {saving ? 'Checking the current profile…' : <>We couldn’t check the current profile. Your changes are still here.
      <Button tone="secondary" disabled={busy} onClick={() => void submit()}>Check again</Button></>}
  </div> : stale && draft ? <ReviewChoices person={person} draft={draft} messages={scope === 'messages'} resume={resume}/> : null
  useLayoutEffect(() => {
    if (reviewed && !blocked) noticeRef.current?.focus()
  }, [reviewed,blocked])
  const notice = reviewed && !blocked && <p className="preference-review" tabIndex={-1} role="status" ref={noticeRef}>
    {draft ? 'Check each contact before saving your edits.' : 'You’re viewing the latest saved choices.'}
  </p>
  return {settings,change,submit,error,saving,dirty:!!draft,review,notice,blocked}
}

function ReviewChoices({person,draft,messages,resume}:{
  person:ChmsRow; draft:Draft; messages:boolean; resume:(choices?:Settings)=>void
}) {
  const title = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    title.current?.focus({preventScroll:true})
    title.current?.scrollIntoView({block:'start'})
  },[])
  const latest = savedSettings(person)
  const proposal = reviewPreferences(draft.original,draft.choices,person)
  const pending = changed(proposal,person)
  return <section className="preference-review">
    <h3 tabIndex={-1} ref={title}>Preferences changed</h3>
    <p>{pending ? 'Review the latest details before saving your edits.' :
      'Your edits already match the saved choices.'}</p>
    <dl>{preferences.map(({key,label}) => {
      if (messages && key === 'directoryVisible') return null
      const apply = proposal[key] !== latest[key]
      const contact = key === 'emailConsent' ? person.email || 'No email on file' :
        key === 'smsConsent' ? person.phone || 'No phone on file' : directoryStatus(person,proposal[key]).help
      const replaced = key === 'emailConsent' ? person.email !== draft.original.email :
        key === 'smsConsent' && person.phone !== draft.original.phone
      const at = key === 'emailConsent' ? contact.indexOf('@') : -1
      return <div key={key}>
        <dt>{label}</dt>
        <dd>Saved {latest[key] ? 'on' : 'off'}{apply && <strong> · Your edit turns it {proposal[key] ? 'on' : 'off'}</strong>}</dd>
        <dd>{replaced && <strong>Updated contact · </strong>}
          {at > 0 ? <>{contact.slice(0,at)}<wbr/>{contact.slice(at)}</> : contact}</dd>
      </div>
    })}</dl>
    <div>
      {pending && <Button onClick={() => resume(proposal)}>Review my edits</Button>}
      <Button tone={pending ? 'secondary' : 'primary'} onClick={() => resume()}>Keep saved choices</Button>
    </div>
  </section>
}

const yesNo = [{value:'true',label:'Yes'},{value:'false',label:'No'}]
const consent = [{value:'false',label:'Opt out'},{value:'true',label:'Opt in'}]

export function PreferenceForm({person, messages = false, leave}:{
  person:ChmsRow; messages?:boolean; leave?:RefObject<(() => boolean) | null>
}) {
  const {busy} = useChms()
  const prefs = usePreferences(person, messages ? 'messages' : 'profile')
  useProtectDraft(prefs.dirty,prefs.saving,discard)
  useLayoutEffect(() => {
    if (!leave) return
    leave.current = () => !prefs.saving && (!prefs.dirty || window.confirm(discard))
    return () => { leave.current = null }
  },[leave,prefs.saving,prefs.dirty])
  const labels = {
    directoryVisible:'Opt into directory name summary',
    emailConsent:messages ? 'Consent to parish email/newsletters' : 'Consent to parish email',
    smsConsent:'Consent to parish SMS',
  }
  return <form className={messages ? 'preference-form' : 'chms-form preference-form'}
    onSubmit={event => {event.preventDefault(); void prefs.submit()}}>
    {!messages && <h3>Directory and communication preferences</h3>}
    {prefs.review ?? <>
      {prefs.notice}
      <div className={messages ? 'cd-pair' : 'chms-form-grid'}>
        {preferences.map(({key}) => messages && key === 'directoryVisible' ? null :
          <Field key={key} label={labels[key]} kind="select" options={messages ? consent : yesNo}
            help={key === 'directoryVisible' ? directoryStatus(person,prefs.settings[key]).help :
              key === 'emailConsent' ? person.email || 'No email on file' : person.phone || 'No phone on file'}
            value={String(prefs.settings[key])} disabled={prefs.saving}
            onChange={e => prefs.change({...prefs.settings,[key]:e.target.value === 'true'})}/>
        )}
      </div>
      {prefs.error && <Notice tone="danger">{prefs.error}</Notice>}
      <div className={messages ? 'cd-buttons' : 'chms-form-actions'}>
        <Button type="submit" disabled={busy || !prefs.dirty} busy={prefs.saving}>{messages ? 'Save communication consent' : 'Save preferences'}</Button>
      </div>
    </>}
  </form>
}
