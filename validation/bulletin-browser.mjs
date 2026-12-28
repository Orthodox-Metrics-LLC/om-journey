// Fresh fictional parish only. Browser checks do not reach any delivery provider.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-bulletin-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.CHMS_BULLETIN_TEST_PORT || 5290)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({ cacheDir: join(runtime, 'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  // The browser clock is intentionally different from the parish timezone.
  const page = await browser.newPage({ viewport: { width: 1360, height: 960 }, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce' })
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const desk = page.locator('.communications-desk')
  const button = (name, area = desk) => area.getByRole('button', { name, exact: true })
  const field = label => desk.getByLabel(new RegExp('^' + label.replaceAll('(', '\\(').replaceAll(')', '\\)') + '(?: \\*)?$'))
  const role = page.getByLabel('ChMS role preview')
  const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const sheet = page.locator('.week-paper')
  const route = '/communications/bulletin/2026-11-08'
  const commands = []
  page.on('request', req => { if (req.url().endsWith('/api/chms/command')) commands.push(req.postDataJSON().action) })
  await page.goto(base + '/parish/sunday')
  await button('Prepare bulletin', page).click()
  await sheet.waitFor()
  assert.equal(new URL(page.url()).pathname, route)
  assert.match(await sheet.innerText(), /9:00 AM\s+Divine Liturgy/)
  assert.doesNotMatch(await sheet.innerText(), /Catechumen class|Alder001|p001|Fictional parish event/)
  await button('Next Sunday').click()
  await desk.getByText('November 15, 2026', {exact:true}).waitFor()
  await button('Previous Sunday').click()
  await desk.getByRole('checkbox', {name:/Sunday school/}).uncheck()
  await field('Welcome').fill('Welcome to our parish!')
  await field('Parish news').fill('Join us for coffee in the hall.')
  assert.doesNotMatch(await sheet.innerText(), /Sunday school/)
  await fits()
  page.once('dialog', dialog => dialog.dismiss())
  await button('Next Sunday').click()
  assert.equal(new URL(page.url()).pathname, route)
  await button('Switch to dark mode', page).click()
  await page.setViewportSize({width:320, height:760})
  await fits()
  await button('Preview handout').click()
  await sheet.waitFor()
  await fits()

  await page.evaluate(() => {
    window.printCount = 0
    window.print = () => { window.printCount++ }
  })
  // Simulate a concurrent visibility change on the next authorized refresh.
  let mode = 'offline'
  await page.route('**/api/chms/state', async handler => {
    if (mode === 'offline') return handler.abort('failed')
    const response = await handler.fetch()
    const data = await response.json()
    data.state.collections.events.find(row => row.id === 'e001').visibility = 'private'
    await handler.fulfill({ response, json:data })
  })
  await button('Print handout').click()
  await desk.getByText(/Could not check the calendar/).waitFor()
  assert.equal(await page.evaluate(() => window.printCount), 0)
  mode = 'changed'
  await button('Print handout').click()
  await desk.getByText(/The public calendar changed/).waitFor()
  assert.equal(await page.evaluate(() => window.printCount), 0)
  assert.doesNotMatch(await sheet.innerText(), /Divine Liturgy|Sunday school/)
  assert.match(await sheet.innerText(), /Welcome to our parish!/)
  await button('Print handout').click()
  await page.waitForFunction(() => window.printCount === 1)
  await page.emulateMedia({media:'print'})
  const paper = await page.locator('body').innerText()
  assert.match(await sheet.evaluate(node => getComputedStyle(node).fontFamily), /Georgia/)
  assert.match(paper, /Join us for coffee in the hall\./)
  assert.match(paper, /Outreach packing day/)
  assert.doesNotMatch(paper, /Divine Liturgy|Sunday school|Catechumen class|Alder001|Parish home|Public calendar|Edit bulletin|Review as message/)
  await page.emulateMedia({media:'screen'})
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  await button('Review as message').click()
  await field('Title').waitFor()
  assert.equal(await field('Channel').inputValue(), 'bulletin')
  assert.equal(await field('Audience').inputValue(), 'all')
  const body = await field('Message body').inputValue()
  assert.match(body, /Choir team practice/)
  assert.match(body, /Welcome to our parish!/)
  assert.doesNotMatch(body, /Divine Liturgy|Sunday school|Catechumen class|Alder001/)
  assert.deepEqual(commands.filter(c => c.startsWith('communications.')), [])
  await button('Save draft (no send)').click()
  await desk.getByRole('heading', {name:'Draft saved',exact:true}).waitFor()
  const saved = JSON.parse(await readFile(process.env.OM_CHMS_STORAGE_PATH,'utf8')).collections.messages
  assert.equal(saved.filter(item => item.body === body && item.status === 'draft').length, 1)
  assert.ok(!commands.some(c => c.includes('deliver')))
  await page.unroute('**/api/chms/state')
  await page.setViewportSize({width:1280, height:900})
  for (const who of ['ministry_leader','parishioner']) {
    const ready = page.waitForResponse(res => res.url().endsWith('/api/chms/state') && res.request().headers()['x-om-demo-role'] === who)
    await role.selectOption(who)
    await ready
    await page.goto(base + route)
    await role.waitFor()
    await page.locator('main h1, main .omj-notice').first().waitFor()
    assert.equal(await sheet.count(), 0)
    assert.equal(await button('Review as message').count(), 0)
  }
  assert.deepEqual(errors,[])
  console.log('PASS Weekly parish bulletin, published events, phone preview, stale and offline checks, print visibility and unsent draft')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{ recursive:true, force:true })
}
