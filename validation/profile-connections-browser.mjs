// Run from the project root. Each run gets its own local parish and browser.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-profile-connections-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
let server, browser
try {
  const port = Number(process.env.OM_PROFILE_CONNECTIONS_TEST_PORT || 5262)
  const origin = 'http://127.0.0.1:' + port
  server = await createServer({ cacheDir: join(runtime, 'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 1360, height: 940 }, reducedMotion: 'reduce' })
  const errors = [], cemetery = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', req => {
    if (req.url().endsWith('/api/chms/remembrance')) cemetery.push(req.headers()['x-om-demo-role'])
  })
  const connections = page.getByRole('region', { name: 'Connections', exact: true })
  const button = name => page.getByRole('button', { name, exact: true })
  const group = name => connections.getByRole('button', { name })
  const go = async id => {
    await page.goto(origin + '/people/' + id)
    await page.locator('.family-profile h1').waitFor()
  }
  const role = async next => {
    const ready = page.waitForResponse(res => res.url().endsWith('/api/chms/state') && res.request().headers()['x-om-demo-role'] === next)
    await page.getByLabel('ChMS role preview').selectOption(next)
    await ready
  }

  await page.goto(origin + '/people')
  const search = page.getByLabel('Search name, contact, ecclesiastical name or permitted custom field')
  await search.fill('i')
  const from = page.locator('.family-person').nth(16)
  const scroll = await from.evaluate(source => {
    source.scrollIntoView({ block: 'center' })
    source.focus()
    return scrollY
  })
  assert.ok(scroll > 0)
  await page.keyboard.press('Enter')
  await page.locator('.family-profile h1:focus').waitFor()
  await button('Close profile').click()
  await page.locator('.family-person:focus').waitFor()
  assert.ok(await from.evaluate((source, y) => document.activeElement === source && Math.abs(y - scrollY) < 2, scroll))
  assert.equal(await search.inputValue(), 'i')
  await search.fill('Peter Iris009')
  await button('Peter Iris009').click()
  await page.waitForURL(origin + '/people/p009')
  await connections.waitFor()
  assert.equal(await connections.count(), 1)
  assert.doesNotMatch(await connections.innerText(), /FICTIONAL-|\$|OM Records/)
  await group(/Parish requests/).click()
  await connections.getByRole('link', { name: /House blessing.*Confirmed.*Scheduled/i }).waitFor()
  await connections.getByRole('link', { name: /Certificate/ }).click()
  await page.getByRole('region', { name: 'Request detail wr-demo-007' }).waitFor()
  await page.goBack()
  await connections.waitFor()
  await button('Connected').click()
  await group(/Ministries & service/).click()
  await connections.locator('a[href="/ministries/m001/assignments/as001"]').click()
  await page.getByRole('heading', { name: 'Choir', exact: true }).first().waitFor()
  await page.goBack()
  await group(/Stewardship/).click()
  await connections.getByText(/posted · Individual gifts only/).waitFor()
  await connections.locator('a[href^="/stewardship/receipts/"]').first().click()
  await page.getByRole('heading', { name: /^Contribution / }).first().waitFor()
  assert.equal(cemetery.length, 0)

  // The family registered for both events. Only the second includes this person.
  const initialProjection = '**/api/chms/{state,command}'
  await page.route(initialProjection, async route => {
    const response = await route.fetch()
    const json = await response.json()
    const c = json.state.collections
    c.registrations = c.registrations.filter(row => ['e001', 'e002'].includes(row.eventId))
    const absent = c.registrations.find(row => row.householdId === 'h001' && row.eventId === 'e001')
    absent.participantIds = absent.participantIds.filter(id => id !== 'p241')
    absent.count = absent.participantIds.length
    const current = c.registrations.find(row => row.householdId === 'h001' && row.eventId === 'e002')
    c.registrations.unshift({ ...current, id: 'former-registration', status: 'cancelled' })
    await route.fulfill({ response, json })
  })
  await go('p241')
  await group(/^Events/).click()
  assert.equal(await connections.locator('a[href="/events/e001"]').count(), 0)
  assert.equal(await connections.locator('a[href="/events/e002"]').count(), 1)
  await connections.locator('a[href="/events/e002"]').click()
  await page.waitForURL(origin + '/events/e002')
  await page.getByRole('heading', { name: 'Parish festival', exact: true }).first().waitFor()
  await page.unroute(initialProjection)

  await role('priest')
  await go('p009')
  const certificate = connections.getByRole('listitem').filter({ hasText: 'Certificate' })
  assert.equal(await group(/Show ID/).count(), 2)
  assert.doesNotMatch(await connections.textContent(), /FICTIONAL-OMR/)
  await certificate.getByRole('button', { name: 'Show ID' }).click()
  await connections.getByText('FICTIONAL-OMR-PRIVATE-009').waitFor()
  assert.doesNotMatch(await connections.innerText(), /FICTIONAL-OMR-REF-009/)
  await page.emulateMedia({ media: 'print' })
  assert.ok(!await connections.isVisible())
  await page.emulateMedia({ media: 'screen' })
  await connections.getByRole('link', { name: /Manage or revoke/ }).click()
  await page.getByRole('heading',{name:/OM Records · Peter/}).waitFor()
  await page.goBack()
  await connections.waitFor()
  assert.doesNotMatch(await connections.textContent(), /FICTIONAL-OMR/)

  await role('parishioner')
  await go('p009')
  assert.equal(await group(/Show ID/).count(), 1)
  await group(/Show ID/).click()
  await connections.getByText('FICTIONAL-OMR-REF-009').waitFor()
  assert.doesNotMatch(await connections.innerText(), /PRIVATE|Manage or revoke/)
  for (const id of ['p129', 'p249', 'p001']) {
    await go(id)
    assert.equal(await connections.count(), 0)
    assert.equal(await button('Connected').count(), 0)
  }
  assert.equal(cemetery.length, 0, 'a departed relative does not confer cemetery access')

  await role('secretary')
  await page.setViewportSize({ width: 320, height: 740 })
  await button('Switch to dark mode').click()
  await go('p043')
  await connections.getByText(/Section St. George · Row 4 · Plot 18 · Grave B/).waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  assert.doesNotMatch(await connections.innerText(), /FICTIONAL-OMR|Stewardship/)
  await connections.getByRole('link', { name: /Prepare a memorial/ }).click()
  await page.getByLabel('Name for commemoration').waitFor()
  await go('p215')
  await connections.getByText(/No confirmed grave location/).waitFor()
  await page.route('**/api/chms/remembrance', route => route.fulfill({ json: {
    revision: -1, demo: true, entries: [{ personId: 'p043', grave: { section: 'Outdated' } }],
  } }))
  await go('p043')
  await group(/Refresh records/).waitFor()
  assert.doesNotMatch(await connections.innerText(), /Outdated|St. George/)
  assert.ok(cemetery.length > 0 && cemetery.every(value => value === 'secretary'))
  assert.deepEqual(errors, [])
  console.log('PASS profile connections, directory and Back, scoped identifiers, private gifts, memorial preparation and stale source handling')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime, { recursive: true, force: true })
}
