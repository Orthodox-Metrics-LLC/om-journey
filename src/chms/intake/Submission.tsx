import { useRef, useState } from 'react'
import { formatParishDate } from '../../domain/dates'
import { useChms } from '../api'
import { can, decimal, DEMO_DATE, DEMO_NOW, type ChmsContext, type ChmsRow, type ChmsState } from '../core'
import { Button, Field, go, nameOf, Notice, Panel } from '../ui'
import { workflowStaffAccess, type WorkflowField } from '../modules/workflows'
import { requestMember } from '../modules/member-scope'
import { useIntake } from './actions'
import { roleLabel } from './requests'

function fieldRecords(field: WorkflowField, state: ChmsState, context: ChmsContext, type: string, familyId?: string) {
  if (!field.collection) return []
  const home = familyId && state.collections.households.find(row => row.id === familyId && row.tenantId === context.tenantId)
  return state.collections[field.collection].filter(row => {
    if (row.tenantId !== context.tenantId) return false
    if (field.collection === 'people') return familyId !== undefined ? !!home && requestMember(row,home)
      : can(context, 'people.manage') || row.householdId === context.householdId
    if (field.collection === 'events') return row.status === 'published' && row.registrationOpen !== false &&
      (!row.end || row.end > DEMO_NOW) && (row.visibility === 'public' || row.isPublic === true || can(context, 'events.manage'))
    if (row.status !== 'active') return false
    const privateListing = row.isPublic === false || row.visibility === 'private'
    if (field.collection === 'ministries') {
      if (context.role === 'ministry_leader' && (row.id !== context.ministryId || row.leaderPersonId !== context.personId)) return false
      if (type === 'sunday-school' && field.key === 'ministryId' && !/sunday school/i.test(row.name)) return false
      return !privateListing || can(context, 'ministries.manage')
    }
    return !privateListing || can(context, 'giving.manage')
  })
}

// Native phone pickers clip long labels. Keep parish-authored titles intact.
export function formChoice(row: ChmsRow) {
  if (row.id === 'form-sunday-school' && row.title === 'Sunday school registration') return 'Sunday school year'
  if (row.id === 'form-event-registration' && row.title === 'Event registration request') return 'Event booking request'
  return nameOf(row)
}

export function registrationHelp(type?: string) {
  if (type === 'sunday-school') return 'Choose the child for the school year. The parish reviews each request. For a single date, use the calendar.'
  if (type === 'event-registration') return 'Choose the first attendee. This asks the office for help and reserves no seats. For groups, confirm the other names with the office.'
}

interface QuestionProps {
  field: WorkflowField
  type: string
  value: string
  onChange: (value: string) => void
  facilityId?: string
  familyId?: string
}

export function Question({ field, type, value, onChange, facilityId, familyId }: QuestionProps) {
  const { state, context } = useChms()
  const { key, required } = field
  let options: { value: string; label: string; disabled?:boolean }[] | undefined
  let help = field.help
  if (field.type === 'select') options = (field.options || []).map(value => ({ value, label: value }))
  if (field.type === 'boolean') {
    options = [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }]
    if (required) help ||= 'Answer Yes to give the required consent.'
  }
  if (field.type === 'reference') {
    options = fieldRecords(field, state, context, type, familyId).map(row => ({ value: row.id,
      label: field.collection === 'events' ? nameOf(row) + ' · ' + formatParishDate(row.start, state.settings.timezone) : nameOf(row) }))
    if (field.collection === 'people' && value && !options.some(option => option.value === value)) {
      options.push({value,label:'Person no longer available',disabled:true})
      help = required ? 'Choose a current person.' : 'Choose a current person or clear this answer.'
    }
  }
  if (field.type === 'facility' || field.type === 'asset') {
    const records = state.settings.operationsCatalog?.[field.type === 'facility' ? 'facilities' : 'assets'] || []
    options = records.filter((row: Record<string,string>) => row.tenant_id === context.tenantId &&
      !['inactive','retired','disposed'].includes(row.status) && (field.type !== 'asset' || !facilityId || row.facility_id === facilityId))
      .map((row: Record<string,string>) => ({ value: row.id, label: row.name }))
    if (!options?.length) help = 'No matching records. Ask the operations office to check the facility catalog.'
  }
  const money = field.type === 'money'
  // A preview may receive partially typed, fractional limits before validation.
  const min = money ? decimal(Number.isSafeInteger(field.min) ? Math.max(1, field.min!) : 1) : field.min
  const max = money ? (Number.isSafeInteger(field.max) ? decimal(field.max!) : undefined) : field.max
  if (money) help ||= 'Enter a USD amount with up to two decimal places.'
  return <Field label={field.label} kind={options ? 'select' : field.type === 'textarea' ? 'textarea' : 'text'}
    type={field.type === 'date' || field.type === 'email' ? field.type : money || field.type === 'integer' ? 'number' : 'text'}
    value={value} onChange={event => onChange(event.target.value)} required={required}
    options={options ? [{ value: '', label: options.length ? 'Choose an answer' : 'No choices available' }, ...options] : undefined}
    help={help} maxLength={field.maxLength ?? 2000} rows={3}
    min={min}
    max={field.type === 'date' && ['birthDate','expenseDate'].includes(key) ? DEMO_DATE : max}
    step={money ? '0.01' : field.type === 'integer' ? '1' : undefined}/>
}

