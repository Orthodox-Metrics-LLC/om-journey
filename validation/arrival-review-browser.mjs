// Start a private demo instance. The computer and parish intentionally use different clocks.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-arrivals-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
let server, browser
try {
  const port = Number(process.env.CHMS_ARRIVAL_REVIEW_TEST_PORT || 5281)
  server = await createServer({ cacheDir: join(runtime,"vite"), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce', timezoneId: 'America/Los_Angeles' })
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const open = route => page.goto('http://127.0.0.1:' + port + route)
  const button = name => page.getByRole('button', { name, exact: true })
  const chooseRole = async role => {
    const ready = page.waitForResponse(res => res.url().endsWith('/api/chms/state') && res.request().headers()['x-om-demo-role'] === role)
    await page.getByLabel('ChMS role preview').selectOption(role)
    await ready
  }
  const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const desk = page.locator('.ev-desk')
  const find = page.getByLabel('Find a guest')
  const checkFamily = page.getByRole('button',{name:/^Check in 3 · Alexis/})
  const instructions = desk.locator('.ev-review-party summary')
  const names = /Alder001|p001|p121|p241|h001/
  const store = async () => JSON.parse(await readFile(process.env.OM_CHMS_STORAGE_PATH,'utf8'))
  const savedArrivals = async () => (await store()).collections.attendance.filter(row =>
    row.eventId === 'e010' && row.registrationId === 'reg0033' && row.status === 'present')
  const move = async householdId => {
    const response = await fetch('http://127.0.0.1:' + port + '/api/chms/command',{
      method:'POST',headers:{'Content-Type':'application/json','X-OM-Demo-Role':'secretary'},
      body:JSON.stringify({action:'people.savePerson',payload:{
        id:'p241',householdId,reason:'Fictional household move',
      },commandId:'move-'+householdId}),
    })
    assert.equal(response.status,200,(await response.json()).error)
  }
  await open('/events/e010/check-in')
  await find.fill('Helen Alder001')
  await checkFamily.waitFor()
  await button('Switch to dark mode').click()
  await page.setViewportSize({width:320,height:805})
  await fits()

  // The desk has an old participant list. An office user edits the member
  // after the list loads. Even if refreshing fails, never offer a blind retry.
  await move('h010')
  const before = (await store()).revision
  const noRefresh = route => route.fulfill({status:503,json:{error:'Refresh interrupted'}})
  await page.route('**/api/chms/state',noRefresh)
  const rejected = page.waitForResponse(response => response.url().endsWith('/api/chms/command') &&
    response.request().postDataJSON().action === 'events.checkIn')
  await checkFamily.click()
  assert.equal((await rejected).status(),409)
  await instructions.waitFor()
  await desk.getByText(/guest list could not be refreshed/).waitFor()
  assert.equal(await checkFamily.count(),0)
  assert.equal(await find.inputValue(),'')
  assert.doesNotMatch(await desk.textContent(),names)
  assert.equal((await store()).revision,before)
  assert.deepEqual(await savedArrivals(),[])
  await desk.getByText('6 to arrive').waitFor()
  await page.unroute('**/api/chms/state',noRefresh)
  await button('Show bookings').click()
  assert.equal(await desk.locator('.ev-guest').count(),1)
  await instructions.focus()
  await page.keyboard.press('Enter')
  await desk.getByText(/Ask the parish office/).waitFor()
  await fits()
  await button('Refresh guest list').click()
  await desk.getByText('Guest list refreshed.').waitFor()
  assert.equal(await checkFamily.count(),0)
  assert.doesNotMatch(await desk.textContent(),names)
  await find.fill('Helen Alder001')
  await desk.getByText('No matching registrations').waitFor()
  await find.fill('reg0033')
  await instructions.waitFor()
  assert.equal(await desk.locator('.ev-guest').count(),1)
  assert.equal((await store()).revision,before)

  await open('/events/e010/guests')
  await page.locator('.ev-review-party').waitFor()
  const download = page.waitForEvent('download')
  await button('Export authorized roster').click()
  const csv = await readFile(await (await download).path(),'utf8')
  assert.doesNotMatch(csv,names)
  assert.match(csv,/reg0033[^\n]+Review participants/)
  assert.ok(csv.includes('p002'))
  await fits()
  await chooseRole('parishioner')
  await open('/events/e010/check-in')
  await page.getByText(/This view is unavailable/).waitFor()
  assert.equal(await find.count(),0)
  assert.equal(await page.locator('.ev-review-party').count(),0)
  await chooseRole('secretary')
  await open('/events/e010/check-in')
  await instructions.click()
  assert.doesNotMatch(await desk.textContent(),names)
  await move('h001')
  await button('Refresh guest list').click()
  await checkFamily.waitFor()
  assert.equal(await instructions.count(),0)
  await checkFamily.click()
  await desk.getByText('3 to arrive').waitFor()
  assert.deepEqual((await savedArrivals()).map(row => row.count),[3])
  await button('Undo check-in').click()
  await desk.getByText('6 to arrive').waitFor()
  assert.deepEqual(await savedArrivals(),[])
  await page.reload()
  await checkFamily.waitFor()
  await fits()
  assert.deepEqual(errors,[])
  console.log('Arrival review passed for concurrent household edits, offline refresh, filtered guests, CSV privacy, corrected party attendance and undo.')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime, { recursive:true, force:true })
}
