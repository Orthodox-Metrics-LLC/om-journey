import { useEffect, useRef, useState } from 'react'
import './record-pages.css'

const count = (value: number) => value.toLocaleString('en-US')

// Keep searches, sort order and exports independent of the small rendered page.
// Nothing is stored in URLs, history or browser storage.
export function useRecordPages(kind: string, total: number, filterKey: string, options: { fixedSize?: number; singular?: string } = {}) {
  const [size, setSize] = useState(options.fixedSize ?? 25)
  const [page, setPage] = useState(0)
  const top = useRef<HTMLElement>(null)
  const pages = Math.max(1, Math.ceil(total / size))
  const current = Math.min(page, pages - 1)
  const start = current * size
  const end = Math.min(total, start + size)
  const reset = () => setPage(0)
  useEffect(() => setPage(0), [filterKey])

  function change(next: number, fromBottom = false) {
    if (next < 0 || next >= pages) return
    setPage(next)
    if (fromBottom) {
      const nav = top.current
      if (!nav) return
      nav.focus({ preventScroll: true })
      // An overflow-clipped table wrapper can swallow scroll-margin. Scroll
      // the workspace directly so the heading clears the fixed parish bar.
      const margin = parseFloat(getComputedStyle(nav).scrollMarginTop) || 96
      window.scrollBy({ top: nav.getBoundingClientRect().top - margin })
    }
  }

  const singular = options.singular ?? 'record'
  const range = pages > 1 ? count(start + 1) + '–' + count(end) + ' of ' + count(total)
    : count(total) + ' ' + (total === 1 ? singular : kind.toLowerCase())
  const controls = <nav className="record-pages" aria-label={kind + ' pages'} ref={top} tabIndex={-1}>
    <div className="record-page-count">
      <span role="status" aria-atomic="true">{range}</span>
      {!options.fixedSize && total > 25 && <label>
        <span>Rows per page</span>
        <select aria-label="Rows per page" title="Rows per page" value={size} onChange={event => { setSize(Number(event.target.value)); reset() }}>
          {[25, 50, 100].map(amount => <option key={amount}>{amount}</option>)}
        </select>
      </label>}
    </div>
    {pages > 1 && <div className="record-page-steps">
      <button type="button" aria-disabled={current === 0} onClick={() => change(current - 1)}><span>Previous</span></button>
      <select aria-label={kind + ' page'} value={current} onChange={event => change(Number(event.target.value))}>
        {Array.from({ length: pages }, (_, index) => <option key={index} value={index}>{index + 1} / {pages}</option>)}
      </select>
      <button type="button" aria-disabled={current === pages - 1} onClick={() => change(current + 1)}><span>Next</span></button>
    </div>}
  </nav>
  const footer = pages > 1 && <div className="record-pages record-page-bottom">
    <button type="button" disabled={!current} aria-label={'Previous page of ' + kind.toLowerCase()} onClick={() => change(current - 1, true)}>Previous</button>
    <span>{current + 1} / {pages}</span>
    <button type="button" disabled={end === total} aria-label={'Next page of ' + kind.toLowerCase()} onClick={() => change(current + 1, true)}>Next</button>
  </div>

  return { size, start, end, controls, footer, reset }
}
