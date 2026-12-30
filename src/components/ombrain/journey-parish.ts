import type { ChmsApi } from '../../chms/api'
import type { ChmsRow } from '../../chms/core'
import type { OperatorAction, OperatorField, Values } from './ProductOperator'
import { can } from '../../chms/core'
import { currentOperationsCatalog } from '../../chms/modules/events'
import { parishInstant } from '../../chms/modules/event-calendar'
import { PERSON_STATUSES, RELATIONSHIP_KINDS } from '../../chms/modules/people'
import { REQUEST_TYPES, COUNCIL_POSITIONS } from '../../chms/modules/orthodox'
import { COMMUNICATION_CHANNELS, AUDIENCE_KINDS } from '../../chms/modules/communications'
import { WORKFLOW_TYPES, workflowStaffAccess, type WorkflowField } from '../../chms/modules/workflows'
import { accepted, choice, date, field, linked, optional } from './journey-inputs'

const list = (value?: string) => value?.split(',').map(item => item.trim()).filter(Boolean) || []
const label = (row: ChmsRow) => ({
  id: row.id, name: row.name || row.title || [row.firstName, row.lastName].filter(Boolean).join(' ') || row.id,
})
const title = field('title', 'Title')
const description = field('description', 'Description', true, 'textarea')
const amount = field('amount', 'Amount (USD)')
const startDate = date('startDate', 'Start date')
const endDate = date('endDate', 'End date')
const body = field('body', 'Message', true, 'textarea')

