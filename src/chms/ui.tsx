import React, { useEffect, useId, useState } from 'react'
import { Button, Field, Notice, StatusBadge, PageHeader, MetricCard } from '../components/omj'
import { useChms } from './api'
import { ChmsRow, CollectionName, usd } from './core'
import { sortTableRows, type SortDirection, type SortValue } from './table-view'
export { Button, Field, Notice, StatusBadge, PageHeader, MetricCard, usd }
export function go(path: string, beforeCommit?: () => boolean) { const event = new CustomEvent('omj:before-route', { cancelable: true, detail: { path } }); if (!window.dispatchEvent(event) || (beforeCommit && !beforeCommit())) return; const index = Number.isSafeInteger(history.state?.omjRouteIndex) ? history.state.omjRouteIndex : 0; history.replaceState({ ...history.state, omjRouteIndex: index, scrollY: window.scrollY }, ''); history.pushState({ omjRouteIndex: index + 1, scrollY: 0 }, '', path); window.dispatchEvent(new Event('omj:route-pushed')) }
export function Link({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) { return <a href={href} className={className} onClick={event => { if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey) { event.preventDefault(); go(href) } }}>{children}</a> }
export function Panel({ title, children, action, className = '' }: { title?: string; children: React.ReactNode; action?: React.ReactNode; className?: string }) { return <section className={`chms-panel ${className}`}>{(title || action) && <div className="chms-panel-heading"><h2>{title}</h2>{action}</div>}{children}</section> }
export function Grid({ children }: { children: React.ReactNode }) { return <div className="chms-grid">{children}</div> }
export interface Column { key: string; label: string; render?: (row: ChmsRow) => React.ReactNode; sortValue?: (row: ChmsRow) => SortValue; sortable?: boolean }
// An optional controlled window lets directories share navigation with card lists.
// Always sort the complete filtered collection before selecting the requested page.
type TablePage = { start: number; size: number; controls: React.ReactNode; reset: () => void }
export function DataTable({ columns, rows, empty = 'No matching parish records.', onSelect, label = 'Parish records', pageView }: { columns: Column[]; rows: ChmsRow[]; empty?: string; onSelect?: (row: ChmsRow) => void; label?: string; pageView?: TablePage }) {
  const id = useId()
  const [sort, setSort] = useState<{ key: string; direction: SortDirection } | null>(null)
  const [compact, setCompact] = useState(false)
  const [pageSize, setPageSize] = useState(0)
  const [page, setPage] = useState(0)
  useEffect(() => { setPage(0) }, [rows.length, pageSize, sort])
  const sortColumn = columns.find(column => column.key === sort?.key)
  const ordered = sort && sortColumn ? sortTableRows(rows, row => sortColumn.sortValue ? sortColumn.sortValue(row) : row[sortColumn.key], sort.direction) : rows
  const pages = pageSize ? Math.max(1, Math.ceil(rows.length / pageSize)) : 1
  const currentPage = Math.min(page, pages - 1)
  const start = pageView?.start ?? currentPage * pageSize
  const size = pageView?.size ?? pageSize
  const visible = size ? ordered.slice(start, start + size) : ordered
  return <div className="chms-table-wrap" data-density={compact ? 'compact' : 'comfortable'}>
    {rows.length > 0 && <div className="chms-table-toolbar">{pageView?.controls ?? <span>{rows.length.toLocaleString()} {rows.length === 1 ? 'record' : 'records'}{sortColumn && sort ? ` · ${sortColumn.label}, ${sort.direction}` : ''}</span>}<button type="button" className="chms-table-tool" aria-pressed={compact} onClick={() => setCompact(value => !value)}>Compact rows</button></div>}
    <div className="chms-table-scroll" role="region" aria-label={`${label} table`} tabIndex={0}><table className="chms-table" id={id}><caption className="sr-only">{label}. Sortable columns have buttons in their headings.</caption><thead><tr>{columns.map(column => {
      const sortable = column.sortable !== false && (!!column.sortValue || rows.some(row => ['string', 'number', 'boolean'].includes(typeof row[column.key]))) && !['actions', 'action'].includes(column.key)
      return <th key={column.key} scope="col" aria-sort={sortable ? sort?.key === column.key ? sort.direction : 'none' : undefined}>{sortable ? <button type="button" className="chms-sort-button" onClick={() => { pageView?.reset(); setSort(current => current?.key !== column.key ? { key: column.key, direction: 'ascending' } : current.direction === 'ascending' ? { key: column.key, direction: 'descending' } : null) }}><span>{column.label}</span><span aria-hidden="true">{sort?.key === column.key ? sort.direction === 'ascending' ? '↑' : '↓' : '↕'}</span></button> : column.label}</th>
    })}</tr></thead><tbody>{visible.map(row => <tr key={row.id}>{columns.map((column, index) => <td key={column.key}>{column.render ? column.render(row) : index === 0 && onSelect ? <button type="button" className="chms-text-button" onClick={() => onSelect(row)}>{String(row[column.key] ?? '—')}</button> : ['status', 'paymentStatus'].includes(column.key) && row[column.key] ? <StatusBadge value={String(row[column.key])} /> : String(row[column.key] ?? '—')}</td>)}</tr>)}</tbody></table></div>
    {rows.length === 0 && <div className="chms-empty-state"><strong>{empty}</strong><p>There are no records in this view. Adjust any active filters or use the available action to get started.</p></div>}
    {!pageView && rows.length > 25 && <div className="chms-table-footer"><label>Rows per page<select aria-controls={id} value={pageSize} onChange={event => setPageSize(Number(event.target.value))}><option value="0">All {rows.length}</option><option value="25">25</option><option value="50">50</option><option value="100">100</option></select></label><span aria-live="polite">{start + 1}–{Math.min(start + visible.length, rows.length)} of {rows.length}</span>{pageSize > 0 && <div className="chms-table-pagination"><button type="button" className="chms-table-tool" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button><span>{currentPage + 1} / {pages}</span><button type="button" className="chms-table-tool" disabled={currentPage >= pages - 1} onClick={() => setPage(currentPage + 1)}>Next</button></div>}</div>}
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
