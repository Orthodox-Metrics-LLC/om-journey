import { useState } from 'react'
import { ConfirmDialog } from '../../components/omj'
import { useChms } from '../api'
import { DEMO_DATE } from '../core'
import { Button, Field, Link, nameOf, Notice, StatusBadge } from '../ui'
import type { RemembranceEntry } from './HeritagePage'
import { graveLabel, memorialApplicants, memorialOnDate, readableDate, type RegisterReview } from './remembrance'

import SectionPlan from './SectionPlan'
import { hasClergyBurialLink } from './reference-identity'
import { householdHints } from '../family/profile-details'

function RegisterLink({ review, entry }: { review: Extract<RegisterReview, { status: 'review' }>; entry: RemembranceEntry }) {
  const { command, busy } = useChms()
  const [open, setOpen] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState('')
  const dismiss = () => { setOpen(false); setConfirmed(false); setError('') }
  const link = async () => {
    if (!confirmed) return
    try {
      await command('orthodox.linkReference', {
        personId: entry.person.id, recordSystem: 'OM Records', type: 'burial', externalId: review.externalId,
        visibleToFamily: false, authorizationReason: 'Priest reviewed the parish identity and date of repose for memorial preparation.',
      })
      dismiss()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The reference could not be linked.')
    }
  }
  return <>
    <Button tone="secondary" size="sm" onClick={() => setOpen(true)}>Review register link</Button>
    <ConfirmDialog className="rem-verify" open={open} title="Check the burial reference" intent="primary"
      description="Compare both sources. Only the priest can view this link. The official register stays in OM Records."
      onCancel={dismiss} onConfirm={link} busy={busy} confirmDisabled={!confirmed} confirmLabel="Link for clergy" error={error}>
      <dl className="rem-compare">
        <dt>Parish profile</dt><dd>{nameOf(entry.person)} · {readableDate(entry.person.deceasedDate)}</dd>
        <dt>OM Records · sample</dt><dd>{review.name} · {readableDate(review.repose)}</dd>
      </dl>
      <label className="rem-check"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)}/>
        I verified the identity and date of repose.</label>
    </ConfirmDialog>
  </>
}

export function SourceNotes({ entry, loading, unavailable }: { entry: RemembranceEntry; loading: boolean; unavailable: boolean }) {
  const { role, state, context } = useChms()
  const source = loading || unavailable ? undefined : entry.source
  const { grave, register } = source ?? {}
  const linked = role === 'priest' && register && hasClergyBurialLink(state, context, entry.person)
  const manage = <Link href={'/orthodox/references/' + entry.person.id}>Manage clergy link →</Link>
  return <section className="rem-sources" aria-label="Sample source details" aria-busy={loading}>
    <div>
      <h3>OM Cemetery</h3>
      {loading ? <p>Checking placement…</p> : unavailable ? <p>Placement could not be verified.</p> :
        grave ? <p className="rem-grave">{graveLabel(grave)}</p> : source?.placementReview
        ? <p>Check the interment and marker in OM Cemetery before planning a visit.</p>
        : <p>No confirmed grave available.</p>}
      {grave && <SectionPlan location={grave} key={entry.person.id}/>}
    </div>
    <div>
      <h3>OM Records</h3>
      {role !== 'priest' ? <p>The priest can check the burial register.</p> :
        loading ? <p>Checking reference…</p> :
        unavailable ? <p>Reference could not be verified.</p> :
        register?.status === 'review' ? <RegisterLink review={register} entry={entry}/> :
        register?.status === 'linked' && linked ? <>
          <p>{register.name} · Buried {readableDate(register.burial)}</p>
          {manage}
        </> : register?.status === 'conflict' ? <p>Dates need review in OM Records before linking.</p> :
          linked ? <><p>Clergy link on file. No verified funeral match is available.</p>{manage}</> :
            <p>No reviewed reference available.</p>}
      {linked && (register?.status === 'conflict' || register?.status === 'review') &&
        <><p>A separate clergy link is already on file.</p>{manage}</>}
    </div>
  </section>
}

export interface MemorialDraft { date: string; name: string; applicant: string }

