import { useEffect, useRef, useState } from 'react'
import { formatParishDate } from '../../domain/dates'
import { useChms } from '../api'
import { DEMO_NOW, type ChmsRow } from '../core'
import { Button, DataTable, Field, Notice, Panel, StatusBadge } from '../ui'
import { TeamDownload } from '../ministries/TeamDownload'
import { communicationsHistoryCsv } from '../modules/communications'
import { useAction, useAudience } from './actions'
import { audienceLabel, audienceOf, channels, isFuture, personName, type Start } from './desk'
import { Review } from './Review'

type QueueReview = {
  reviewId:string
  reviewRevision:number
  items:{id:string;eligibleCount?:number;excludedCount?:number;reason?:string}[]
}

function Queue({ rows }: { rows: ChmsRow[] }) {
  const { state, clearNotice } = useChms()
  const { busy, run, error } = useAction()
  const [outcome, setOutcome] = useState<{ ids: string[]; deliveries: number; failures: { id: string; reason: string }[] }>()
  const summary = useRef<HTMLDivElement>(null)
  useEffect(() => { if (outcome) summary.current?.focus() },[outcome])
  const [review,setReview] = useState<QueueReview>()
  const current = review?.reviewRevision === state.revision ? review : undefined
  const due = rows.filter(row => row.status === 'scheduled' && !isFuture(row))
  const future = rows.filter(row => row.status === 'scheduled' && isFuture(row))
  async function reviewDue() {
    setOutcome(undefined)
    setReview(undefined)
    if (current) return
    const result = await run('communications.previewDue')
    if (!result) return
    clearNotice()
    const {reviewId,reviewRevision,items} = result
    setReview({reviewId,reviewRevision,items})
  }
  async function processDue() {
    if (!current) return
    const result = await run('communications.deliverDue',{ reviewId:current.reviewId },() => setReview(undefined))
    if (!result) return
    setOutcome({ ids: result.ids || [], deliveries: result.deliveredCount, failures: result.failures || [] })
    setReview(undefined)
  }
  return <section className="cd-queue" aria-label="Scheduled queue">
    <div className="cd-heading">
      <div><strong>{due.length} due now · {future.length} scheduled later</strong>
        <small>Fixed demo clock · {formatParishDate(DEMO_NOW, state.settings.timezone)} · {state.settings.timezone}</small>
      </div>
      {!!due.length && <Button tone="secondary" disabled={busy} aria-expanded={!!current} onClick={() => void reviewDue()}>{current ? 'Hide queue review' : 'Review due queue'}</Button>}
    </div>
    {review && !current && !!due.length && <p role="status">Parish records have changed. Review the due queue again.</p>}
    {current && !!due.length && <>
      <p>This includes all your due messages, even outside your filters. We recheck consent and skip anyone no longer eligible. New recipients block that message until you review it again.</p>
      <ul>{due.map(row => {
        const item = current.items.find(item => item.id === row.id)
        return <li key={row.id}><strong>{row.title}</strong><small>{channels[row.channel]} · {audienceLabel(state, row)}</small>
          <span>{item?.reason || (item?.eligibleCount ? item.eligibleCount + ' eligible · ' + item.excludedCount + ' excluded' : 'Blocked · no eligible recipients')}</span>
        </li>
      })}</ul>
      <Button busy={busy} onClick={() => void processDue()}>Process due queue — SIMULATED</Button>
    </>}
    {error && <Notice tone="danger">{error}</Notice>}
    {outcome && <div role="status" className="cd-outcome" tabIndex={-1} ref={summary}>
      <strong>{outcome.ids.length} processed · {outcome.deliveries} simulated deliveries · {rows.filter(row => outcome.ids.includes(row.id)).reduce((sum, row) => sum + (row.excludedCount ?? 0), 0)} excluded · {outcome.failures.length} blocked</strong>
      {rows.filter(row => outcome.ids.includes(row.id) && row.reviewedCount > row.recipientCount).map(row =>
        <p key={row.id}><strong>{row.title}</strong> · {row.recipientCount} of {row.reviewedCount} reviewed recipients still eligible at confirmation.</p>)}
      {outcome.failures.map(item => <p key={item.id}><strong>{rows.find(row => row.id === item.id)?.title || item.id}</strong> · {item.reason}</p>)}
    </div>}
  </section>
}

