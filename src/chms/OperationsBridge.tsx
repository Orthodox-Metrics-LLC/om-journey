import { useEffect, useMemo, useRef, useState } from 'react'
import { useDemo } from '../data/DemoContext'
import { formatParishDate } from '../domain/dates'
import type { DomainRecords } from '../domain/types'
import { exactSum, managementRows } from './management-report'
import { useChms } from './api'
import { can, type ChmsContext, ChmsError, type ChmsState, safeCsv, usd, decimal } from './core'
import { Actions, Button, DataTable, DownloadButton, Field, Link, Panel, go } from './ui'
export function FinancialBridgePanel() {
  const { state: operations } = useDemo()
  const { state, context } = useChms()
  const [month, setMonth] = useState('2026-10')
  if (!(can(context, 'finance.read') || can(context, 'finance.summary') || can(context, 'giving.read'))) return null
  const rows = managementRows(operations.records, state, context, month)
  const income = exactSum(rows.filter(row => row.direction === 'income').map(row => row.amountCents))
  const expenses = exactSum(rows.filter(row => row.direction === 'expense').map(row => row.amountCents))
  return <Panel title="Connected ChMS financial management view" action={<Link href="/stewardship">Open stewardship</Link>}><p>Read-only projection of the existing operations ledger and ChMS contribution/request postings. No donation is copied or reposted into the original ledger. Its original totals and correction history remain intact. This is a management report, not a general ledger.</p><Actions><Field label="Connected reporting month" type="month" value={month} onChange={event => { if (event.target.value) setMonth(event.target.value) }} /><strong>{usd(income)} income · {usd(expenses)} expense · {usd(exactSum([income, -expenses]))} net</strong><DownloadButton filename={`st-mark-council-connected-${month}.csv`} content={() => safeCsv([['Fictional St. Mark Parish management report', month], ['Source', 'Date', 'Direction', 'Amount USD', 'Description', 'Source record', 'Contribution source'], ...rows.map(row => [row.source, row.date, row.direction, decimal(row.amountCents), row.description, row.sourceRecordId, row.sourceContributionId ?? ''])])}>Download connected council report</DownloadButton></Actions><DataTable columns={[{ key: 'date', label: 'Date' }, { key: 'source', label: 'Authorized source' }, { key: 'direction', label: 'Direction' }, { key: 'amountCents', label: 'Amount', render: row => usd(row.amountCents) }, { key: 'description', label: 'Activity' }]} rows={rows.map(row => ({ ...row, tenantId: '1', createdAt: '', updatedAt: '' }))} /></Panel>
}
export function OperationsBridgeSync() {
  const { state: operations, can: legacyCan } = useDemo()
  const { context, command, state } = useChms()
  const last = useRef('')
  const payload = useMemo(() => ({ facilities: operations.records.oj_facilities.map(row => ({ id: row.id, tenant_id: row.tenant_id, name: row.name, status: row.status })), assets: operations.records.oj_assets.map(row => ({ id: row.id, tenant_id: row.tenant_id, name: row.name, status: row.status, facility_id: row.facility_id })), vendors: operations.records.oj_vendors.map(row => ({ id: row.id, tenant_id: row.tenant_id, name: row.name, status: row.status })) }), [operations.records])
  const signature = JSON.stringify(payload)
  useEffect(() => {
    if (!can(context, 'operations.manage') || !legacyCan('assets.create') || last.current === signature || JSON.stringify(state.settings.operationsCatalog) === signature) return
    last.current = signature
    void command('operations.syncCatalog', payload).catch(() => {})
  }, [signature, context.role, legacyCan, state.settings.operationsCatalog])
  return null
}
export function OperationsConnections({ path }: { path: string }) {
  const { state } = useChms()
  const [type, id] = path.split('/').filter(Boolean)
  if (!id) return null
  const field = type === 'facilities' ? 'facilityId' : type === 'assets' ? 'assetId' : type === 'vendors' ? 'vendorId' : ''
  if (!field) return null
  const reservations = state.collections.reservations.filter(row => row[field] === id)
  const events = state.collections.events.filter(row => row[field] === id || reservations.some(reservation => reservation.eventId === row.id) || (type === 'assets' && Array.isArray(row.assetIds) && row.assetIds.includes(id)))
  return <Panel title="Connected parish events & reservations"><p>This operational record participates in the ChMS calendar through its existing stable identifier. Event bookings do not post financial entries automatically.</p>{events.map(event => <Link key={event.id} href={`/events/${event.id}`} className="chms-list-row"><span><strong>{String(event.title ?? event.name)}</strong><small>{formatParishDate(event.start ?? event.date, state.settings.timezone)}</small></span><span>View event →</span></Link>)}{events.length === 0 && <p>No visible event reservations for this record.</p>}<Button tone="secondary" onClick={() => go('/events')}>Open parish calendar</Button></Panel>
}