export default function Submission({ forms }: { forms: ChmsRow[] }) {
  const { context, state } = useChms()
  const currentForm = useRef<HTMLFormElement>(null)
  const [formId, select] = useState('')
  // Keep the household selected at the desk even if a background refresh
  // changes the applicant's current home while these answers are being typed.
  const [{personId,homeId}, person] = useState({personId:context.personId,homeId:context.householdId})
  const [answers, set] = useState<Record<string, string>>({})
  const { save, error, busy, confirmDiscard, release, problem } = useIntake((!!personId && personId !== context.personId) || Object.values(answers).some(Boolean))
  const chosen = forms.find(row => row.id === formId)
  const fields: WorkflowField[] = chosen?.fields || []
  const school = chosen?.type === 'sunday-school'
  const office = can(context, 'people.manage')
  const homes = new Map(state.collections.households.filter(row => row.tenantId === context.tenantId).map(row => [row.id,row]))
  const people = state.collections.people.filter(row => requestMember(row,homes.get(row.householdId)) &&
    (row.householdId === context.householdId || office && chosen && workflowStaffAccess(context, chosen.type)))
  const applicant = people.find(row => row.id === personId && row.householdId === homeId)
  const contact = fields.filter(field => ['firstName','lastName','email','address','birthDate'].includes(field.key) &&
    typeof applicant?.[field.key] === 'string' && applicant[field.key] && !answers[field.key])
  const count = fields.filter(field => field.required && (field.type === 'boolean' ? answers[field.key] !== 'true' : !answers[field.key]?.trim())).length
  function choose(id: string) {
    if (id === formId || !confirmDiscard()) return
    select(id)
    person(forms.some(row => row.id === id && row.type === 'sunday-school')
      ? {personId:'',homeId:''} : {personId:context.personId,homeId:context.householdId})
    set({})
    problem('')
    if (id) requestAnimationFrame(() => currentForm.current?.querySelector('select')?.focus())
  }
  async function submit() {
    if (!applicant || !chosen || !fields.length) return
    const result = await save('workflows.submit', { formId, personId, data: answers,
      ...(office ? {expectedHouseholdId:homeId} : {}) })
    if (result?.record) {
      release()
      go('/forms/' + encodeURIComponent(result.record.id))
    }
  }
  return <>
    <Panel title="Choose a parish form" action={<span className="chms-count">{forms.length} available</span>}>
      {!!forms.length && <Field label="Form" kind="select" value={formId} disabled={busy} onChange={event => choose(event.target.value)}
        options={[{ value:'', label:'Browse available forms' }, ...forms.map(row => ({ value: row.id, label: formChoice(row) }))]}/>}
      {!chosen && <div className="iq-catalog">
        {forms.map(row => <button type="button" key={row.id} onClick={() => choose(row.id)}>
          <strong>{row.title}</strong><p>{row.description}</p><small>{row.fields.length} questions · {roleLabel(row.assigneeRole)}</small>
        </button>)}
      </div>}
      {!forms.length && <p>No published forms are available to your role. You can still review your existing requests.</p>}
    </Panel>
    {chosen && <div className="iq-layout">
      <Panel title={chosen.title}>
        <p>{chosen.description}</p>
        <form ref={currentForm} onSubmit={event => { event.preventDefault(); void submit() }}>
          <fieldset disabled={busy}>
            <Field label={school ? 'Child attending' : 'Request concerns'} help={registrationHelp(chosen.type)}
              kind="select" required value={applicant ? personId : ''} options={[
              { value:'', label:school ? 'Choose a child' : 'Choose a person' },
              ...people.map(row => ({ value: row.id, label: nameOf(row) + (row.id === context.personId ? ' · You' : row.birthDate ? ' · Born ' + row.birthDate.slice(0,4) : ' · ' + row.id) })),
            ]} onChange={event => {
              if (Object.values(answers).some(Boolean) && !window.confirm('Changing the person will clear these answers. Continue?')) return
              const selected = people.find(row => row.id === event.target.value)
              person({personId:selected?.id ?? '',homeId:selected?.householdId ?? ''})
              set({})
              problem('')
            }}/>
            {personId && !applicant && <Notice tone="warning">The applicant’s household or eligibility changed. Your answers are still here. Choosing an applicant starts a new draft.</Notice>}
            {office && applicant && <small>Household · {nameOf(homes.get(homeId))}</small>}
            {applicant && ['new-member','visitor'].includes(chosen.type) && !!contact.length &&
              <Button tone="secondary" onClick={() => set({ ...answers, ...Object.fromEntries(contact.map(field => [field.key, applicant[field.key]])) })}>Fill blank contact details from profile</Button>}
            {(!school || !!personId) && fields.map(field => <Question key={field.key} field={field} type={chosen.type} value={answers[field.key] || ''} facilityId={answers.facilityId}
              familyId={chosen.type === 'baptism-wedding' && field.key === 'sponsorPersonId' ? applicant?.householdId ?? '' : undefined}
              onChange={value => {
                const next = { ...answers, [field.key]: value }
                if (field.key === 'facilityId') delete next.assetId
                set(next)
              }}/>)}
            {error && <Notice tone="danger">{error}</Notice>}
            {!fields.length && <p>This form has no available questions. Contact the office for assistance.</p>}
            {(!school || !!personId) && <div className="iq-row iq-submit">
              <small role="status">{count ? count + ' required ' + (count === 1 ? 'answer' : 'answers') + ' left' : 'Review your answers before submitting.'}</small>
              <Button type="submit" disabled={!fields.length || !applicant} busy={busy}>Submit request</Button>
            </div>}
          </fieldset>
        </form>
      </Panel>
      <Panel title="After you submit" className="iq-guidance">
        <p><strong>{roleLabel(chosen.assigneeRole)}</strong> will receive this request for review.</p>
        <p>You remain the requester when submitting for someone else. Return to the queue to read updates and add notes.</p>
        <small>Form version {chosen.version} · Local demonstration only. No payment, booking or clergy approval happens here.</small>
      </Panel>
    </div>}
  </>
}
