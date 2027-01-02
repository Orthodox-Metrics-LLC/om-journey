import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { checkParishView } from './parish-session'
import ProductOperator, { type OperatorAction, type OperatorField } from './ProductOperator'
import { accepted, choice, date, field, linked, optional } from './journey-inputs'

type Props = {
  userId: number
  sessionKey: string
  workspaceView?: string
  onAccessLost?: () => void
  onCreated?: (action: string, id: string) => void
}
type Option = { id: string; name: string }
type Context = { settings?: { currency: string }; userId: number; churchId: 46; actions: string[]; households: Option[]; facilities: Option[] }
type Form = Omit<OperatorAction, 'run'> & { entity: string }

const text = (key: string, label: string, maxLength: number, required = false): OperatorField =>
  ({ ...(required ? field(key, label) : optional(key, label)), maxLength })
const email = { ...field('email', 'Email', false, 'email'), maxLength: 254 }
const phone = text('phone', 'Phone', 64)
const address = text('address', 'Address', 512)
const notes = field('notes', 'Notes', false, 'textarea')
const person = [
  text('firstName', 'First name', 160, true), text('lastName', 'Last name', 160, true),
  choice('status', 'Membership status', ['active', 'visitor', 'catechumen', 'inactive']),
  date('birthDate', 'Birth date', false), text('ecclesiasticalName', 'Ecclesiastical name', 160),
  text('baptismalName', 'Baptismal name', 160), email, phone, address,
]

function forms(context: Context): Form[] {
  const known: Form[] = [
    {
      id: 'people.createFamily', label: 'Register a new family', entity: 'Family', submitLabel: 'Save family',
      fields: [text('householdName', 'Household name', 160, true), ...person], initial: { status: 'active' },
    },
    {
      id: 'people.addPerson', label: 'Add a person to a household', entity: 'Person', submitLabel: 'Save person',
      fields: [linked('householdId', 'Household', context.households), ...person], initial: { status: 'active' },
    },
    {
      id: 'vendors.create', label: 'Add a vendor', entity: 'Vendor', submitLabel: 'Save vendor',
      fields: [text('name', 'Vendor name', 160, true), text('service_category', 'Service category', 128),
        text('contact_name', 'Contact name', 160), phone, email, notes],
    },
    {
      id: 'facilities.create', label: 'Add a facility', entity: 'Facility', submitLabel: 'Save facility',
      fields: [text('name', 'Facility name', 160, true), text('facility_type', 'Facility type', 100, true),
        field('description', 'Description', false, 'textarea'), address],
    },
    {
      id: 'assets.create', label: 'Add an asset', entity: 'Asset', submitLabel: 'Save asset',
      fields: [text('name', 'Asset name', 160, true), text('inventory_code', 'Inventory code', 100),
        text('category', 'Category', 128, true), linked('facility_id', 'Facility', context.facilities, false),
        text('quantity', 'Quantity', 16, true), text('unit', 'Unit of measure', 64, true),
        choice('condition', 'Condition', ['good', 'fair', 'poor', 'needs_repair']),
        choice('status', 'Asset status', ['active', 'retired', 'disposed']),
        date('purchase_date', 'Purchase date', false), text('value', `Acquisition value (${context.settings?.currency ?? 'USD'})`, 16), notes],
      initial: { quantity: '1', unit: 'each', status: 'active' },
      validate(v) {
        if (!/^\d{1,11}(?:\.\d{1,4})?$/.test(v.quantity) || Number(v.quantity) <= 0) {
          return 'Enter a positive quantity with up to four decimal places.'
        }
        if (v.value && !/^\d{1,13}(?:\.\d{1,2})?$/.test(v.value)) return 'Check the acquisition value.'
      },
    },
  ]
  return known.filter(form => context.actions.includes(form.id))
}

// A new sign-in invalidates all loaded choices, drafts and pending responses.
export default function ParishOperator(props: Props) {
  if (!props.sessionKey || !Number.isSafeInteger(props.userId) || props.userId <= 0) return null
  return <SessionOperator key={JSON.stringify([props.userId, props.sessionKey])} {...props} />
}

