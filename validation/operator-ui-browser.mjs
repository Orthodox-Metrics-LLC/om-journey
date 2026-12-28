import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'

const root = process.cwd(), port = Number(process.env.OM_UI_TEST_PORT || 5193), base = `http://127.0.0.1:${port}`
await mkdir('validation/.tmp', { recursive: true })
const runtime = await mkdtemp(path.resolve('validation/.tmp/operator-controls-'))
const storage = path.join(runtime, 'state.json'), results = [], errors = []
let server, browser, page
const ready = async () => {
  // A cold development load can still be fetching Vite modules. Let the
  // app's 20s opening check finish. UI actions keep their 10s limit.
  await page.getByRole('combobox', { name: 'ChMS role preview', exact: true }).waitFor({ timeout: 25_000 })
  await page.waitForFunction(() => !document.querySelector('[aria-label="ChMS role preview"]')?.disabled)
}
async function goto(route) { await page.goto(base + route, { timeout: 30_000 }); await ready(); await page.locator('.chms-route-loading').waitFor({ state: 'detached' }); await page.getByRole('heading', { level: 1 }).first().waitFor() }
async function check(name, fn) { await fn(); results.push({ name, pass: true }); console.log('PASS', name) }
async function capture(name) { await page.evaluate(() => document.fonts.ready); await page.screenshot({ path: path.join(runtime, name + '.png') }) }
async function role(value) {
  const select = page.getByRole('combobox', { name: 'ChMS role preview', exact: true })
  if (await select.inputValue() === value) return
  const response = page.waitForResponse(response => response.url().endsWith('/api/chms/state') && response.request().headers()['x-om-demo-role'] === value)
  await select.selectOption(value); await response; await ready()
}
try {
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: root, env: { ...process.env, OM_CHMS_STORAGE_PATH: storage }, stdio: 'ignore' })
  let listening = false
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error('Isolated operator test server exited')
    try { if ((await fetch(base + '/api/chms/health')).ok) { listening = true; break } } catch {}
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.ok(listening, 'Isolated server did not become ready')
  browser = await chromium.launch({ headless: true, ...(process.env.CHMS_CHROMIUM_PATH ? { executablePath: process.env.CHMS_CHROMIUM_PATH } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', timezoneId: 'America/New_York' })
  page = await context.newPage(); page.setDefaultTimeout(10000); page.on('pageerror', error => errors.push(error.message))
  await goto('/parish')
  await check('Keyboard workspace search returns focus on Escape and focuses the destination on navigation', async () => {
    await page.keyboard.press('Control+k')
    const dialog = page.getByRole('dialog', { name: 'Find a workspace', exact: true })
    assert.ok(await dialog.isVisible())
    await page.getByLabel('Search workspaces', { exact: true }).fill('Facilities')
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Search parish')
    await page.keyboard.press('Control+k')
    await page.getByLabel('Search workspaces', { exact: true }).fill('Facilities')
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter')
    await page.waitForURL(base + '/facilities')
    assert.ok(!(await dialog.isVisible()))
    await page.locator('main h1:focus').waitFor()
    await capture('desktop-facilities')
  })
  await check('Navigation groups remember operator preferences and automatically reveal the active page', async () => {
    const group = page.locator('details.workspace-nav-group').filter({ has: page.locator('summary', { hasText: 'Guides & help' }) })
    await group.locator('summary').click(); assert.ok(await group.evaluate(node => node.open))
    await page.reload(); await ready(); assert.ok(await group.evaluate(node => node.open))
    const operations = page.locator('details.workspace-nav-group').filter({ has: page.locator('summary', { hasText: 'Parish operations' }) })
    assert.ok(await operations.evaluate(node => node.open))
    await group.locator('summary').click()
  })
  await check('Shared records support three-state sorting, compact density and page controls without data mutation', async () => {
    await goto('/people')
    const table = page.locator('.chms-table-wrap').first()
    const header = table.getByRole('columnheader', { name: 'Person', exact: true })
    await header.getByRole('button', { name: 'Person', exact: true }).click()
    assert.equal(await header.getAttribute('aria-sort'), 'ascending')
    const names = await table.locator('tbody tr td:first-child button').evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label')))
    const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
    assert.deepEqual(names, [...names].sort(collator.compare))
    await header.getByRole('button', { name: 'Person', exact: true }).click(); assert.equal(await header.getAttribute('aria-sort'), 'descending')
    await header.getByRole('button', { name: 'Person', exact: true }).click(); assert.equal(await header.getAttribute('aria-sort'), 'none')
    await table.getByRole('button', { name: 'Compact rows', exact: true }).click(); assert.equal(await table.getAttribute('data-density'), 'compact')
    await table.getByRole('combobox', { name: 'Rows per page', exact: true }).selectOption('25')
    assert.equal(await table.locator('tbody tr').count(), 25)
    const first = await table.locator('tbody tr').first().innerText()
    await table.getByRole('button', { name: 'Next', exact: true }).click()
    assert.notEqual(await table.locator('tbody tr').first().innerText(), first)
    await page.getByLabel('Search name, contact, ecclesiastical name or permitted custom field', { exact: true }).fill('NoSuchFictionalOperatorPerson')
    assert.equal(await table.locator('tbody tr').count(), 0)
    await page.getByRole('button', { name: 'Clear filters', exact: true }).click()
    assert.equal(await table.locator('tbody tr').count(), 25)
    const response = await fetch(base + '/api/chms/state', { headers: { 'X-OM-Demo-Role': 'administrator' } })
    const state = (await response.json()).state
    assert.equal(state.collections.people.length, 300)
    await table.scrollIntoViewIfNeeded(); await capture('desktop-directory-controls')
  })
  await check('Dashboard work links open the selected permitted worship request', async () => {
    await goto('/parish')
    const item = page.locator('.chms-dashboard-grid > .chms-panel').first().locator('a.chms-list-row').first()
    const target = await item.getAttribute('href')
    assert.match(target, /^\/orthodox\//)
    await item.click()
    assert.equal(new URL(page.url()).pathname, target)
    await page.getByRole('button', { name: 'Back to Parish home', exact: true }).click()
    await page.waitForURL(base + '/parish')
    await page.waitForFunction(href => document.activeElement?.getAttribute('href') === href, target)
  })
  await check('Search is role-scoped and does not offer operational administration to a parishioner', async () => {
    await role('parishioner'); await page.keyboard.press('Control+k')
    await page.getByLabel('Search workspaces', { exact: true }).fill('Assets')
    assert.ok(await page.getByText('No matching workspace', { exact: true }).isVisible())
    await page.keyboard.press('Escape'); await role('administrator')
  })
  await check('Mobile menu traps keyboard focus, closes with Escape and restores the trigger', async () => {
    await page.setViewportSize({ width: 390, height: 844 }); await goto('/parish')
    await page.getByRole('button', { name: 'Open navigation', exact: true }).click()
    assert.ok(await page.locator('main').evaluate(node => node.inert))
    await page.getByRole('navigation', { name: 'Main navigation', exact: true }).getByRole('link', { name: 'People & Households', exact: true }).waitFor()
    for (let index = 0; index < 35; index++) {
      await page.keyboard.press('Tab')
      assert.ok(await page.evaluate(() => !!document.activeElement?.closest('#primary-sidebar') || document.activeElement?.getAttribute('aria-label') === 'Close navigation'))
    }
    await capture('mobile-navigation')
    await page.keyboard.press('Escape'); assert.ok(!(await page.locator('main').evaluate(node => node.inert)))
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Open navigation')
  })
  const routes = ['/parish', '/people', '/stewardship', '/ministries', '/events', '/communications', '/orthodox', '/forms', '/my-parish', '/connections', '/overview', '/assets', '/facilities', '/income-expenses', '/maintenance', '/vendors', '/documents', '/reports']
  for (const width of [320, 390, 768, 1024, 1440]) await check(`All 18 workspaces fit the ${width}px viewport; wide records scroll within their tables`, async () => {
    await page.setViewportSize({ width, height: width < 640 ? 844 : 1000 })
    for (const route of routes) {
      await goto(route)
      const layout = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }))
      assert.ok(layout.scroll <= layout.width + 1, `${route} at ${width}: ${JSON.stringify(layout)}`)
      assert.ok(await page.getByRole('heading', { level: 1 }).count() > 0, route)
    }
    await goto('/parish'); await capture(`dashboard-${width}`)
  })
  await check('Light and dark themes keep primary text contrast and persisted preferences', async () => {
    await page.setViewportSize({ width: 1440, height: 1000 }); await goto('/parish')
    const luminance = value => { const rgb = value.match(/[\d.]+/g).slice(0, 3).map(Number).map(x => { x /= 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4 }); return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722 }
    for (const theme of ['light', 'dark']) {
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark mode', exact: true }).click()
      const colors = await page.getByRole('button', { name: 'Welcome a family', exact: true }).evaluate(node => { const style = getComputedStyle(node); return { text: style.color, background: style.backgroundColor } })
      const a = luminance(colors.text), b = luminance(colors.background)
      assert.ok((Math.max(a, b) + .05) / (Math.min(a, b) + .05) >= 4.5, theme + ' primary contrast')
    }
    await page.reload(); await ready(); assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark'); await capture('dashboard-dark')
  })
  assert.deepEqual(errors, [])
} catch (error) {
  results.push({ name: 'Operator UI acceptance failure', pass: false, error: error.stack })
  console.log(error.stack)
  await page?.screenshot({ path: path.join(runtime, 'failure.png') }).catch(() => {})
  process.exitCode = 1
} finally {
  await browser?.close().catch(() => {})
  if (server && server.exitCode === null) { server.kill(); await once(server, 'exit') }
  const report = { results, pageErrors: errors, passed: results.filter(result => result.pass).length, failed: results.filter(result => !result.pass).length, isolatedStorage: storage, artifacts: runtime, userDataUntouched: true }
  await writeFile(path.join(runtime, 'operator-ui-verification.json'), JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify(report, null, 2))
}
