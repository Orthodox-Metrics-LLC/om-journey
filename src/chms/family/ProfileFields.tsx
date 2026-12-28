import { Button, Field } from '../ui'

type ProfileField = { name: string; kind: 'string' | 'boolean' | 'number'; value: string }

export function editableFields(fields: Record<string, string | boolean | number> = {}): ProfileField[] {
  return Object.entries(fields).map(([name, value]) => ({
    name, kind: typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'boolean' : 'string', value: String(value),
  }))
}
export function profileValues(fields: ProfileField[]) {
  const names = new Set<string>()
  return Object.fromEntries(fields.map(field => {
    const name = field.name.trim()
    if (!name || names.has(name.toLowerCase())) throw new Error('Give each additional field a different name.')
    names.add(name.toLowerCase())
    if (field.kind === 'number' && (!field.value.trim() || !Number.isFinite(Number(field.value)))) throw new Error(`Enter a number for ${name}.`)
    return [name, field.kind === 'boolean' ? field.value === 'true' : field.kind === 'number' ? Number(field.value) : field.value]
  }))
}
export function ProfileFields({ fields, update }: { fields: ProfileField[]; update: (items: ProfileField[]) => void }) {
  const change = (index: number, values: Partial<ProfileField>) => update(fields.map((item, i) => i === index ? { ...item, ...values } : item))
  return <div className="family-custom">
    <h3>Additional details</h3>
    <p>Use these for details such as a preferred language. Household members can see them.</p>
    {fields.map((field, index) => <div key={index} className="family-custom-row">
      <Field label={`Field ${index + 1} name`} required value={field.name} onChange={e => change(index, { name: e.target.value })} />
      <Field label={`Field ${index + 1} value`} value={field.value} required={field.kind === 'number'}
        type={field.kind === 'number' ? 'number' : 'text'} step={field.kind === 'number' ? 'any' : undefined}
        kind={field.kind === 'boolean' ? 'select' : 'text'}
        options={field.kind === 'boolean' ? [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }] : undefined}
        onChange={e => change(index, { value: e.target.value })} />
      <Button tone="quiet" onClick={() => update(fields.filter((_, i) => i !== index))}>Remove field {index + 1}</Button>
    </div>)}
    <Button tone="secondary" size="sm" disabled={fields.length >= 20} onClick={() => update([...fields, { kind: 'string', name: '', value: '' }])}>Add a detail</Button>
  </div>
}
