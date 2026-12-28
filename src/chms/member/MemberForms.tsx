import { useEffect, useRef, useState } from 'react'
import { useChms } from '../api'
import { can, DEMO_DATE, type ChmsRow } from '../core'
import { ActionForm, Button, Field, Link, nameOf, Notice, Panel } from '../ui'
import { useIntake } from '../intake/actions'
import { Question } from '../intake/Submission'
import { portalContactPayload, portalFormPayload, portalSummary } from '../modules/portal'
import { OFFICE_INQUIRY_ID, type WorkflowField } from '../modules/workflows'
import './requests.css'

function StaffContactDraft() {
  const { context, state, command } = useChms()
  if (!can(context, 'communications.manage')) return null
  const recipients = state.collections.people.filter(person =>
    person.id !== context.personId && ['active', 'visitor', 'catechumen'].includes(person.status) &&
    (context.role !== 'ministry_leader' || state.collections.volunteers.some(volunteer =>
      volunteer.personId === person.id && volunteer.ministryId === context.ministryId && volunteer.status === 'active')))
  if (!recipients.length) return null
  return <details className="mr-staff">
    <summary>Staff tools · Save a contact draft</summary>
    <p>This saves a separate draft in Communications. No message will be sent.</p>
    <ActionForm fields={[
      { key:'recipientId', label:'Permitted parish contact', required:true, options:[
        { value:'', label:'Choose an option' }, ...recipients.map(row => ({ value:row.id, label:nameOf(row) }))] },
      { key:'title', label:'Subject', required:true },
      { key:'body', label:'Message', required:true, kind:'textarea' },
    ]} onSubmit={values => command('communications.compose', portalContactPayload(state, context, values))} submitLabel="Save contact draft"/>
  </details>
}

function defaultAnswer(person: ChmsRow, key: string) {
  if (['firstName','lastName','email','address','birthDate','ecclesiasticalName'].includes(key)) return person[key] || ''
  return key === 'visitDate' ? DEMO_DATE : ''
}

/** Render the published schema and submit through the same office workflow as Forms. */
export default function MemberForms({ contact }: { contact: boolean }) {
  const { state, context } = useChms()
  const { family } = portalSummary(state, context)
  const people = family.filter(row => !['deceased','transferred'].includes(row.status))
  const published = state.collections.forms.filter(row => row.status === 'published' && row.isPublic === true)
  const forms = published.filter(row => contact
    ? row.id === OFFICE_INQUIRY_ID && row.type === 'office-inquiry'
    : row.id !== OFFICE_INQUIRY_ID)
  const [formId, select] = useState(contact ? OFFICE_INQUIRY_ID : '')
  const [personId, person] = useState(context.personId)
  const [edits, update] = useState<Record<string,string>>({})
  const [saved, receipt] = useState('')
  const success = useRef<HTMLDivElement>(null)
  const form = forms.find(row => row.id === formId)
  const applicant = people.find(row => row.id === personId)
  const fields: WorkflowField[] = form?.fields || []
  const dirty = Object.keys(edits).length > 0
  const { busy, error, problem, save, confirmDiscard, release } = useIntake(dirty)
  useEffect(() => { if (saved) success.current?.focus() }, [saved])
  function choose(id: string, current: string, change: (value:string) => void) {
    if (id === current || !confirmDiscard()) return
    change(id)
    update({})
    problem('')
  }
  function answer(key: string): string {
    return edits[key] ?? (applicant ? defaultAnswer(applicant, key) : '')
  }
  async function submit() {
    if (!form || !applicant || !fields.length || saved) return
    try {
      const data = Object.fromEntries(fields.map(field => [field.key, answer(field.key)]))
      const result = await save('workflows.submit', portalFormPayload(state, context, form.id, applicant.id, data))
      if (!result) return
      update({})
      release()
      receipt(result.record?.id || 'submitted')
    } catch (reason) {
      problem(reason instanceof Error ? reason.message : 'Check your answers and try again.')
    }
  }
  return <div className="mr-editor">
    <Panel title={contact ? 'Contact the parish' : 'Other parish forms'}>
      {saved ? <div tabIndex={-1} ref={success} className="mr-receipt" role="status">
        <h3>{contact ? 'Your question is with the parish office' : 'Your form is with the parish office'}</h3>
        <p>Return to Requests to read updates or add a note. No email or text was sent.</p>
        {saved !== 'submitted' && <Link href={'/forms/' + encodeURIComponent(saved)}>View my request →</Link>}
      </div> : <>
        {contact ? <>{applicant && <p className="mr-from">From <strong>{nameOf(applicant)}</strong></p>}
          {!form && <Notice>The office is currently closed to online inquiries. Please contact the parish directly.</Notice>}</> :
          !!forms.length ? <div className="mr-pickers">
            <Field kind="select" label="Parish form" value={formId} disabled={busy}
              options={[{value:'',label:'Choose a parish form'},...forms.map(row => ({value:row.id,label:nameOf(row)}))]}
              onChange={event => choose(event.target.value, formId, select)}/>
            <Field kind="select" label="Family applicant for this form" value={personId} disabled={busy}
              options={people.map(row => ({value:row.id,label:nameOf(row)}))} onChange={event => choose(event.target.value, personId, person)}/>
          </div> : <p>No other parish forms are available.</p>}
        {!applicant && <Notice>Choose a current household member or check your family profile with the office.</Notice>}
        {form && applicant && (fields.length ? <form onSubmit={event => { event.preventDefault(); void submit() }}>
          {!contact && <h3>{nameOf(form)}</h3>}
          <p>{form.description}</p>
          <fieldset disabled={busy}>
            {fields.map(field => <Question key={field.key} type={form.type} field={field} value={answer(field.key)}
              facilityId={answer('facilityId')} onChange={value => {
                update({ ...edits, [field.key]:value, ...(field.key === 'facilityId' ? { assetId:'' } : {}) })
                problem('')
              }}/>)}
            {error && <Notice tone="danger">{error}</Notice>}
            {contact && <small>Local demonstration only. No email or text will be sent.</small>}
            <Button type="submit" busy={busy}>{contact ? 'Submit question' : 'Submit form for parish review'}</Button>
          </fieldset>
        </form> : <Notice>The parish office needs to finish setting up this form.</Notice>)}
      </>}
      {contact && <StaffContactDraft/>}
    </Panel>
  </div>
}