function SessionOperator({ userId, onCreated, workspaceView, onAccessLost }: Props) {
  const [context, setContext] = useState<Context | null>(null)
  const lifetime = useRef<AbortController | null>(null)
  const post = useCallback(async (path: 'context' | 'plan' | 'confirm', data: object, signal: AbortSignal) => {
    if (workspaceView && path !== 'context') await checkParishView(workspaceView, signal, onAccessLost)
    const response = await fetch('/api/journey/operator/' + path, {
      method: 'POST', credentials: 'same-origin', mode: 'same-origin', cache: 'no-store', redirect: 'error', signal,
      headers: { 'Content-Type': 'application/json', 'X-OM-Operator': '1',
        ...(workspaceView ? { 'X-Journey-View': workspaceView } : {}) },
      body: JSON.stringify({ userId, ...data }),
    })
    if (signal.aborted) throw Error('Journey session ended.')
    if (response.status === 401 || response.status === 403 || response.redirected) {
      setContext(null)
      lifetime.current?.abort()
      onAccessLost?.()
      throw Error('Journey access changed.')
    }
    return response
  }, [userId, workspaceView, onAccessLost])

  const refresh = useCallback(async (signal: AbortSignal) => {
    const response = await post('context', {}, signal)
    if (!response.ok) throw Error('Journey is unavailable.')
    const value: Context = await response.json()
    if (signal.aborted) return
    const valid = value?.userId === userId && value.churchId === 46 && Array.isArray(value.actions) &&
      [value.households, value.facilities].every(options => Array.isArray(options) &&
        options.every(row => typeof row?.id === 'string' && typeof row.name === 'string'))
    if (!valid) throw Error('Invalid Journey context.')
    setContext(value)
  }, [post, userId])

  useLayoutEffect(() => {
    const current = new AbortController()
    lifetime.current = current
    void refresh(current.signal).catch(() => { if (!current.signal.aborted) {setContext(null); onAccessLost?.()} })
    return () => current.abort()
  }, [refresh, onAccessLost])

  const actions = useMemo<OperatorAction[]>(() => !context ? [] : forms(context).map(({ entity, ...form }) => ({
    ...form,
    async run(values, operationId) {
      const signal = lifetime.current?.signal
      if (!signal || signal.aborted) throw Error('Journey session ended.')
      const input = accepted(form.fields, values)
      const response = await post('confirm', { action: form.id, operationId, values: input }, signal)
      if (response.status === 409) throw Error('Check for an existing record or a conflicting save before continuing.')
      if (response.status === 400 || response.status === 422) throw Error('Check the details and try again.')
      if (!response.ok) throw Error('Save unconfirmed. Check Journey before trying again.')
      const result = await response.json()
      if (signal.aborted || typeof result?.id !== 'string' || !result.id.trim() || typeof result.replayed !== 'boolean') {
        throw Error('Could not verify this save. Check Journey before trying again.')
      }
      // A refresh failure after confirmation must not turn the save into a second write.
      void refresh(signal).catch(() => {})
      try { onCreated?.(form.id, result.id) } catch { /* Keep the confirmed receipt visible. */ }
      return { message: entity + (result.replayed ? ' was already saved.' : ' saved.') }
    },
  })), [context, onCreated, post, refresh])

  if (!actions.length) return workspaceView ? <p role="status">Loading parish access…</p> : null
  return <ProductOperator
    embedded={!!workspaceView} product="OM Journey" scope="Parish 46 · Development" churchId={46}
    contextKey={'parish-46-' + userId} actions={actions}
    plan={async (turn, signal) => {
      const response = await post('plan', { turn }, signal)
      if (response.ok) return response.json()
      if (response.status !== 503) throw Error('Journey could not prepare a reply.')
      const request = turn as { text: string; draft?: unknown }
      const normalize = (value: string) => value.trim().replace(/[.!?]$/, '').toLowerCase()
      const action = !request.draft && actions.find(item => normalize(item.label) === normalize(request.text))
      if (action) return { kind: 'draft', actionId: action.id, fields: {}, message: 'Review the details below.' }
      return { kind: 'answer', message: 'The model is unavailable. Choose an action from the menu or say its exact name.' }
    }}
  >
    {workspaceView && context && <details className="parish-start">
      <summary>Getting started with your parish</summary>
      <p>Check the parish name and fiscal year above. Choose a task below, review the draft, then save.</p>
      <ul>
        {context.actions.includes('people.createFamily') && <li>
          {context.households.length ? 'For an existing household, choose Add a person to a household. For a new one, register a new family.'
            : 'Register a new family with its first member before adding anyone else to that household.'}
        </li>}
        {context.actions.includes('vendors.create') && <li>Choose Add a vendor to record a supplier. Start with the business name.</li>}
        {context.actions.includes('facilities.create') && <li>Choose Add a facility to record a building or room and its type.</li>}
        {context.actions.includes('assets.create') && <li>Add an asset with its category, quantity and unit.
          {context.facilities.length > 0 && ' Select a facility if you know where it belongs.'}
        </li>}
      </ul>
      <p>Missing a task? Ask your parish administrator to check your assigned access.</p>
    </details>}
  </ProductOperator>
}