export function MemorialPlan({ entry, draft, onChange }: {
  entry: RemembranceEntry
  draft?: MemorialDraft
  onChange: (draft?: MemorialDraft) => void
}) {
  const { person, dates, requests } = entry
  const { state, busy, command } = useChms()
  const family = memorialApplicants(state, person)
  const home = state.collections.households.find(row => row.tenantId === person.tenantId && row.id === person.householdId)
  const hints = householdHints(home, family, state.collections.relationships)
  const originalName = person.ecclesiasticalName || person.baptismalName || person.firstName
  const values = draft ?? { date: dates[0]?.date ?? '', name: originalName, applicant: '' }
  const { date, name, applicant } = values
  const [showForm, setShowForm] = useState(!requests.length || Boolean(draft))
  const [error, setError] = useState('')
  const existing = memorialOnDate(state.collections.worshipRequests, person.id, date)
  const applicantName = family.find(member => member.id === applicant)
  async function submit() {
    if (!date || existing || !applicantName || !name.trim() || busy) return
    setError('')
    try {
      await command('orthodox.submitRequest', {
        type: 'memorial', personId: applicant, expectedHouseholdId:applicantName.householdId, departedPersonId: person.id, requestedDate: date, names: [name.trim()],
      })
      setShowForm(false)
      onChange()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save your request. Please retry.')
    }
  }
  return <section className="rem-plan">
    {requests.length > 0 && <div className="rem-requests" aria-live="polite">
      <h3>Memorial requests</h3>
      {requests.map(request => <Link href={'/orthodox/' + request.id} key={request.id}>
        <span>{request.scheduleDate ? 'Confirmed' : 'Requested'} · {readableDate(request.scheduleDate || request.requestedDate)}</span>
        <StatusBadge value={request.status} size="sm"/>
        <span>Open →</span>
      </Link>)}
    </div>}
    {showForm && dates.length > 0 ? <form onSubmit={event => { event.preventDefault(); void submit() }}>
      <h3>Prepare a memorial</h3>
      <div className="rem-dates" role="group" aria-label="Suggested dates">
        {dates.map(item => <button key={item.date} type="button" disabled={busy || !family.length} aria-pressed={date === item.date} onClick={() => onChange({ ...values, date: item.date })}>
          <span>{item.label}</span>
          <strong>{readableDate(item.date, 'full')}</strong>
          {item.adjusted && <small>Feb 29 falls outside this year. Confirm a date with clergy.</small>}
        </button>)}
      </div>
      <p className="rem-hint">Planning dates from the parish profile. {dates.length > 1 && 'The day of repose counts as day one. '}The priest confirms the service date.</p>
      {!family.length ? <Notice>
        No current household adult can receive this request. <Link href={'/people/' + person.id}>Check the family roster</Link> or{' '}
        <Link href="/orthodox/submit">start a separate request for another applicant</Link>.
        {draft && <Button tone="quiet" disabled={busy} onClick={() => {
          if (window.confirm('Discard this unsaved memorial request?')) onChange()
        }}>Discard draft</Button>}
      </Notice> : <>
        <div className="rem-fields">
          <Field type="date" label="Requested date" min={DEMO_DATE} required disabled={busy} value={date} onChange={event => onChange({ ...values, date: event.target.value })}/>
          <Field label="Name for commemoration" required disabled={busy} value={name} help={originalName !== person.firstName ? 'From the parish profile. Confirm with the family.' : undefined} onChange={event => onChange({ ...values, name: event.target.value })}/>
          <Field kind="select" label="Family member requesting the service" value={applicant} required disabled={busy}
            options={[{ value: '', label: 'Choose a household adult' }, ...family.map(person => ({ value: person.id, label: [nameOf(person), hints.get(person.id)].filter(Boolean).join(' · ') }))]}
            onChange={event => onChange({ ...values, applicant: event.target.value })}/>
        </div>
        {existing && <Notice>A memorial already exists on that date. <Link href={'/orthodox/' + existing.id}>Open request</Link></Notice>}
        {error && <Notice tone="danger">{error}</Notice>}
        <div className="rem-submit">
          <p className="rem-hint">The household can see the request. No email or text will be sent.</p>
          {draft && <Button tone="quiet" disabled={busy} onClick={() => {
            if (!window.confirm('Discard this unsaved memorial request?')) return
            onChange(); setError(''); setShowForm(!requests.length)
          }}>Discard draft</Button>}
          <Button type="submit" busy={busy} disabled={Boolean(existing) || !name.trim() || !date || !applicantName}>Submit for review</Button>
        </div>
      </>}
    </form> : dates.length ? <Button tone="secondary" onClick={() => setShowForm(true)}>Prepare another date</Button>
    : <Notice tone="warning">Check the date of repose in the parish profile before preparing a memorial.</Notice>}
  </section>
}
