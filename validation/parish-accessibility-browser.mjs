// Run against fictional parish data with Chromium's forced colors and keyboard focus.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-parish-access-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.OM_PARISH_ACCESS_PORT || 5296)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({ cacheDir: join(runtime, 'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 360, height: 740 }, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const button = name => page.getByRole('button', { name, exact: true })
  const open = async path => {
    await page.goto(base + path)
    await page.locator('main h1').first().waitFor()
  }
  const usableTarget = async control => {
    await control.waitFor()
    const { width, height } = await control.boundingBox()
    assert.ok(width >= 40 && height >= 40, control + ' is ' + width + '×' + height)
  }
  const underlined = async control => {
    await control.waitFor()
    assert.match(await control.evaluate(node => getComputedStyle(node).textDecorationLine), /underline/)
  }
  const tableFocus = async path => {
    await open(path)
    if (path === '/stewardship/giving') await button('Table view').click()
    const table = page.locator('.chms-table-scroll').first()
    await table.waitFor()
    // Enter the scroll region before using Tab, as a keyboard user would.
    await table.focus()
    await page.keyboard.press('Tab')
    const sort = page.locator('.chms-sort-button:focus')
    await usableTarget(sort)
    assert.ok(await sort.evaluate(node => {
      const box = node.getBoundingClientRect()
      const header = document.querySelector('.topbar').getBoundingClientRect()
      return box.top >= header.bottom && node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
    }), path + ' hides the focused sort button underneath the top bar')
  }
  for (const width of [360, 1366]) {
    await page.setViewportSize({ width, height: 740 })
    await tableFocus('/people')
    await tableFocus('/stewardship/giving')
  }

  await page.setViewportSize({ width: 320, height: 640 })
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
  await open('/parish')
  const welcome = button('Welcome a family')
  assert.equal(await welcome.innerText(), 'Welcome a family')
  await usableTarget(page.locator('.parish-foot button').first())
  const bars = button('Open navigation').locator('span')
  assert.equal(await bars.count(), 3)
  assert.ok(await bars.evaluateAll(nodes => nodes.every(node => parseFloat(getComputedStyle(node).borderTopWidth) >= 2)))
  await button('Open navigation').press('Enter')
  await page.locator('main[inert]').waitFor()
  assert.equal(await page.locator('#primary-sidebar').evaluate(node => node.getAnimations().length), 0)
  await page.keyboard.press('Escape')
  await page.locator('main:not([inert])').waitFor()
  const days = page.locator('.parish-days')
  assert.equal(await days.locator('[aria-current="date"]').evaluate(node => getComputedStyle(node).borderTopStyle), 'dashed')
  assert.ok(await days.locator('i[data-busy="true"]').first().evaluate(node => parseFloat(getComputedStyle(node).borderTopWidth) > 0))
  await days.getByRole('button', { name: /Sun 8 November 2026/ }).press('Enter')
  await underlined(days.locator('[aria-pressed="true"]'))
  await open('/events')
  assert.equal(await page.locator('main input[type="search"]').first().evaluate(node => getComputedStyle(node).fontSize), '16px')
  await page.getByLabel('ChMS role preview').selectOption('parishioner')
  await page.getByRole('navigation', { name: 'My parish', exact: true }).waitFor()
  await underlined(page.locator('.member-links a[aria-current="page"]'))
  await usableTarget(page.getByRole('link', { name: 'All events', exact: true }))
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.deepEqual(errors, [])
  console.log('PASS parish keyboard focus, touch targets, voice label, forced colors and reduced motion')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime, { recursive: true, force: true })
}
