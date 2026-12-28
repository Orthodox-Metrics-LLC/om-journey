import React, { useId, useState } from 'react'
import { Button, Field, Notice, StatusBadge, PageHeader, MetricCard } from '../components/omj'
import { useRecordPages } from './RecordPages'
import { useChms } from './api'
import { ChmsRow, CollectionName, usd } from './core'
import { sortTableRows, type SortDirection, type SortValue } from './table-view'
export { Button, Field, Notice, StatusBadge, PageHeader, MetricCard, usd }
export function go(path: string, beforeCommit?: () => boolean) { const event = new CustomEvent('omj:before-route', { cancelable: true, detail: { path } }); if (!window.dispatchEvent(event) || (beforeCommit && !beforeCommit())) return; const index = Number.isSafeInteger(history.state?.omjRouteIndex) ? history.state.omjRouteIndex : 0; history.replaceState({ ...history.state, omjRouteIndex: index, scrollY: window.scrollY }, ''); history.pushState({ omjRouteIndex: index + 1, scrollY: 0 }, '', path); window.dispatchEvent(new Event('omj:route-pushed')) }
export function Link({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) { return <a href={href} className={className} onClick={event => { if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey) { event.preventDefault(); go(href) } }}>{children}</a> }
export function Panel({ title, children, action, className = '' }: { title?: string; children: React.ReactNode; action?: React.ReactNode; className?: string }) { return <section className={`chms-panel ${className}`}>{(title || action) && <div className="chms-panel-heading"><h2>{title}</h2>{action}</div>}{children}</section> }
export function Grid({ children }: { children: React.ReactNode }) { return <div className="chms-grid">{children}</div> }
export interface Column { key: string; label: string; render?: (row: ChmsRow) => React.ReactNode; sortValue?: (row: ChmsRow) => SortValue; sortable?: boolean }
// A card view and its table can share the same sort, page and full export.
type TableSort = { key: string; direction: SortDirection } | null
type TablePage = Pick<ReturnType<typeof useRecordPages>, 'start' | 'size' | 'controls' | 'reset'>
export function useTableOrder(rows: ChmsRow[], columns: Column[]) {
  const [sort, setSort] = useState<TableSort>(null)
  const column = columns.find(item => item.key === sort?.key)
  const ordered = sort && column ? sortTableRows(rows, row => column.sortValue ? column.sortValue(row) : row[column.key], sort.direction) : rows
  function cycle(key: string) {
    setSort(previous => previous?.key !== key ? { key, direction: 'ascending' }
      : previous.direction === 'ascending' ? { key, direction: 'descending' } : null)
  }
  const description = column && sort ? column.label + ', ' + sort.direction : ''
  return { sort, cycle, ordered, description, reset: () => setSort(null) }
}

interface TableProps {
  columns: Column[]
  rows: ChmsRow[]
  empty?: string
  onSelect?: (row: ChmsRow, source: HTMLButtonElement) => void
  label?: string
  pageView?: TablePage
  order?: ReturnType<typeof useTableOrder>
}

