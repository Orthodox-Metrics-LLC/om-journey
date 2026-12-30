import type { OperatorField, Values } from './ProductOperator'

export const field = (key: string, label: string, required = true, type: OperatorField['type'] = 'text'): OperatorField =>
  ({ key, label, required, type })
export const optional = (key: string, label: string) => field(key, label, false)
export const date = (key: string, label: string, required = true) => field(key, label, required, 'date')
export const choice = (key: string, label: string, values: readonly string[], required = true): OperatorField =>
  ({ ...field(key, label, required, 'select'), options: values.map(value => ({ value, label: value.replaceAll('_', ' ') })) })
export const linked = (key: string, label: string, rows: { id: string; name: string }[], required = true): OperatorField =>
  ({ ...field(key, label, required, 'select'), options: rows.map(row => ({ value: row.id, label: row.name + ' (' + row.id + ')' })) })

// Only declared inputs may enter an application command.
export function accepted(fields: OperatorField[], values: Values): Values {
  const result: Values = {}
  for (const input of fields) {
    const value = values[input.key]?.trim()
    if (!value && !input.required) continue
    if (!value || (input.options && !input.options.some(item => item.value === value))) throw Error('Check ' + input.label + '.')
    result[input.key] = value
  }
  return result
}
