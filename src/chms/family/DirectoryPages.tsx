import { useEffect, useRef, useState } from 'react'

const count = (value: number) => value.toLocaleString('en-US')

// Keep searches, sort order and exports independent of the small rendered page.
// Nothing is stored in URLs, history or browser storage.
export function useDirectoryPages(kind: 'People' | 'Households' | 'Matches', total: number, filterKey: string) {
  const [size, setSize] = useState(kind === 'People' ? 25 : kind === 'Households' ? 12 : 8)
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
      top.current?.focus({ preventScroll: true })
      top.current?.scrollIntoView({ block: 'start' })
    }
  }

  const singular = kind === 'People' ? 'person' : kind === 'Households' ? 'household' : 'match'
  const range = pages > 1 ? count(start + 1) + '–' + count(end) + ' of ' + count(total)
    : count(total) + ' ' + (total === 1 ? singular : kind.toLowerCase())
  const controls = <nav className="family-pages" aria-label={kind + ' pages'} ref={top} tabIndex={-1}>
    <div className="family-page-count">
      <span role="status" aria-atomic="true">{range}</span>
      {kind === 'People' && total > 25 && <label>
        <span>Rows per page</span>
        <select aria-label="Rows per page" title="Rows per page" value={size} onChange={event => { setSize(Number(event.target.value)); reset() }}>
          {[25, 50, 100].map(amount => <option key={amount}>{amount}</option>)}
        </select>
      </label>}
    </div>
    {pages > 1 && <div className="family-page-steps">
      <button type="button" aria-disabled={current === 0} onClick={() => change(current - 1)}>Previous</button>
      <select aria-label={kind + ' page'} value={current} onChange={event => change(Number(event.target.value))}>
        {Array.from({ length: pages }, (_, index) => <option key={index} value={index}>{index + 1} / {pages}</option>)}
      </select>
      <button type="button" aria-disabled={current === pages - 1} onClick={() => change(current + 1)}>Next</button>
    </div>}
  </nav>
  const footer = pages > 1 && <div className="family-pages family-page-bottom">
    <button type="button" disabled={!current} aria-label={'Previous page of ' + kind.toLowerCase()} onClick={() => change(current - 1, true)}>Previous</button>
    <span>{current + 1} / {pages}</span>
    <button type="button" disabled={end === total} aria-label={'Next page of ' + kind.toLowerCase()} onClick={() => change(current + 1, true)}>Next</button>
  </div>

  return { size, start, end, controls, footer, reset }
}
