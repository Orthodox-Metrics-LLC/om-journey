// Exercise only an isolated fictional parish and temporary browser profile.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-parish-day-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.OM_PARISH_TEST_PORT || 5196)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({ server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce', timezoneId: 'America/Los_Angeles' })
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const button = name => page.getByRole('button', { name, exact: true })
  const link = name => page.getByRole('link', { name })
  // Exercise a spanning event and a private Sunday appointment without changing shared seeds.
  // Catalog sync can return a fresh projection after the initial state loads.
  const initialProjection = '**/api/chms/{state,command}'
  await page.route(initialProjection, async route => {
    const response = await route.fetch()
    if (response.status() === 304) return route.fulfill({ response })
    const json = await response.json()
    const { events, worshipRequests } = json.state.collections
    const template = events.find(row => row.id === 'e001')
    events.push({ ...template, id: 'night', title: 'Weekend retreat', start: '2026-11-08T02:00:00Z', end: '2026-11-08T11:00:00Z' })
    events.push({ ...template, id: 'private', title: 'Private meeting', visibility: 'private',
      start: '2026-11-08T20:00:00Z', end: '2026-11-08T21:00:00Z' })
    worshipRequests.push({ ...worshipRequests.find(row => row.type === 'clergy_appointment'),
      id: 'meeting', status: 'scheduled', scheduleDate: '2026-11-08' })
    await route.fulfill({ response, json })
  })
  await page.goto(base + '/')
  await page.waitForURL(base + '/parish')
  await page.getByRole('heading', { name: 'Good morning, Mira' }).waitFor()
  await link(/Check in · Wednesday/).waitFor()
  await link('6 replies pending').waitFor()
  assert.equal(await link('1 service to review').getAttribute('href'),'/orthodox/wr-demo-001')
  await page.getByRole('button', { name: /Sun 8 November 2026/ }).click()
  assert.ok(!(await link(/Check in · Wednesday/).isVisible()))
  await page.getByText('Sunday · 9:00 AM – 11:00 AM').waitFor()
  await page.getByText(/Sat, Nov 7 · 9:00 PM – Sun, Nov 8 · 6:00 AM/).waitFor()
  await button('Show upcoming').click()
  await button('Prepare for Sunday').click()
  await page.getByText('0 of 6 confirmed').waitFor()
  await page.getByText('Memorial', {exact: true}).waitFor()
  await page.evaluate(() => {
    window.serviceCopies = []
    // A webview may return without ever firing afterprint.
    window.print = () => window.serviceCopies.push(document.body.innerText)
  })
  const printCopy = async () => {
    const before = await page.evaluate(() => window.serviceCopies.length)
    await page.emulateMedia({ media: 'print' })
    const native = await page.locator('body').innerText()
    assert.match(native, /choose Print service plan/)
    assert.doesNotMatch(native, /Divine Liturgy|Private meeting|Iris009|Clergy appointment|Service team/)
    // Capture the actual print stylesheet at the instant window.print runs.
    await page.locator('.sunday-print-options button').filter({hasText:'Print service plan'}).evaluate(node => node.click())
    await page.waitForFunction(n => window.serviceCopies.length === n + 1, before)
    const printed = await page.evaluate(() => window.serviceCopies.at(-1))
    assert.equal(await page.locator('body').innerText(), native)
    await page.emulateMedia({ media: 'screen' })
    return printed
  }
  const printed = await printCopy()
  assert.match(printed, /Divine Liturgy/)
  assert.match(printed, /Sat, Nov 7 · 9:00 PM – Sun, Nov 8 · 6:00 AM/)
  assert.doesNotMatch(printed, /Private meeting|Clergy appointment|Iris009|Service team|Memorial|Awaiting confirmation|@|Demo role|202-555/)
  const details = page.getByLabel('Include private details')
  await details.check()
  const staff = await printCopy()
  assert.match(staff, /Private meeting/)
  assert.match(staff, /Clergy appointment/)
  assert.match(staff, /Peter Iris009/)
  assert.doesNotMatch(staff, /Memorial|Awaiting confirmation|@|202-555/)
  assert.ok(!await details.isChecked())
  await details.check()
  await button('Next Sunday').click()
  await page.unroute(initialProjection)
  await page.getByText('Sunday, November 15, 2026').waitFor()
  assert.ok(!await details.isChecked())
  await button('Previous Sunday').click()
  await link(/Choir.*Peter/).click()
  await button('Record decline').click()
  await button('Save response').click()
  await page.getByLabel('Replacement volunteer').waitFor()
  await page.goto(base + '/parish')
  await link('5 replies pending').waitFor()
  await link('1 shift needs cover').click()
  await page.waitForURL('**/ministries/m001/assignments/as001')
  await page.getByLabel('Replacement volunteer').selectOption({index: 1})
  await button('Assign replacement').click()
  await link(/Open replacement/).waitFor()
  await page.reload()
  await link(/Open replacement/).click()
  await button('Record acceptance').click()
  await button('Save response').click()
  await page.getByText('Accepted', {exact:true}).waitFor()
  await link('Sunday plan').click()
  await page.getByText('1 of 6 confirmed').waitFor()
  await page.keyboard.press('Control+k')
  const search = page.getByLabel('Search workspaces')
  await search.fill('Irene Iris009')
  await search.press('Enter')
  await page.locator('.workspace-search-results button:focus').waitFor()
  assert.ok(await search.isVisible(), 'same-name profiles must never open implicitly')
  assert.match(await page.locator('.workspace-search-results button:focus').innerText(), /Departed/)
  await page.keyboard.press('ArrowUp')
  assert.ok(await search.evaluate(node => document.activeElement === node))
  await search.fill('Iris009 Peter')
  await search.press('Enter')
  await page.waitForURL(base + '/people/p009')
  await page.keyboard.press('Control+k')
  await search.fill('OM Cemetery')
  await search.press('Enter')
  await page.waitForURL(base + '/remembrance')
  await page.locator('main h1:focus').waitFor()
  await page.goto(base + '/parish')
  await button('Switch to dark mode').click()
  for (const width of [320, 390, 768, 1024]) {
    await page.setViewportSize({width, height: 860})
    for (const route of ['/parish','/parish/sunday','/ministries/m001/assignments/as001','/remembrance','/people/welcome']) {
      await page.goto(base + route)
      await page.locator('main h1').first().waitFor()
      await page.evaluate(() => document.fonts.ready)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), route + ' overflows at ' + width)
    }
  }
  assert.deepEqual(errors, [])
  console.log('PASS parish home, scoped search, parish time, print privacy, Sunday cover through confirmation and 20 dark responsive views')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime, {recursive:true, force:true})
}