interface CampaignProps {
  rows: ChmsRow[]
  history: (id: string) => void
  compose: (start?: Start) => void
}
function Saved({ row, close, history, compose }: Omit<CampaignProps, 'rows'> & { row: ChmsRow; close: () => void }) {
  const check = useAudience(audienceOf(row))
  return <Review row={row} check={check} close={close} copy={() => compose({ type: 'copy', row })} history={() => history(row.id)}/>
}
export function Campaigns({ rows, history, compose }: CampaignProps) {
  const { state } = useChms()
  const [search, find] = useState('')
  const [filter, choose] = useState('all')
  const [id, select] = useState('')
  const selected = rows.find(row => row.id === id)
  if (selected) return <Saved row={selected} history={history} compose={compose} close={() => select('')}/>
  const query = search.trim().toLowerCase()
  const matching = rows.filter(row => (filter === 'all' || row.status === filter) &&
    [row.title, row.channel, channels[row.channel], row.audienceId, audienceLabel(state, row), row.id].join(' ').toLowerCase().includes(query))
  return <Panel title="Campaigns & scheduled queue" className="cd-records">
    <Queue rows={rows}/>
    <div className="cd-filters">
      <Field label="Search campaigns" type="search" value={search} placeholder="Title, channel or audience" onChange={e => find(e.target.value)}/>
      <Field label="Campaign status" kind="select" value={filter} options={['all','draft','scheduled','sent','cancelled'].map(value => ({ value, label: value === 'all' ? 'All statuses' : value.charAt(0).toUpperCase() + value.slice(1) }))} onChange={e => choose(e.target.value)}/>
      {(search || filter !== 'all') && <Button tone="quiet" onClick={() => { find(''); choose('all') }}>Clear filters</Button>}
    </div>
    <p className="cd-caption" role="status">{matching.length} of {rows.length} campaigns · Select a title to review, reuse or cancel a message.</p>
    {rows.length ? <DataTable label="Campaigns" rows={matching} empty="No campaigns match these filters." columns={[
      { key: 'title', label: 'Review campaign', render: row => <>
        <button type="button" className="cd-title" onClick={() => select(row.id)}>{row.title}</button><small>{channels[row.channel]}</small>
      </> },
      { key: 'audienceKind', label: 'Audience', render: row => <>{audienceLabel(state, row)}
        {row.status === 'sent' && <small>{row.recipientCount} simulated · {row.excludedCount} excluded</small>}</> },
      { key: 'sendAt', label: 'Scheduled (parish time)', render: row => row.sendAt ? formatParishDate(row.sendAt, state.settings.timezone) : 'Not scheduled' },
      { key: 'status', label: 'Status', render: row => <StatusBadge value={row.status}/> },
      { key: 'actions', label: 'Actions', sortable: false, render: row => ['draft','scheduled'].includes(row.status) ?
        <Button tone="secondary" size="sm" onClick={() => select(row.id)}>{isFuture(row) ? 'Review schedule' : 'Review SIMULATED send'}</Button> :
        <Button tone="quiet" size="sm" onClick={() => compose({ type: 'copy', row })}>Reuse message</Button> },
    ]}/> : <Button tone="secondary" onClick={() => compose()}>Compose a draft</Button>}
  </Panel>
}

export function DeliveryHistory({ campaign = '' }: { campaign?: string }) {
  const { state } = useChms()
  const { deliveries, messages, people } = state.collections
  const [search, find] = useState('')
  const [read, filter] = useState('all')
  const [id, select] = useState(campaign)
  const query = search.trim().toLowerCase()
  const names = new Map(people.map(person => [person.id, personName(person)]))
  const subjects = new Map(messages.map(row => [row.id, row.title]))
  const records = deliveries.map<ChmsRow>(row => ({ ...row,
    title: subjects.get(row.messageId) || 'Message unavailable', recipient: names.get(row.personId) || 'Protected parish identity',
  })).filter(row => (!id || row.messageId === id) && (read === 'all' || (read === 'read') === !!row.readAt) &&
    [row.title, row.recipient, row.channel, channels[row.channel], row.id, row.messageId, row.personId].join(' ').toLowerCase().includes(query))
  const readCount = records.filter(row => row.readAt).length
  return <Panel title="Delivery history" className="cd-records" action={
    <TeamDownload filename="communications-simulated-deliveries.csv" view={JSON.stringify([id,query,read])}
      content={() => communicationsHistoryCsv(records)}>Export visible history CSV</TeamDownload>
  }>
    <p>Simulated deliveries only. Read status reflects activity in this parish workspace.</p>
    {id && <div className="cd-heading"><strong>{subjects.get(id)}</strong><Button tone="quiet" onClick={() => select('')}>All messages</Button></div>}
    <div className="cd-filters">
      <Field label="Search history by message, recipient, or channel" type="search" value={search} placeholder="Title, recipient, channel or ID" onChange={e => find(e.target.value)}/>
      <Field label="Read status" kind="select" value={read} options={[{value:'all', label:'All records'}, {value:'read', label:'Read'}, {value:'unread', label:'Unread'}]} onChange={e => filter(e.target.value)}/>
      {(search || read !== 'all') && <Button tone="quiet" onClick={() => { find(''); filter('all') }}>Clear search</Button>}
    </div>
    <p className="cd-caption" role="status">{records.length} of {deliveries.length} visible records · {readCount} read · {records.length - readCount} unread</p>
    <DataTable label="Simulated deliveries" rows={records} empty="No simulated deliveries match this view." columns={[
      { key:'title', label:'Message', render: row => <><button type="button" className="cd-title" onClick={() => select(row.messageId)}>{row.title}</button><small>{channels[row.channel]}</small></> },
      { key:'recipient', label:'Recipient', render: row => <>{row.recipient}<small>{row.personId}</small></> },
      { key:'deliveredAt', label:'Parish time', render: row => formatParishDate(row.deliveredAt, state.settings.timezone) },
      { key:'status', label:'Delivery status', render: row => <StatusBadge value={row.status}/> },
      { key:'readAt', label:'Read status', render: row => row.readAt ? <>Read<small>{formatParishDate(row.readAt, state.settings.timezone)}</small></> : 'Unread' },
    ]}/>
  </Panel>
}
