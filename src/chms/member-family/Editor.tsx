import { usePreferences } from './PreferenceForm'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { requestId, useChms } from '../api'
import { ChmsIcon } from '../ChmsApp'
import { profileVersion } from '../modules/correction-scope'
import { ChmsError, DEMO_DATE, type ChmsRow } from '../core'
import { Button, nameOf } from '../ui'
import { changesFor, correctionPayload, currentMember, detailLabel, directoryEffect, directoryStatus, fields, preferences, sections, type Draft, type Settings } from './details'

export type EditorMode = 'correction' | 'privacy'
interface Props {
  mode: EditorMode
  member: ChmsRow
  memberNote: string
  pending: ChmsRow[]
  close: (message?: string) => void
}

function PrivacyOptions({ person, settings, onChange }: { person: ChmsRow; settings: Settings; onChange: (settings: Settings) => void }) {
  const directory = directoryStatus(person, settings.directoryVisible)
  return <>
    <p>Save only the choices this person has agreed to. They take effect as soon as you save.</p>
    <div className="mf-options">
      {preferences.map(({ key, label }) => {
        const address = key === 'emailConsent' ? person.email : person.phone
        return <label key={key}>
          <input type="checkbox" checked={settings[key]} onChange={event => onChange({ ...settings, [key]: event.target.checked })} />
          <span><strong>{label}</strong>
            <small>{key === 'directoryVisible' ? directory.help : address || (key === 'emailConsent' ? 'No email address on file.' : 'No phone number on file.')}</small>
          </span>
        </label>
      })}
    </div>
    <p className="mf-caption">The office controls which contact details may appear in the directory. Delivery is simulated. No messages will be sent.</p>
  </>
}

function CorrectionForm({ person, draft, reason, onChange, onReason }: {
  person: ChmsRow; draft: Draft; reason: string; onChange: (next: Draft) => void; onReason: (next: string) => void
}) {
  const changes = changesFor(person, draft)
  return <>
    <p>Change only what needs correcting. The parish office will review your request.</p>
    {sections.map((title, group) => {
      if (person.status === 'deceased' && group === 0) return null
      const count = changes.filter(row => row.group === group).length
      return <details className="mf-group" key={title} open={group === (person.status === 'deceased' ? 1 : 0) || count > 0}>
        <summary>{title}{!!count && <small>{count} changed</small>}<ChmsIcon name="next" /></summary>
        <div className="mf-fields">
          {fields.filter(field => field.group === group).map(({ key, label, type }) => {
            const required = key === 'firstName' || key === 'lastName'
            const control = {
              name: key, value: draft[key] ?? person[key] ?? '', required,
              onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange({ ...draft, [key]: event.target.value }),
            }
            return <label key={key}>{label}{required && <span aria-hidden="true"> *</span>}
              {type === 'textarea' ? <textarea {...control} rows={2} maxLength={500}/> :
                <input {...control} type={type} max={type === 'date' ? DEMO_DATE : undefined} maxLength={type === 'tel' ? 40 : 160} />}
            </label>
          })}
        </div>
      </details>
    })}
    <label className="mf-reason">Why is a correction needed? <span aria-hidden="true">*</span>
      <textarea required rows={2} maxLength={500} placeholder="For example, we moved last month." value={reason} onChange={event => onReason(event.target.value)}/>
    </label>
  </>
}

function Review({ changes, reason }: { changes: ReturnType<typeof changesFor>; reason: string }) {
  return <>
    <p>Only these details will go to the parish office. The profile stays the same until the office approves your request.</p>
    {changes.map(change => <div key={change.key} className="mf-compare">
      <h3>{change.label}</h3>
      <dl>
        <div><dt>On file</dt><dd>{detailLabel(change.key, change.before) || 'Not provided'}</dd></div>
        <div><dt>Requested</dt><dd>{detailLabel(change.key, change.after) || 'Remove value'}</dd></div>
      </dl>
    </div>)}
    <div className="mf-compare"><h3>Your reason</h3><p>{reason.trim()}</p></div>
  </>
}