export function DataTable({ columns, rows, empty = 'No matching parish records.', onSelect, label = 'Parish records', pageView, order }: TableProps) {
  const id = useId()
  const [compact, setCompact] = useState(false)
  const localOrder = useTableOrder(rows, columns)
  const { sort, cycle, ordered, description } = order ?? localOrder
  const long = !pageView && rows.length > 25
  // A different set of matches can have the same length as its predecessor.
  const localPage = useRecordPages(label, rows.length, long ? JSON.stringify(rows.map(row => row.id)) : '')
  const page = pageView ?? (long ? localPage : null)
  const visible = page ? ordered.slice(page.start, page.start + page.size) : ordered
  return <div className="chms-table-wrap" data-density={compact ? 'compact' : 'comfortable'}>
    {rows.length > 0 && <div className="chms-table-toolbar">
      {page?.controls ?? <span>{rows.length.toLocaleString()} {rows.length === 1 ? 'record' : 'records'}{description && ' · ' + description}</span>}
      <button type="button" className="chms-table-tool" title="Compact rows" aria-pressed={compact} onClick={() => setCompact(value => !value)}>
        <svg className="chms-table-density-icon" viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M2 4h2m2 0h12M2 8h2m2 0h12M2 12h2m2 0h12M2 16h2m2 0h12"/>
        </svg>
        <span>Compact rows</span>
      </button>
    </div>}
    <div className="chms-table-scroll" role="region" aria-label={`${label} table`} tabIndex={0}><table className="chms-table" id={id}><caption className="sr-only">{label}. Sortable columns have buttons in their headings.</caption><thead><tr>{columns.map(column => {
      const sortable = column.sortable !== false && (!!column.sortValue || rows.some(row => ['string', 'number', 'boolean'].includes(typeof row[column.key]))) && !['actions', 'action'].includes(column.key)
      return <th key={column.key} scope="col" aria-sort={sortable ? sort?.key === column.key ? sort.direction : 'none' : undefined}>{sortable ? <button type="button" className="chms-sort-button" onClick={() => { page?.reset(); cycle(column.key) }}><span>{column.label}</span><span aria-hidden="true">{sort?.key === column.key ? sort.direction === 'ascending' ? '↑' : '↓' : '↕'}</span></button> : column.label}</th>
    })}</tr></thead><tbody>{visible.map(row => <tr key={row.id}>{columns.map((column, index) => <td key={column.key}>{column.render ? column.render(row) : index === 0 && onSelect ? <button type="button" className="chms-text-button" onClick={event => onSelect(row, event.currentTarget)}>{String(row[column.key] ?? '—')}</button> : ['status', 'paymentStatus'].includes(column.key) && row[column.key] ? <StatusBadge value={String(row[column.key])} /> : String(row[column.key] ?? '—')}</td>)}</tr>)}</tbody></table></div>
    {rows.length === 0 && <div className="chms-empty-state"><strong>{empty}</strong><p>There are no records in this view. Adjust any active filters or use the available action to get started.</p></div>}
    {long && localPage.footer}
  </div>
}
export interface FieldSpec { key: string; label: string; type?: string; kind?: 'text' | 'select' | 'textarea' | 'file'; required?: boolean; options?: { value: string; label: string }[]; defaultValue?: string; help?: string; collection?: CollectionName; accept?: string; min?: number; max?: number; step?: string }
export function ActionForm({ title, action, fields, initialValues = {}, submitLabel = 'Save', onSuccess, onSubmit }: { title?: string; action?: string; fields: FieldSpec[]; initialValues?: Record<string, any>; submitLabel?: string; onSuccess?: (result: any) => void; onSubmit?: (values: Record<string, any>) => Promise<any> }) {
  const { state, command, busy } = useChms()
  const [values, setValues] = useState<Record<string, any>>(() => Object.fromEntries(fields.map(field => [field.key, initialValues[field.key] ?? field.defaultValue ?? ''])))
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  return <form className="chms-form" onSubmit={async event => { event.preventDefault(); setError(''); setSaved(''); try { const result = onSubmit ? await onSubmit(values) : await command(action ?? '', { ...initialValues, ...values }); setSaved(result?.message ?? 'Saved.'); onSuccess?.(result) } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save this form.') } }}>
    {title && <h3>{title}</h3>}{fields.some(field => field.required) && <p className="chms-form-required">Fields marked * are required.</p>}<div className="chms-form-grid">{fields.map(field => <Field key={field.key} label={field.label} className={field.kind === 'textarea' ? 'chms-field-wide' : undefined} kind={field.kind ?? (field.options || field.collection ? 'select' : 'text')} type={field.type as React.HTMLInputTypeAttribute} value={values[field.key]} required={field.required} help={field.help} min={field.min} max={field.max} step={field.step} options={field.options ?? (field.collection ? [{ value: '', label: 'Choose a parish record' }, ...state.collections[field.collection].map(row => ({ value: row.id, label: String(row.name ?? row.title ?? ([row.firstName, row.lastName].filter(Boolean).join(' ') || row.id)) }))] : undefined)} onChange={event => setValues({ ...values, [field.key]: event.target.value })} />)}</div>
    {error && <Notice tone="danger">{error}</Notice>}{saved && <Notice tone="success">{saved}</Notice>}<div className="chms-form-actions"><Button type="submit" busy={busy}>{submitLabel}</Button></div>
  </form>
}
export function download(filename: string, content: string | Blob, mime = 'text/csv;charset=utf-8') { const blob = content instanceof Blob ? content : new Blob([content], { type: mime }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000) }
export function DownloadButton({ filename, content, children, mime }: { filename: string; content: string | (() => string); children: React.ReactNode; mime?: string }) { return <Button tone="secondary" onClick={() => download(filename, typeof content === 'function' ? content() : content, mime)}>{children}</Button> }
export function PersonName({ id }: { id?: string }) { const { state } = useChms(); const person = state.collections.people.find(row => row.id === id); return <>{person ? [person.firstName, person.lastName].filter(Boolean).join(' ') : id ? 'Protected parish identity' : 'Anonymous'}</> }
export function nameOf(row?: ChmsRow): string { return row ? String(row.name ?? row.title ?? ([row.firstName, row.lastName].filter(Boolean).join(' ') || row.id)) : '—' }
export function Actions({ children }: { children: React.ReactNode }) { return <div className="chms-actions">{children}</div> }
