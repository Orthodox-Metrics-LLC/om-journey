import { useEffect, useState } from 'react'
import { useChms } from '../api'
import { formatParishDate } from '../../domain/dates'
import { can, DEMO_NOW } from '../core'
import type { ChmsRow } from '../core'
import { ActionForm, Actions, Button, DataTable, DownloadButton, Field, Grid, MetricCard, nameOf, Notice, PageHeader, Panel, StatusBadge } from '../ui'
import { AUDIENCE_KINDS, COMMUNICATION_CHANNELS, communicationsHistoryCsv, omCommunicationServiceAdapter } from './communications'

const channelLabels: Record<string, string> = { announcement: 'Parish announcement (in-app)', ministry_announcement: 'Ministry announcement (in-app)', email: 'Email — SIMULATED', sms: 'SMS — SIMULATED', direct: 'Direct message (in-app)', group: 'Group message (in-app)', newsletter: 'Newsletter email — SIMULATED', bulletin: 'Parish bulletin (in-app)' }
const audienceLabels: Record<string, string> = { all: 'All contactable parish people', person: 'One person', household: 'Household', tag: 'Directory tag', status: 'Membership status', ministry: 'Ministry roster' }
type View = 'inbox' | 'compose' | 'campaigns' | 'templates' | 'history' | 'preferences'
const views: { id: View; label: string; manager?: boolean }[] = [{ id: 'inbox', label: 'Inbox' }, { id: 'compose', label: 'Compose', manager: true }, { id: 'campaigns', label: 'Campaigns & queue', manager: true }, { id: 'templates', label: 'Templates', manager: true }, { id: 'history', label: 'Delivery history' }, { id: 'preferences', label: 'Consent & preferences' }]
function initialView(path: string): View {
  const tail = path.split('/').filter(Boolean).at(-1)
  if (tail === 'scheduled' || tail === 'queue') return 'campaigns'
  if (tail === 'notifications') return 'inbox'
  return views.some(view => view.id === tail) ? tail as View : 'inbox'
}
interface ComposeValues { title: string; body: string; channel: string; audienceKind: string; audienceId: string; sendAt: string }
interface Preview { revision: number; eligibleCount: number; excludedCount: number; candidateCount: number; recipients: { personId: string; name: string }[] }
const emptyTemplate = { id: '', name: '', title: '', body: '', channel: 'announcement' }

