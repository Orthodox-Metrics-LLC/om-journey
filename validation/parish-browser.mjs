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
  await page.goto(base + '/')
  await page.waitForURL(base + '/parish')
  await page.getByRole('heading', { name: 'Good morning, Mira' }).waitFor()
  await link(/Check in · Wednesday/).waitFor()
  await page.getByRole('button', { name: /Sunday, November 8/ }).click()
  assert.ok(!(await link(/Check in · Wednesday/).isVisible()))
  await page.getByText('Sunday · 9:00 AM – 11:00 AM').waitFor()
  await button('Show upcoming').click()
  await button('Prepare for Sunday').click()
  await page.getByText('0 of 6 confirmed').waitFor()
  await page.getByText('Memorial', {exact: true}).waitFor()
  await page.emulateMedia({ media: 'print' })
  const printed = await page.locator('body').innerText()
  assert.match(printed, /Divine Liturgy/)
  assert.doesNotMatch(printed, /Memorial|Awaiting confirmation|@|Demo role|202-555/)
  await page.emulateMedia({ media: 'screen' })
  await button('Next Sunday').click()
  await page.getByText('Sunday, November 15, 2026').waitFor()
  await button('Previous Sunday').click()
  await link(/Choir.*Peter/).click()
  await button('Record decline').click()
  await button('Save response').click()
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
  await search.fill('Iris009 Peter')
  await search.press('Enter')
  await page.waitForURL(base + '/people/p009')
  await page.keyboard.press('Control+k')
  await search.fill('OM Cemetery')
  await search.press('Enter')
  await page.waitForURL(base + '/remembrance')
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
