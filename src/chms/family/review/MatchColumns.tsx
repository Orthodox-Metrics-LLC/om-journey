import { useId } from 'react'
import { Field } from '../../ui'
import { IMPORT_FIELDS, type ImportField } from '../import'
import { captions, fullName, homeGroups, homes, people, validateMapping, type Entry, type Mapping, type Sheet } from './columns'

interface Props {
  sheets:Sheet[]; active:number; select:(index:number)=>void
  mapping:Mapping; match:(value:Mapping)=>void
  group:string; groupBy:(key:string)=>void; entries:Entry[]
}

export function HomePreview({entries}:{entries:Entry[]}) {
  const groups = homeGroups(entries)
  const shared = groups.filter(group => group.length > 1)
  return <div className="bulk-groups">
    <strong>{people(entries.length)} · {homes(groups.length)}</strong>
    {shared.length ? <>
      <p>Review who will share a household. Family members may see each other’s contact details.</p>
      <ul tabIndex={0} aria-label="People sharing a new household">
        {shared.map(group => <li key={group[0].index}>
          <b>{group.find(item => item.values.householdName)?.values.householdName || group[0].values.lastName + ' household'}</b>
          <span>{group.map(item => fullName(item.values)).join(', ')}</span>
        </li>)}
      </ul>
    </> : <p>Each person gets a separate household. No one joins an existing family.</p>}
  </div>
}

export default function MatchColumns({sheets,active,select,mapping,match,group,groupBy,entries}:Props) {
  const id = useId()
  const sheet = sheets[active]
  const columns = Object.keys(sheet.rows[0])
  const required = (field:ImportField) => field === 'firstName' || field === 'lastName'
  const keys = IMPORT_FIELDS.filter(field => mapping[field] || required(field))
  const omitted = columns.filter(key => !Object.values(mapping).includes(key) && key !== group)
  const options = columns.map(value => ({value,label:value}))
  const fieldRow = (field:ImportField) => {
    const heading = mapping[field]
    const example = heading ? sheet.rows.find(row => row[heading]?.trim())?.[heading] : ''
    const conflict = !!heading && Object.values(mapping).filter(name => name === heading).length > 1
    return <div className="bulk-match" key={field} data-conflict={conflict}>
      <label htmlFor={id+field}>{captions[field]}{required(field) && <span aria-hidden="true"> *</span>}</label>
      <select value={heading ?? ''} id={id+field} required={required(field)} aria-invalid={conflict}
        onChange={event => match({...mapping,[field]:event.target.value})}>
        <option value="">{required(field) ? 'Choose column' : 'Skip this field'}</option>
        {columns.map(name => <option key={name} value={name}>{name}</option>)}
      </select>
      <span>{conflict ? 'Used twice' : example ? example.slice(0,80) : '—'}</span>
    </div>
  }
  const alert = validateMapping(mapping)
  // Keep a selected field in place while the user changes its match. Avoid
  // moving the currently focused select between sections during an edit.
  const primary = IMPORT_FIELDS.slice(0,5)
  const others = IMPORT_FIELDS.slice(5)
  return <>
    <div className="bulk-toolbar">
      <h3>Match your columns</h3>
      {sheets.length > 1 || !sheet.name.match(/\.csv$/i) && sheet.name !== 'Pasted CSV'
        ? <Field kind="select" label="Excel worksheet" value={String(active)} onChange={event => select(Number(event.target.value))}
          options={sheets.map((sheet,i) => ({value:String(i),label:sheet.name+' · '+people(sheet.rows.length)}))}/>
        : <span>{sheet.name} · {people(sheet.rows.length)}</span>}
    </div>
    <div className="bulk-start">
      <div>
        <div className="bulk-match bulk-keys" aria-hidden="true"><span>Directory field</span><span>Your column</span><span>Example</span></div>
        {primary.map(fieldRow)}
        <details className="bulk-optional" open={others.some(field => !!mapping[field]) || undefined}>
          <summary>More fields · {others.filter(field => mapping[field]).length} matched</summary>
          {others.map(fieldRow)}
        </details>
        <p className="bulk-muted">{keys.filter(field => mapping[field]).length} matched · * Required</p>
        {omitted.length > 0 && <details className="bulk-skipped"><summary>{omitted.length} {omitted.length === 1 ? 'column stays' : 'columns stay'} on this device</summary>
          <p>{omitted.join(', ')}</p></details>}
        {alert && <p role="status">{alert}</p>}
      </div>
      <aside className="bulk-aside">
        <h3>New households</h3>
        <p>Use a shared family code only if you’ve verified everyone it groups together. Blank codes stay separate.</p>
        <Field label="Group new households by" kind="select" value={group}
          options={[{value:'',label:'Separate households'},...options]} onChange={event => groupBy(event.target.value)}/>
        <HomePreview entries={entries}/>
      </aside>
    </div>
  </>
}
