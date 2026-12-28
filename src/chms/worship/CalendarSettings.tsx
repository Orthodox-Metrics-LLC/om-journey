import { useState } from 'react'
import { useChms } from '../api'
import { Button, Field, Notice } from '../ui'
import { useProtectDraft } from '../useProtectDraft'
import type { Convention } from './church-dates'

type Choices = { calendar:Convention; jurisdiction:string }

export function CalendarSettings({onSave}:{onSave:()=>void}) {
  const {state, busy, command, refresh} = useChms()
  const current:Choices = {calendar:state.settings.calendar, jurisdiction:state.settings.jurisdiction}
  const [draft, setDraft] = useState<{expected:Choices; fields:Choices}>()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const {expected, fields} = draft ?? {expected:current, fields:current}
  const changed = expected.calendar !== current.calendar || expected.jurisdiction !== current.jurisdiction
  const dirty = expected.calendar !== fields.calendar || expected.jurisdiction !== fields.jurisdiction.trim()
  useProtectDraft(dirty, saving, 'Discard your unsaved parish calendar settings?')
  const edit = (change:Partial<Choices>) => {
    setError('')
    setDraft({expected, fields:{...fields,...change}})
  }
  const discard = () => { setDraft(undefined); setError('') }
  const save = async () => {
    if (!draft || busy || saving || changed || !dirty) return
    setError('')
    setSaving(true)
    try {
      await command('orthodox.saveSettings', {...fields, expected})
      discard()
      onSave()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to save your settings.')
      try { await refresh() } catch { /* The provider shows the connection error. */ }
    } finally { setSaving(false) }
  }
  return <details className="season-settings" open={location.pathname === '/orthodox/settings' || undefined}>
    <summary>Calendar settings</summary>
    <form onSubmit={event => {event.preventDefault();void save()}}>
      <p>Choose which sample dates everyone sees first. Existing events will keep their dates and times.</p>
      <Field label="Calendar convention" kind="select" value={fields.calendar} disabled={busy || saving}
        options={[{value:'new', label:'New calendar'}, {value:'old', label:'Old calendar'}]}
        onChange={event => edit({calendar:event.target.value as Convention})}/>
      <Field label="Administrative jurisdiction label" value={fields.jurisdiction} required maxLength={200}
        help="For display only. This label cannot change a parish’s affiliation."
        onChange={event => edit({jurisdiction:event.target.value})} disabled={busy || saving}/>
      {changed ? <Notice tone="warning">The parish changed its settings. Current choice is the {current.calendar} calendar, {current.jurisdiction}. Reset the form before editing again.</Notice> :
        error && <Notice tone="danger">{error}</Notice>}
      <div>
        <Button type="submit" disabled={!dirty || changed || busy || !fields.jurisdiction.trim()} busy={saving}>Save parish settings</Button>
        {draft && <Button tone="quiet" disabled={busy || saving} onClick={discard}>Reset form</Button>}
      </div>
    </form>
  </details>
}
