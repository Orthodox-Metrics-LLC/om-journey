// Use a new browser profile and temporary fictional ChMS store. No Operations
// task is created, matched automatically or modified during the handoff.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-maintenance-intake-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.OM_MAINTENANCE_INTAKE_PORT || 5463)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({ cacheDir: join(runtime, 'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 1440, height: 880 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(20000)
  const errors = [], writes = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => {
    const request = route.request()
    if (new URL(request.url()).origin !== base) return route.abort()
    if (request.url() === base + '/api/chms/command') {
      const { action } = request.postDataJSON()
      if (action !== 'operations.syncCatalog') writes.push(action)
    }
    return route.continue()
  })
  let sequence = 0
  const post = async (role, action, payload) => {
    const response = await fetch(base + '/api/chms/command', { method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-OM-Demo-Role': role },
      body: JSON.stringify({ action, payload, commandId: 'local-repair-' + ++sequence }),
    })
    const body = await response.json()
    assert.equal(response.status, 200, body.error)
    return body.result.record
  }
  const sendReport = (urgency, assetId) => post('parishioner', 'workflows.submit', {
    formId: 'form-maintenance', personId: 'p009', data: {
      urgency, facilityId: '105', assetId, issue: 'Fictional private repair note ' + urgency,
    },
  })
  const command = async (action, control) => {
    const done = page.waitForResponse(res => res.url().endsWith('/api/chms/command') && res.request().postDataJSON().action === action)
    await control.click()
    const response = await done
    const data = await response.json()
    assert.equal(response.status(), 200, data.error)
    return data.state
  }
  const roleMenu = page.getByLabel('ChMS role preview')
  const home = page.locator('.parish-home')
  const desk = page.locator('.intake-desk')
  const button = name => desk.getByRole('button', { name, exact: true })
  const heading = name => desk.getByRole('heading', { name, exact: true })
  const role = async (value, request) => {
    const ready = page.waitForResponse(res => res.url().endsWith('/api/chms/state') &&
      res.request().headers()['x-om-demo-role'] === value)
    await roleMenu.selectOption(value)
    await ready
    await page.goto(base + (request ? '/forms/' + request : '/parish'))
    await (request ? desk : home).waitFor()
    assert.equal(await roleMenu.inputValue(), value)
  }
  const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const handoff = desk.getByRole('link', { name: 'Open maintenance tasks', exact: true })
  const close = button('Close parish request')
  const completion = desk.getByLabel(/^Completion notes/)
  const approved = async () => {
    await desk.getByLabel(/^Reason visible to requester/).fill('The grounds team will review the report.')
    await command('workflows.review', button('Record review decision'))
    await handoff.waitFor()
    await button('Check maintenance tasks').click()
    await desk.locator('.iq-action-column:focus').waitFor()
    await fits()
  }
  const sync = page.waitForResponse(res => res.url().endsWith('/api/chms/command') &&
    res.request().postDataJSON().action === 'operations.syncCatalog', { timeout: 45000 })
  await page.goto(base + '/parish')
  assert.equal((await sync).status(), 200)
  await role('maintenance')
  await home.getByText('No parish requests assigned').waitFor()
  assert.equal(await home.getByRole('link', { name: 'View assigned repairs' }).getAttribute('href'), '/overview')
  await role('operations')
  await home.getByText('No parish requests to review').waitFor()
  await home.getByRole('link', { name: 'Check services and room bookings' }).click()
  await page.waitForURL(base + '/events')
  await page.goBack()
  await home.waitFor()
  const routine = await sendReport('Routine', '')
  await post('operations', 'workflows.assign', { id: routine.id, assigneeRole: 'maintenance' })
  const urgent = await sendReport('Urgent', '209')
  await page.reload()
  const tasks = home.locator('.parish-task')
  await tasks.first().waitFor()
  assert.equal(await tasks.first().getAttribute('href'), '/forms/' + urgent.id)
  assert.match(await tasks.first().innerText(), /Urgent · Cemetery gate · #\d+/)
  assert.doesNotMatch(await tasks.allTextContents().then(results => results.join(' ')), /private repair note|Peter Iris009/)
  await page.setViewportSize({ width: 320, height: 720 })
  await page.getByRole('button', { name: 'Switch to dark mode' }).click()
  await fits()
  assert.ok(await tasks.first().evaluate(el => el.getBoundingClientRect().bottom <= innerHeight))
  await tasks.first().click()
  await approved()
  assert.match(await desk.locator('.iq-action-column').innerText(), /Urgent · Cemetery gate/)
  await completion.fill('Draft update for the household')
  let warning = ''
  page.once('dialog', async dialog => { warning = dialog.message(); await dialog.dismiss() })
  await handoff.click()
  assert.match(warning, /unsaved request/)
  assert.equal(await completion.inputValue(), 'Draft update for the household')
  await completion.fill('')
  await handoff.press('Enter')
  await page.waitForURL(base + '/maintenance')
  await page.locator('main a[href="/maintenance/506"]').waitFor()
  await page.goBack()
  await handoff.waitFor()
  assert.deepEqual(writes, ['workflows.review'])

  await role('parishioner', urgent.id)
  await heading('Awaiting maintenance follow-up').waitFor()
  assert.equal(await handoff.count(), 0)
  assert.equal(await close.count(), 0)
  assert.doesNotMatch(await desk.innerText(), /IndexedDB|demo profile|workflow|task number/i)
  await role('secretary', urgent.id)
  await desk.getByText(/Ask the Operations coordinator/).waitFor()
  assert.equal(await handoff.count(), 0)
  await close.waitFor()
  await role('maintenance', urgent.id)
  await heading('Request unavailable').waitFor()
  await page.goto(base + '/parish')
  await tasks.first().waitFor()
  assert.equal(await tasks.count(), 1)
  assert.equal(await tasks.first().getAttribute('href'), '/forms/' + routine.id)
  await tasks.first().click()
  await approved()
  await handoff.click()
  await page.waitForURL(base + '/maintenance')
  await page.locator('main a[href="/maintenance/506"]').waitFor()
  assert.equal(await page.locator('main a[href="/maintenance/501"]').count(), 0)

  // Complete the ChMS intake, then verify the separate repair stays open.
  await role('operations', urgent.id)
  await completion.fill('The grounds team is checking the entrance.')
  const state = await command('workflows.complete', close)
  const saved = state.collections.submissions.find(row => row.id === urgent.id)
  assert.equal(saved.status, 'completed')
  assert.equal(saved.relatedRecordId, '')
  await page.goto(base + '/maintenance/506')
  await page.locator('main .detail-status').getByText('Open', { exact: true }).waitFor()
  assert.deepEqual(writes, ['workflows.review', 'workflows.review', 'workflows.complete'])
  assert.deepEqual(errors, [])
  console.log('PASS maintenance queue, role-scoped handoff, separate repair records, draft guard and narrow layout')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime, { recursive: true, force: true })
}