export default function Editor({ mode, member, memberNote, pending, close }: Props) {
  const { state, context, command, busy, refresh } = useChms()
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const title = useId()
  // Keep the original record for a stable before/after view through refreshes.
  const [person,resetPerson] = useState(member)
  const prefs = usePreferences(member, 'family')
  const [draft, setDraft] = useState<Draft>({})
  const [reason, setReason] = useState('')
  const [review, setReview] = useState(false)
  const [error, setError] = useState('')
  const [sendingCorrection, setSending] = useState(false)
  const inFlight = useRef(false)
  const attempt = useRef<{ input: string; id: string } | null>(null)
  const privacy = mode === 'privacy'
  const stale = !privacy && profileVersion(person) !== profileVersion(member)
  const changes = changesFor(person, draft)
  const sending = privacy ? prefs.saving : sendingCorrection
  const dirty = privacy ? prefs.dirty : changes.length > 0 || reason.trim() !== ''
  const listingChange = review ? directoryEffect(person, draft) : ''
  const duplicate = changes.length > 0 && changes.every(change => pending.some(row => row.changes?.[change.key] === change.after))

  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  useLayoutEffect(() => {
    heading.current?.focus()
    dialog.current?.scrollTo(0, 0)
  }, [review,stale])
  useEffect(() => {
    if (!dirty && !sending) return
    function beforeRoute(event: Event) {
      if (inFlight.current || sending || !window.confirm('Discard your unsaved family changes?')) event.preventDefault()
    }
    function unload(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = true }
    window.addEventListener('omj:before-route', beforeRoute)
    window.addEventListener('beforeunload', unload)
    return () => {
      window.removeEventListener('omj:before-route', beforeRoute)
      window.removeEventListener('beforeunload', unload)
    }
  }, [dirty, sending])

  function cancel() {
    if (!sending && !inFlight.current && (!dirty || window.confirm('Discard your unsaved family changes?'))) close()
  }

  async function submit() {
    if (busy || inFlight.current || !dirty || duplicate || stale) return
    if (privacy) {
      if (await prefs.submit()) close('Privacy preferences saved for ' + nameOf(member) + '.')
      return
    }
    setError('')
    try {
      const current = currentMember(state, context, person.id)
      const payload = {...correctionPayload(person, draft, reason, current), scope:'family', expectedProfileVersion:profileVersion(person)}
      if (!review) { setReview(true); return }
      inFlight.current = true
      setSending(true)
      // A retry after a lost response must not create a second request.
      const input = JSON.stringify(payload)
      if (attempt.current?.input !== input) attempt.current = { input, id: requestId() }
      await command('people.requestCorrection', payload, attempt.current.id)
      close('Correction sent to the parish office for review.')
    } catch (cause) {
      if (cause instanceof ChmsError && [403,404,409].includes(cause.status)) await refresh().catch(() => {})
      setError(cause instanceof Error ? cause.message : 'We couldn’t confirm the update. Your draft is still here.')
    } finally {
      inFlight.current = false
      setSending(false)
    }
  }

  return <dialog ref={dialog} className="mf-editor" aria-labelledby={title} onCancel={event => { event.preventDefault(); cancel() }}>
    <form autoComplete="off" onSubmit={event => { event.preventDefault(); void submit() }} aria-busy={sending}>
      <header>
        <div><h2 id={title} tabIndex={-1} ref={heading}>{privacy ? 'Privacy settings' : review ? 'Review changes' : 'Request a correction'}</h2>
          <p>{nameOf(privacy || stale ? member : person)} · {memberNote}</p>
        </div>
        <button type="button" className="mf-close" onClick={cancel} disabled={sending} aria-label="Close editor">×</button>
      </header>
      <fieldset disabled={sending} onChange={() => setError('')}>
        {stale ? <p role="alert">The parish profile changed. Check your edits against the latest details before sending.</p> :
          privacy ? prefs.review ?? <>{prefs.notice}<PrivacyOptions person={member} settings={prefs.settings} onChange={prefs.change}/></> :
          review ? <Review changes={changes} reason={reason}/> :
          <CorrectionForm person={person} draft={draft} reason={reason} onChange={setDraft} onReason={setReason}/>}
        {!stale && listingChange && <p className="mf-pending">{listingChange}</p>}
      </fieldset>
      <footer>
        {!stale && (privacy ? prefs.error : error) && <p className="mf-problem" role="alert">{privacy ? prefs.error : error}</p>}
        {duplicate && <p className="mf-pending" role="status">These changes are already awaiting review.</p>}
        <div className="mf-actions">
          <Button tone="quiet" disabled={sending} onClick={review ? () => { setReview(false); setError('') } : cancel}>
            {review ? 'Back to editing' : 'Cancel'}
          </Button>
          {stale && <Button onClick={() => {
            setDraft(Object.fromEntries(changes.map(change => [change.key,change.after])))
            resetPerson(member)
            setReview(false)
            setError('')
          }}>Review latest details</Button>}
          {!stale && (!privacy || !prefs.blocked) && <Button type="submit" disabled={busy || duplicate || (privacy ? !dirty : !changes.length)} busy={sending}>
            {sending ? (privacy ? 'Saving…' : 'Submitting…') : privacy ? 'Save privacy preferences' : review ? 'Submit correction for review' : 'Review changes'}
          </Button>}
        </div>
      </footer>
    </form>
  </dialog>
}
