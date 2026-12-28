// Exercise the shared shell in a disposable parish with no existing browser session.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-focus-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.OM_FOCUS_PORT || 5271)
const base = 'http://127.0.0.1:' + port
let server, browser, release
try {
  server = await createServer({ cacheDir: join(runtime, 'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 }, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const button = name => page.getByRole('button', { name, exact: true })
  const sidebar = path => page.locator('#primary-sidebar a[href="' + path + '"]')
  const heading = name => page.locator('main h1:focus').filter({ hasText: name }).waitFor()
  const focused = async control => assert.ok(await control.evaluate(node => document.activeElement === node))
  const press = key => page.keyboard.press(key)
  const search = page.getByLabel('Search workspaces', { exact: true })
  await page.goto(base + '/parish')
  await page.getByRole('heading', { name: /Good morning/ }).waitFor()
  await press('Tab')
  await press('Enter')
  await focused(page.locator('main'))
  await button('Prepare for Sunday').press('Enter')
  await heading('Prepare for Sunday')
  await sidebar('/people').press('Enter')
  await heading('People & Households')
  assert.equal(await page.title(), 'People & Households · OM Journey')
  await press('Tab')
  await focused(button('Register a family'))
  await press('Enter')
  await heading('Welcome a family')

  const firstName = page.getByLabel(/^First name/)
  await firstName.fill('Alex')
  await press('ArrowLeft')
  await press('Control+k')
  await search.fill('Choir')
  await press('Escape')
  await search.waitFor({ state: 'hidden' })
  await focused(firstName)
  assert.equal(await firstName.evaluate(field => field.selectionStart), 3)
  await press('Control+k')
  await search.fill('Facilities')
  page.once('dialog', dialog => dialog.dismiss())
  await press('Enter')
  await focused(search)
  assert.equal(new URL(page.url()).pathname, '/people/welcome')
  await press('Control+k')
  await search.waitFor({ state: 'hidden' })
  await focused(firstName)
  assert.equal(await firstName.inputValue(), 'Alex')
  page.once('dialog', dialog => dialog.accept())
  await sidebar('/orthodox').press('Enter')
  await heading('Orthodox Faith & Worship')

  // The page already has a more specific destination and restores the original row.
  const request = page.locator('button[data-request="wr-demo-001"]')
  await request.press('Enter')
  await page.locator('.worship-detail:focus').waitFor()
  await button('Close request detail').press('Enter')
  await page.locator('button[data-request="wr-demo-001"]:focus').waitFor()
  await press('Tab')
  assert.ok(await page.locator('.worship-item:focus').count())

  // Moving elsewhere while the next page loads must cancel the heading handoff.
  const pause = new Promise(resolve => { release = resolve })
  await page.route('**/src/chms/modules/MinistriesPage.tsx*', async route => {
    await pause
    await route.continue()
  })
  await sidebar('/ministries').press('Enter')
  await page.locator('main:focus .chms-route-loading').waitFor()
  await sidebar('/people').focus()
  release()
  await page.getByRole('heading', { name: /Ministries & volunteers/i }).waitFor()
  await focused(sidebar('/people'))

  // Section tabs update the address but arrow keys must still reach adjacent tabs.
  await sidebar('/stewardship').press('Enter')
  await heading('Stewardship')
  const finance = page.getByRole('tab', { name: 'Finance', exact: true })
  await finance.press('Enter')
  await page.getByRole('tab', { name: 'Finance', selected: true }).waitFor()
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  await focused(finance)
  await press('Home')
  await focused(page.getByRole('tab', { name: 'Giving', exact: true }))

  await page.setViewportSize({ width: 360, height: 740 })
  await button('Open navigation').press('Enter')
  await sidebar('/communications').press('Enter')
  await heading('Communications')
  assert.equal(await button('Open navigation').getAttribute('aria-expanded'), 'false')
  await page.getByLabel('ChMS role preview').selectOption('parishioner')
  await page.getByRole('heading', { name: /Welcome, Peter/ }).waitFor()
  await page.getByRole('navigation', { name: 'My parish', exact: true }).getByRole('link', { name: 'Events' }).press('Enter')
  await heading('Calendar & events')
  assert.doesNotMatch(await page.title(), /Peter|Iris009/)
  assert.deepEqual(errors, [])
  console.log('PASS keyboard navigation, search return and caret, unsaved work, request focus, lazy pages, mobile and member routes')
} finally {
  release?.()
  await browser?.close()
  await server?.close()
  await rm(runtime, { recursive: true, force: true })
}