export default function CommunicationsPage({ path = '/communications' }: { path?: string }) {
  const { state, context, command, busy, role } = useChms()
  const manager = can(context, 'communications.manage'), leader = role === 'ministry_leader'
  const defaultCompose = (): ComposeValues => ({ title: '', body: '', channel: leader ? 'ministry_announcement' : 'announcement', audienceKind: leader ? 'ministry' : 'all', audienceId: leader ? 'm001' : '', sendAt: '' })
  const [view, setView] = useState<View>(() => initialView(path))
  const [compose, setCompose] = useState<ComposeValues>(defaultCompose)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [selectedTemplate, setSelectedTemplate] = useState('')
  const [template, setTemplate] = useState(emptyTemplate)
  const [savedMessageId, setSavedMessageId] = useState('')
  const [selectedMessageId, setSelectedMessageId] = useState('')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [error, setError] = useState('')
  const [resultText, setResultText] = useState('')
  const [queueFailures, setQueueFailures] = useState<{ id: string; reason: string }[]>([])
  useEffect(() => { setView(initialView(path)) }, [path])
  useEffect(() => {
    setCompose(defaultCompose()); setPreview(null); setSelectedTemplate(''); setTemplate(emptyTemplate); setSavedMessageId(''); setSelectedMessageId(''); setError(''); setResultText(''); setQueueFailures([]); setSearch(''); setFilter('all')
  }, [role])
  useEffect(() => { setPreview(null) }, [compose.channel, compose.audienceKind, compose.audienceId])
  useEffect(() => { setPreview(previous => previous && previous.revision !== state.revision ? null : previous) }, [state.revision])
  const activeView = !manager && views.find(item => item.id === view)?.manager ? 'inbox' : view
  const messages = state.collections.messages, deliveries = state.collections.deliveries, notifications = state.collections.notifications, templates = state.collections.templates
  // Non-manager projections deliberately have no campaign audience/ownership fields.
  const campaigns = messages.filter(message => message.ownerActorId && (!leader || message.ownerActorId === context.actorId))
  const due = campaigns.filter(message => message.status === 'scheduled' && Date.parse(message.sendAt) <= Date.parse(DEMO_NOW))
  const queued = campaigns.filter(message => message.status === 'scheduled')
  const unread = notifications.filter(notification => notification.status === 'unread')
  const sentMessages = messages.filter(message => message.status === 'sent')
  const selectedMessage = messages.find(message => message.id === selectedMessageId)
  const savedMessage = messages.find(message => message.id === savedMessageId)
  const family = state.collections.people.filter(person => person.id === context.personId || person.householdId === context.householdId)
  const selfPerson = family.find(person => person.id === context.personId)
  const leaderPeople = new Set<string>(state.collections.volunteers.filter(volunteer => volunteer.status === 'active' && volunteer.ministryId === 'm001').map(volunteer => volunteer.personId))
  const personChoices = leader ? [...leaderPeople].map(id => state.collections.people.find(person => person.id === id) ?? { id, tenantId: context.tenantId, createdAt: '', updatedAt: '', name: 'Protected roster identity' }) : state.collections.people.filter(person => ['active', 'visitor', 'catechumen'].includes(person.status))
  const referenceOptions = compose.audienceKind === 'person' ? personChoices.map(person => ({ value: person.id, label: `${nameOf(person)} · ${person.id}` })) : compose.audienceKind === 'household' ? state.collections.households.filter(row => row.status === 'active').map(row => ({ value: row.id, label: nameOf(row) })) : compose.audienceKind === 'ministry' ? state.collections.ministries.filter(row => row.status === 'active' && (!leader || row.id === 'm001')).map(row => ({ value: row.id, label: nameOf(row) })) : compose.audienceKind === 'tag' ? [...new Set<string>(state.collections.people.flatMap(person => Array.isArray(person.tags) ? person.tags : []))].sort().map(tag => ({ value: tag, label: tag })) : ['active', 'visitor', 'catechumen'].map(status => ({ value: status, label: status.charAt(0).toUpperCase() + status.slice(1) }))
  async function run(action: string, payload: Record<string, any> = {}) {
    setError(''); setResultText('')
    try { const result = await command(action, payload); setResultText(result.message); return result }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'The action could not be saved.'); return null }
  }
  function updateCompose(key: keyof ComposeValues, value: string) {
    setSavedMessageId('')
    setCompose(previous => ({ ...previous, [key]: value, ...(key === 'audienceKind' ? { audienceId: value === 'ministry' && leader ? 'm001' : '' } : {}) }))
  }
  function useTemplate(row: ChmsRow) {
    setSelectedTemplate(row.id); setSavedMessageId(''); setPreview(null)
    setCompose(previous => ({ ...previous, title: row.title, body: row.body, channel: row.channel, ...(row.channel === 'direct' ? { audienceKind: 'person', audienceId: '' } : row.channel === 'ministry_announcement' ? { audienceKind: 'ministry', audienceId: row.ministryId || (leader ? 'm001' : '') } : {}) })); setView('compose')
  }
  const matchingCampaigns = campaigns.filter(message => (filter === 'all' || message.status === filter) && [message.title, message.channel, message.audienceId].join(' ').toLowerCase().includes(search.toLowerCase()))
  const messageTitles = new Map(messages.map(message => [message.id, message.title]))
  const recipientNames = new Map(state.collections.people.map(person => [person.id, nameOf(person)]))
  const matchingDeliveries = deliveries.map<ChmsRow>(delivery => ({
    ...delivery,
    messageTitle: messageTitles.get(delivery.messageId) ?? 'Message unavailable',
    recipientName: recipientNames.get(delivery.personId) ?? 'Protected parish identity',
  })).filter(delivery => [delivery.messageTitle, delivery.recipientName, delivery.channel, delivery.id, delivery.messageId, delivery.personId].join(' ').toLowerCase().includes(search.toLowerCase()))
  return <>
    <PageHeader title="Communications" subtitle="Parish announcements, addressed messages, consent, and a fictional delivery queue." context={<StatusBadge tone="warning">SIMULATED · OM service not connected</StatusBadge>} />
    <Notice tone="warning" title="No real email or SMS will be sent">{omCommunicationServiceAdapter.name}. All channels use the local simulation adapter. An authorized user processes scheduled messages using the demo clock.</Notice>
    <Grid>
      <MetricCard label="Unread notifications" value={unread.length} context="Your projected inbox only" />
      <MetricCard label="Visible sent messages" value={sentMessages.length} context="Announcements and permitted addressed messages" />
      <MetricCard label={manager ? 'Scheduled campaigns' : 'Your delivery history'} value={manager ? queued.length : deliveries.length} context={manager ? `${due.length} due at the fixed demo clock` : 'Persisted SIMULATED deliveries'} />
      <MetricCard label="SIMULATED deliveries" value={deliveries.filter(delivery => delivery.mode === 'SIMULATED').length} context="Only records permitted by your role" />
    </Grid>
    <Actions>{views.filter(item => !item.manager || manager).map(item => <Button key={item.id} tone={activeView === item.id ? 'primary' : 'secondary'} aria-pressed={activeView === item.id} onClick={() => { setView(item.id); setSearch(''); setFilter('all'); setError(''); setResultText('') }}>{item.label}</Button>)}</Actions>
    {error && <Notice tone="danger">{error}</Notice>}{resultText && <Notice tone="success">{resultText}</Notice>}

    {activeView === 'inbox' && <>
      <Panel title="Your notifications"><DataTable rows={notifications} empty="You have no addressed notifications. Public parish announcements are below." columns={[{ key: 'title', label: 'Notification' }, { key: 'status', label: 'Status', render: row => <StatusBadge value={row.status} /> }, { key: 'mode', label: 'Delivery mode' }, { key: 'read', label: 'Action', render: row => <Button size="sm" tone="secondary" busy={busy} disabled={row.status === 'read'} onClick={() => { void run('communications.markRead', { id: row.id }) }}>Mark read</Button> }]} />
        {notifications.map(notification => <details key={notification.id}><summary>{notification.title}</summary><p style={{ whiteSpace: 'pre-wrap' }}>{notification.body}</p></details>)}
      </Panel>
      <Panel title="Announcements & addressed messages"><DataTable rows={sentMessages} onSelect={row => setSelectedMessageId(row.id)} columns={[{ key: 'title', label: 'Read message' }, { key: 'channel', label: 'Channel', render: row => channelLabels[row.channel] ?? row.channel }, { key: 'mode', label: 'Mode' }]} empty="No announcements or messages are available for this identity." /></Panel>
    </>}

    {activeView === 'compose' && manager && <>
      <Panel title="Compose a SIMULATED message">
        <form className="chms-form" onSubmit={async event => {
          event.preventDefault()
          let sendAt = ''
          if (compose.sendAt) {
            const instant = new Date(compose.sendAt)
            if (!Number.isFinite(instant.getTime())) { setError('Choose a valid scheduled time.'); return }
            sendAt = instant.toISOString()
          }
          const result = await run('communications.compose', { ...compose, sendAt })
          if (result?.record) setSavedMessageId(result.record.id)
        }}>
          <div className="chms-form-grid">
            <Field label="Start from a saved template" kind="select" value={selectedTemplate} options={[{ value: '', label: 'Write a new message' }, ...templates.map(row => ({ value: row.id, label: row.name }))]} onChange={event => { const row = templates.find(item => item.id === event.target.value); if (row) useTemplate(row); else setSelectedTemplate('') }} />
            <Field label="Channel" kind="select" value={compose.channel} options={COMMUNICATION_CHANNELS.map(channel => ({ value: channel, label: channelLabels[channel] }))} onChange={event => updateCompose('channel', event.target.value)} />
            <Field label="Title" value={compose.title} required onChange={event => updateCompose('title', event.target.value)} />
            <Field label="Audience" kind="select" value={compose.audienceKind} options={AUDIENCE_KINDS.filter(kind => !leader || ['ministry', 'person'].includes(kind)).map(kind => ({ value: kind, label: audienceLabels[kind] }))} onChange={event => updateCompose('audienceKind', event.target.value)} help={leader ? 'Only ministry m001 or a person on its active roster is permitted.' : 'Inactive, transferred, and deceased people are excluded from all new delivery.'} />
            {compose.audienceKind !== 'all' && <Field label="Audience reference" kind="select" value={compose.audienceId} required options={[{ value: '', label: 'Choose a permitted reference' }, ...referenceOptions]} onChange={event => updateCompose('audienceId', event.target.value)} help="References come from the shared parish records, not a separate recipient list." />}
            <Field label="Scheduled time (optional)" type="datetime-local" value={compose.sendAt} onChange={event => updateCompose('sendAt', event.target.value)} help={`Your browser timezone is ${Intl.DateTimeFormat().resolvedOptions().timeZone}. Leave blank to save a draft.`} />
          </div>
          <Field label="Message body" kind="textarea" rows={8} required value={compose.body} onChange={event => updateCompose('body', event.target.value)} help="Plain text only. Email/newsletter require email consent; SMS requires SMS consent. In-app channels do not use email/SMS transports." />
          <Actions><Button type="submit" busy={busy}>{compose.sendAt ? 'Save SIMULATED scheduled message' : 'Save draft (no send)'}</Button><Button tone="secondary" busy={busy} onClick={async () => { const result = await run('communications.preview', { channel: compose.channel, audienceKind: compose.audienceKind, audienceId: compose.audienceId }); if (result) setPreview({ ...(result as unknown as Preview), revision: state.revision + 1 }) }}>Preview eligible audience</Button></Actions>
        </form>
        {savedMessage && <Notice tone="info" title={`Saved ${savedMessage.id} · ${savedMessage.status}`}>
          <p>{savedMessage.status === 'scheduled' ? `Queued for ${formatParishDate(savedMessage.sendAt, state.settings.timezone)} (parish time).` : 'Review the message before confirming a simulated send.'} This never sends real email or SMS.</p>
          {['draft', 'scheduled'].includes(savedMessage.status) && <Button busy={busy} disabled={Boolean(savedMessage.sendAt && Date.parse(savedMessage.sendAt) > Date.parse(DEMO_NOW))} onClick={() => { void run('communications.send', { id: savedMessage.id }) }}>Confirm SIMULATED send</Button>}
        </Notice>}
      </Panel>
      {preview && <Panel title="Current segment preview"><p>{preview.eligibleCount} eligible of {preview.candidateCount}; {preview.excludedCount} excluded. The server rechecks status and consent at send time.</p><DataTable rows={preview.recipients.map(recipient => ({ id: recipient.personId, tenantId: context.tenantId, createdAt: '', updatedAt: '', ...recipient }))} columns={[{ key: 'name', label: 'Eligible fictional recipient' }, { key: 'personId', label: 'Shared person ID' }]} /></Panel>}
    </>}

    {activeView === 'campaigns' && manager && <Panel title="Campaigns & scheduled queue" action={<Button busy={busy} onClick={async () => { const result = await run('communications.deliverDue'); if (result) setQueueFailures(result.failures ?? []) }}>Process due queue — SIMULATED</Button>}>
      <p>Consent and roster membership are evaluated at execution. Future messages remain queued. Blocked messages remain scheduled and are listed below.</p>
      <div className="chms-form-grid"><Field label="Search campaigns" value={search} onChange={event => setSearch(event.target.value)} /><Field label="Campaign status" kind="select" value={filter} options={['all', 'draft', 'scheduled', 'sent', 'cancelled'].map(status => ({ value: status, label: status }))} onChange={event => setFilter(event.target.value)} /></div>
      <DataTable rows={matchingCampaigns} onSelect={row => setSelectedMessageId(row.id)} columns={[{ key: 'title', label: 'Review campaign' }, { key: 'channel', label: 'Channel', render: row => channelLabels[row.channel] }, { key: 'audienceKind', label: 'Audience', render: row => `${audienceLabels[row.audienceKind]}${row.audienceId ? ` · ${row.audienceId}` : ''}` }, { key: 'status', label: 'Status', render: row => <StatusBadge value={row.status} /> }, { key: 'sendAt', label: 'Scheduled (parish time)', render: row => formatParishDate(row.sendAt, state.settings.timezone) }, { key: 'actions', label: 'Actions', render: row => ['draft', 'scheduled'].includes(row.status) ? <Actions><Button size="sm" tone="secondary" busy={busy} disabled={Boolean(row.sendAt && Date.parse(row.sendAt) > Date.parse(DEMO_NOW))} onClick={() => setSelectedMessageId(row.id)}>Review SIMULATED send</Button><Button size="sm" tone="quiet" busy={busy} onClick={() => { void run('communications.cancel', { id: row.id }) }}>Cancel unsent</Button></Actions> : <span>No further send action</span> }]} />
      {queueFailures.length > 0 && <Notice tone="warning" title="Blocked queue items">{queueFailures.map(failure => <p key={failure.id}>{failure.id}: {failure.reason}</p>)}</Notice>}
    </Panel>}

    {activeView === 'templates' && manager && <Grid>
      <Panel title="Saved templates"><DataTable rows={templates} columns={[{ key: 'name', label: 'Template' }, { key: 'channel', label: 'Channel', render: row => channelLabels[row.channel] }, { key: 'scope', label: 'Scope' }, { key: 'actions', label: 'Actions', render: row => <Actions><Button size="sm" tone="secondary" onClick={() => useTemplate(row)}>Use in compose</Button>{(!leader || row.scope === 'ministry' && row.ownerActorId === context.actorId) && <Button size="sm" tone="quiet" onClick={() => setTemplate({ id: row.id, name: row.name, title: row.title, body: row.body, channel: row.channel })}>Edit template</Button>}</Actions> }]} /></Panel>
      <Panel title={template.id ? 'Edit saved template' : 'Create a reusable template'}>
        <form className="chms-form" onSubmit={async event => { event.preventDefault(); const result = await run('communications.saveTemplate', template); if (result) setTemplate(emptyTemplate) }}>
          <Field label="Template name" value={template.name} required onChange={event => setTemplate({ ...template, name: event.target.value })} />
          <Field label="Default title" value={template.title} required onChange={event => setTemplate({ ...template, title: event.target.value })} />
          <Field label="Channel" kind="select" value={template.channel} options={COMMUNICATION_CHANNELS.map(channel => ({ value: channel, label: channelLabels[channel] }))} onChange={event => setTemplate({ ...template, channel: event.target.value })} />
          <Field label="Template body" kind="textarea" rows={8} required value={template.body} onChange={event => setTemplate({ ...template, body: event.target.value })} />
          <Actions><Button type="submit" busy={busy}>Save template (no send)</Button>{template.id && <Button tone="secondary" onClick={() => setTemplate(emptyTemplate)}>Start a new template</Button>}</Actions>
        </form>
      </Panel>
    </Grid>}

    {activeView === 'history' && <Panel title="Persisted SIMULATED delivery history" action={<DownloadButton filename="communications-simulated-deliveries.csv" content={() => communicationsHistoryCsv(matchingDeliveries)}>Export visible history CSV</DownloadButton>}>
      <Field label="Search history by message, recipient, or channel" value={search} onChange={event => setSearch(event.target.value)} />
      <DataTable rows={matchingDeliveries} columns={[
        { key: 'messageTitle', label: 'Message' },
        { key: 'recipientName', label: 'Recipient' },
        { key: 'channel', label: 'Channel', render: row => channelLabels[row.channel] ?? row.channel },
        { key: 'status', label: 'Delivery status', render: row => <StatusBadge value={row.status} /> },
        { key: 'readAt', label: 'Read status', render: row => row.readAt ? 'Read' : 'Unread' },
      ]} empty="No simulated delivery records are visible for this role." />
    </Panel>}

    {activeView === 'preferences' && <Panel title="Consent & communication preferences">
      <p>Email and SMS require explicit opt-in in the shared People & Households record. Changing consent never erases permitted historical delivery records. Public in-app announcements remain visible without email/SMS consent.</p>
      {selfPerson ? <ActionForm key={`${role}-${selfPerson.id}-${state.revision}`} title={`Preferences for ${nameOf(selfPerson)}`} initialValues={{ personId: selfPerson.id, directoryVisible: selfPerson.directoryVisible === true, emailConsent: String(selfPerson.emailConsent === true), smsConsent: String(selfPerson.smsConsent === true) }} fields={[{ key: 'emailConsent', label: 'Consent to parish email/newsletters', options: [{ value: 'false', label: 'Opt out' }, { value: 'true', label: 'Opt in' }] }, { key: 'smsConsent', label: 'Consent to parish SMS', options: [{ value: 'false', label: 'Opt out' }, { value: 'true', label: 'Opt in' }] }]} onSubmit={values => command('people.preferences', { personId: selfPerson.id, directoryVisible: selfPerson.directoryVisible === true, emailConsent: values.emailConsent === 'true', smsConsent: values.smsConsent === 'true' })} submitLabel="Save communication consent" /> : <Notice tone="warning">The shared own-person profile is unavailable. Consent cannot be changed here until the People module is available.</Notice>}
    </Panel>}

    {selectedMessage && ['inbox', 'campaigns'].includes(activeView) && <Panel title={selectedMessage.title} action={<Button tone="quiet" onClick={() => setSelectedMessageId('')}>Close message</Button>}>
      <p><StatusBadge value={selectedMessage.status} /> <StatusBadge tone="warning">SIMULATED</StatusBadge></p>
      <p style={{ whiteSpace: 'pre-wrap' }}>{selectedMessage.body}</p>
      {selectedMessage.status === 'sent' && (notifications.some(notification => notification.messageId === selectedMessage.id) || deliveries.some(delivery => delivery.messageId === selectedMessage.id && delivery.personId === context.personId) || ['announcement', 'bulletin'].includes(selectedMessage.channel) && (!selectedMessage.audienceKind || selectedMessage.audienceKind === 'all')) && <Button tone="secondary" busy={busy} onClick={() => { void run('communications.markRead', { id: selectedMessage.id }) }}>Mark message read</Button>}
      {activeView === 'campaigns' && ['draft', 'scheduled'].includes(selectedMessage.status) && <><p>This is a SIMULATED send only. Consent will be checked now; no real email or SMS will leave the local service.</p><Button busy={busy} disabled={Boolean(selectedMessage.sendAt && Date.parse(selectedMessage.sendAt) > Date.parse(DEMO_NOW))} onClick={() => { void run('communications.send', { id: selectedMessage.id }) }}>Confirm SIMULATED send</Button></>}
    </Panel>}
  </>
}