export function parishActions(api: ChmsApi, allowed: ReadonlySet<string>) {
  const { state, context } = api
  const actions: OperatorAction[] = []
  if (state.settings.demo !== true || context.tenantId !== state.tenantId || api.role !== context.role) return actions
  const c = state.collections
  const office = can(context, 'people.manage')
  const people = c.people.map(label)
  const person = linked('personId', 'Person', people)
  const household = linked('householdId', 'Household', c.households.map(label))
  const home = (id: string) => {
    const selected = c.people.find(row => row.id === id)
    if (!selected?.householdId) throw Error('Check the current household for this person.')
    return { expectedHouseholdId: selected.householdId }
  }
  const operations = currentOperationsCatalog(state)
  const facility = linked('facilityId', 'Facility', operations.facilities.filter(item => item.status === 'active'))
  const event = linked('eventId', 'Event', c.events.map(label))
  const ministry = linked('ministryId', 'Ministry', c.ministries.map(label))
  const fund = linked('fundId', 'Fund', c.funds.filter(r => r.status === 'active').map(label))
  const campaign = linked('campaignId', 'Campaign', c.campaigns.map(label))
  const channel = choice('channel', 'Channel', COMMUNICATION_CHANNELS)
  const profile = [
    field('firstName', 'First name'), field('lastName', 'Last name'), optional('ecclesiasticalName', 'Ecclesiastical name'),
    optional('baptismalName', 'Baptismal name'), date('birthDate', 'Birth date', false),
    field('email', 'Email', false, 'email'), optional('phone', 'Phone'), optional('address', 'Address'),
  ]
  const status = choice('status', 'Membership', PERSON_STATUSES)
  const membership = [status, date('deceasedDate', 'Date of death', false), optional('transferParish', 'Transfer parish')]
  const routes: Record<string, string> = {
    people: '/people', events: '/events', ministries: '/ministries', orthodox: '/orthodox',
    communications: '/communications', giving: '/stewardship', finance: '/stewardship', workflows: '/forms',
  }
  // Action IDs come from the native role-filtered catalog. Only explicitly mapped commands can run.
  function add(command: string, label: string, fields: OperatorField[],
    payload: (v: Values) => Record<string, unknown> = v => v,
    initial: Values = {}, id = command, submitLabel = 'Save in local demo') {
    if (!allowed.has(command)) return
    actions.push({ id, label, fields, initial, submitLabel, async run(values, key) {
      if (api.busy || !allowed.has(command)) throw Error('Check your parish workspace before continuing.')
      const result = await api.command(command, payload(accepted(fields, values)), key)
      const savedId = result?.record?.id || result?.ids?.[0]
      if (!result?.message || !savedId) throw Error('Check the parish workspace before retrying.')
      const href = context.role === 'parishioner' ? '/my-parish' : routes[command.split('.')[0]]
      return { message: result.message + ' Reference ' + savedId + '.', href, linkLabel: 'Open workspace' }
    } })
  }
  add('people.createFamily', 'Register a new family',
    [field('householdName', 'Household name'), ...profile, ...membership], v => v, { status: 'active' })
  add('people.addPerson', 'Add a person to a household', [household, ...profile, ...membership], v => v, { status: 'active' })
  add('people.addRelationship', 'Add a family relationship', [
    linked('fromPersonId', 'First person', people), linked('toPersonId', 'Second person', people),
    choice('kind', 'Relationship', RELATIONSHIP_KINDS),
  ])
  add('people.requestCorrection', 'Request a profile correction', [person, field('reason', 'Reason'),
    ...profile.map(f => ({ ...f, required: false }))], ({ personId, reason, ...changes }) =>
    ({ personId, reason, changes, expectedProfileVersion: c.people.find(p => p.id === personId)?.profileVersion ?? 0 }))

  const times = [date('day', 'Event date'), field('startTime', 'Start time', true, 'time'),
    date('lastDay', 'End date if different', false), field('endTime', 'End time', true, 'time')]
  function interval({ day, lastDay, startTime, endTime, ...rest }: Values) {
    return { ...rest, start: parishInstant(day + 'T' + startTime, state.settings.timezone),
      end: parishInstant((lastDay || day) + 'T' + endTime, state.settings.timezone) }
  }
  add('events.create', 'Create event and reserve space', [
    title, { ...description, required: false }, ...times, facility,
    linked('vendorId', 'Vendor', operations.vendors.filter(row => row.status === 'active'), false),
    optional('equipment', 'Equipment IDs, comma separated'), field('capacity', 'Capacity'),
    choice('visibility', 'Visibility', ['private', 'public']), choice('type', 'Type', ['community', 'liturgical']),
    choice('recurrence', 'Repeat', ['none', 'weekly', 'monthly']), optional('fee', 'Fee (USD)'),
  ], ({ equipment, ...v }) => ({ ...interval(v), assetIds: list(equipment) }), { recurrence: 'none' })
  add('events.register', 'Register for an event', [event, person, { ...household, required: false },
    optional('additional', 'Additional household member IDs, comma separated')],
  ({ additional, ...v }) => {
    const participantIds = [v.personId, ...list(additional)]
    return { ...v, participantIds, count: participantIds.length }
  })
  add('events.reserve', 'Reserve a facility or equipment', [event, ...times,
    { ...facility, required: false }, linked('assetId', 'Equipment', operations.assets.filter(a => a.status === 'active'), false)], interval)
  add('events.scheduleNext', 'Create next recurring event',
    [linked('id', 'Recurring event', c.events.filter(e => e.recurrence?.frequency && e.recurrence.frequency !== 'none').map(label))])
  add('events.checkIn', 'Check in an event registration', [field('registrationId', 'Registration ID')])

  if (context.role !== 'ministry_leader') add('ministries.create', 'Create ministry', [
    field('name', 'Ministry name'), linked('leaderPersonId', 'Leader', people), description])
  add('ministries.openRole', 'Post a volunteer opening', [ministry, event, field('roleLabel', 'Volunteer role'),
    field('needed', 'Volunteers needed'), { ...description, required: false }], v => {
    const selected = c.events.find(e => e.id === v.eventId)
    return { ...v, needed: Number(v.needed), expectedStart: selected?.start, expectedEnd: selected?.end }
  })
  add('ministries.apply', 'Apply to volunteer', [ministry, person, field('availability', 'Availability'), optional('openingId', 'Opening ID')])
  add('ministries.assign', 'Create volunteer assignment', [ministry, person, event, field('roleLabel', 'Duty'),
    date('date', 'Assignment date'), choice('recurrence', 'Repeat', ['none', 'weekly', 'monthly']), { ...endDate, required: false }],
    v => v, { recurrence: 'none' })
  add('orthodox.submitRequest', 'Submit a parish service request', [
    choice('type', 'Service', REQUEST_TYPES), person, date('requestedDate', 'Requested date'),
    optional('names', 'Memorial names, comma separated'), optional('notes', 'Notes'),
  ], v => ({ ...v, ...(office ? home(v.personId) : {}) }))
  if (office) add('orthodox.saveCouncilMember', 'Add a council term', [
    person, choice('position', 'Position', COUNCIL_POSITIONS), date('termStart', 'Term start'), date('termEnd', 'Term end'),
    choice('status', 'Status', ['active', 'inactive']), optional('notes', 'Notes')])
  add('communications.saveTemplate', 'Create message template', [field('name', 'Template name'), title, channel, body])
  add('communications.compose', 'Draft a message or bulletin', [title, channel,
    choice('audienceKind', 'Audience', context.role === 'ministry_leader' ? ['ministry', 'person'] : AUDIENCE_KINDS),
    optional('audienceId', 'Audience ID, tag or status'), body], v => v, {}, 'communications.compose', 'Save draft without sending')

  const memo = optional('memo', 'Memo or dedication')
  add('giving.openBatch', 'Open contribution batch', [
    field('name', 'Batch name'), date('date', 'Deposit date'), choice('method', 'Method', ['cash', 'check']),
    { ...event, required: false }])
  add('giving.record', 'Record a contribution', [amount, date('date', 'Gift date'), fund,
    choice('method', 'Method', ['cash', 'check', 'simulated_online']),
    linked('batchId', 'Batch for cash or check', c.givingBatches.map(label), false),
    { ...person, required: false }, { ...household, required: false }, { ...campaign, required: false }, memo,
    optional('memorialName', 'Memorial name')])
  add('giving.pledge', 'Create pledge', [person, fund, campaign, amount, startDate, endDate])
  add('giving.recurring', 'Create simulated recurring gift', [person, fund,
    { ...campaign, required: false }, amount, startDate, { ...endDate, required: false },
    choice('frequency', 'Frequency', ['weekly', 'monthly']), memo])
  add('finance.saveBudget', 'Set monthly budget', [fund, field('month', 'Budget month', true, 'month'),
    choice('category', 'Category', ['income', 'expense']), amount], v => v, {}, 'finance.saveBudget', 'Save or replace budget')
  add('finance.submitRequest', 'Submit financial request', [
    choice('type', 'Request type', ['reimbursement', 'invoice', 'purchase', 'expense']), fund, amount,
    date('date', 'Date'), field('payee', 'Payee'), field('purpose', 'Purpose'), optional('evidenceReference', 'Evidence reference')])

  add('workflows.note', 'Add note to a request', [field('id', 'Submission ID'), field('notes', 'Note', true, 'textarea'),
    choice('visibility', 'Visibility', can(context, 'forms.manage') ? ['requester', 'staff'] : ['requester'])])
  add('workflows.saveForm', 'Create intake form', [
    choice('type', 'Workflow', WORKFLOW_TYPES.filter(type => workflowStaffAccess(context, type))),
    title, description, choice('isPublic', 'Audience', ['public', 'staff']),
    choice('assigneeRole', 'Default assignee', ['administrator', 'priest', 'secretary', 'treasurer', 'operations', 'maintenance', 'ministry_leader']),
    field('questions', 'Required questions, one per line', true, 'textarea'),
  ], ({ questions, isPublic, ...v }) => ({
    ...v, isPublic: isPublic === 'public',
    fields: questions.split('\n').filter(q => q.trim()).map((question, index) => ({
      key: 'question' + (index + 1), type: 'textarea', label: question.trim(), required: true,
    })),
  }))
  // Use the role-filtered, published form definitions, including newly added forms.
  for (const form of c.forms) {
    if (form.status !== 'published' || !Array.isArray(form.fields)) continue
    const fields = form.fields.map((input: WorkflowField): OperatorField => {
      const key = 'answer_' + input.key
      if (input.type === 'boolean') return choice(key, input.label, ['true', 'false'], input.required)
      if (input.type === 'select') return choice(key, input.label, input.options || [], input.required)
      const kind = input.type === 'date' || input.type === 'email' || input.type === 'textarea' ? input.type : 'text'
      return { ...field(key, input.label, input.required, kind), hint: input.help, maxLength: input.maxLength }
    })
    add('workflows.submit', 'Submit ' + form.title, [person, ...fields], ({ personId, ...answers }) => ({
      formId: form.id, personId, ...(office ? home(personId) : {}),
      data: Object.fromEntries(Object.entries(answers).map(([key, value]) => [key.slice(7), value])),
    }), {}, 'form.' + form.id + '.' + form.version)
  }
  return actions
}
