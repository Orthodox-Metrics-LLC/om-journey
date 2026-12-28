// Real provider + local service, with an in-memory screen to order overlapping
// requests independently of a particular workflow's button/disabled sequence.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const probe = `<!doctype html><html><head><title>Projection test</title></head><body><main></main>
<script type="module">
import React from 'react'
import { createRoot } from 'react-dom/client'
import { ChmsProvider, useChms } from '/src/chms/api.tsx'
import { referenceChannel } from '/src/chms/reference-channel.ts'
window.visits = []
window.signals = []
function View() {
  const api = useChms()
  const { role, context, state, busy, error, notice, refresh } = api
  const view = {
    role, identity:context.role, revision:state.revision, busy, error, notice,
    calendar:state.settings.calendar,
    linked:state.collections.sacramentalReferences.filter(row => row.status === 'linked').length
  }
  window.api = api
  window.view = view
  window.visits.push(view)
  React.useEffect(() => {
    if (role !== 'parishioner') return
    const channel = new BroadcastChannel(referenceChannel)
    channel.onmessage = event => {
      window.signals.push(event.data)
      if (event.data === 'refresh') void refresh()
    }
    return () => channel.close()
  }, [role, refresh])
  return React.createElement('output', null, JSON.stringify(view))
}
createRoot(document.querySelector('main')).render(React.createElement(ChmsProvider, null, React.createElement(View)))
</script></body></html>`

const runtime = await mkdtemp(join(tmpdir(), 'journey-projection-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'parish.json')
let server, browser
try {
  const port = Number(process.env.OM_PROJECTION_TEST_PORT || 5266)
  const origin = 'http://127.0.0.1:' + port
  server = await createServer({
    cacheDir: join(runtime, 'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false },
    plugins: [{ name: 'projection-test', transformIndexHtml: { order: 'pre', handler: () => probe } }],
  })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const browserContext = await browser.newContext()
  const errors = []
  async function open(role) {
    const page = await browserContext.newPage()
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(role => sessionStorage.setItem('omj-chms-demo-role', role), role)
    await page.goto(origin)
    await page.locator('output').waitFor()
    return page
  }
  const member = await open('parishioner')
  const staff = await open('priest')
  const view = page => page.evaluate(() => window.view)
  const command = (page, action, payload) => page.evaluate(
    async ([name, input]) => { await window.api.command(name, input) }, [action, payload])
  const refresh = () => staff.evaluate(() => window.api.refresh())
  const role = async expected => {
    await staff.evaluate(next => window.api.setRole(next), expected)
    await staff.waitForFunction(role => window.view.role === role && !!document.querySelector('output'), expected)
  }
  const hold = async path => {
    const paused = Promise.withResolvers()
    const released = Promise.withResolvers()
    await staff.route('**/api/chms/' + path, async route => {
      const response = await route.fetch()
      paused.resolve((await response.json()).state.revision)
      await released.promise
      await route.fulfill({ response })
    }, { times: 1 })
    return { revision: paused.promise, release: released.resolve }
  }

  // A GET took its snapshot before the command. Its response arrives afterward.
  assert.equal((await view(member)).linked, 1)
  const old = await hold('state')
  const slowRead = refresh()
  const original = await old.revision
  await command(staff, 'orthodox.revokeReference', { id: 'sr-demo-001', reason: 'End fictional sharing' })
  await member.waitForFunction(() => window.view.linked === 0)
  old.release()
  await slowRead
  assert.equal((await view(staff)).revision, original + 1)
  assert.equal((await view(staff)).linked, 2)

  // A newly shared household reference becomes unavailable after a move.
  const link = { personId: 'p249', recordSystem: 'OM Records', type: 'baptism', externalId: 'FICTIONAL-PROJECTION-249',
    visibleToFamily: true, authorizationReason: 'Fictional household example' }
  await command(staff, 'orthodox.linkReference', link)
  await member.waitForFunction(() => window.view.linked === 1)
  await assert.rejects(command(staff, 'orthodox.linkReference', link))
  const held = await hold('command')
  const move = command(staff, 'people.savePerson', { id: 'p249', householdId: 'h010', reason: 'Sample move' })
  const moved = await held.revision
  await command(staff, 'orthodox.saveSettings', { calendar: 'old', jurisdiction: 'Sample' })
  await staff.waitForFunction(() => window.view.calendar === 'old')
  assert.equal((await view(staff)).busy, true)
  await staff.evaluate(() => window.api.setRole('parishioner'))
  assert.equal(await staff.evaluate(() => sessionStorage.getItem('omj-chms-demo-role')), 'priest')
  held.release()
  await move
  await member.waitForFunction(() => window.view.linked === 0)
  const latest = await view(staff)
  assert.equal(latest.revision, moved + 1)
  assert.equal(latest.calendar, 'old')
  assert.equal(latest.busy, false)
  assert.deepEqual(await member.evaluate(() => window.signals), ['refresh', 'refresh', 'refresh'])

  // The converse race. A second tab commits before an earlier POST returns.
  const delayed = await hold('command')
  const write = command(staff, 'orthodox.saveSettings', { calendar: 'new', jurisdiction: 'Sample' })
  const written = await delayed.revision
  await command(member, 'people.preferences', { personId: 'p009', expectedPreferenceVersion: 0, directoryVisible: false, emailConsent: false, smsConsent: false })
  await refresh()
  await staff.waitForFunction(rev => window.view.revision === rev, written + 1)
  delayed.release()
  await write
  await staff.waitForFunction(() => !window.view.busy)
  assert.equal((await view(staff)).revision, written + 1)

  // Hold the new role's load. No child may see old state under the new role.
  const next = await hold('state')
  const change = role('parishioner')
  await next.revision
  await staff.locator('.loading-screen').waitFor()
  assert.equal(await staff.locator('output').count(), 0)
  next.release()
  await change
  assert.equal((await view(staff)).linked, 0)
  await role('priest')
  assert.ok(await staff.evaluate(() => window.visits.every(item => item.role === item.identity)))

  // A response with mismatched identity must never become visible.
  await staff.route('**/api/chms/state', async route => {
    const response = await route.fetch()
    const json = await response.json()
    json.context.role = 'administrator'
    await route.fulfill({ response, json })
  }, { times: 1 })
  await assert.rejects(refresh())
  assert.ok(await staff.evaluate(() => window.visits.every(item => item.role === item.identity)))
  assert.deepEqual(errors, [])
  console.log('PASS delayed reads and writes, overlapping commands, role isolation and cross-tab reference and roster invalidation')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime, { recursive: true, force: true })
}
