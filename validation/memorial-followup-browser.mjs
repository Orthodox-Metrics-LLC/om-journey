// Run from the repository root. This server uses a fresh fictional parish.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-memorial-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
let server, browser
try {
  const port = Number(process.env.OM_MEMORIAL_TEST_PORT || 5204)
  server = await createServer({ cacheDir: join(runtime, 'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce', timezoneId: 'America/New_York' })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const open = path => page.goto('http://127.0.0.1:' + port + path)
  const button = name => page.getByRole('button', { name, exact: true })
  const chooseRole = async role => {
    const ready = page.waitForResponse(res => res.url().endsWith('/api/chms/state') && res.request().headers()['x-om-demo-role'] === role)
    await page.getByLabel('ChMS role preview').selectOption(role)
    await ready
  }
  const posted = async (action, label) => {
    const sent = page.waitForResponse(response => response.url().endsWith('/api/chms/command') && response.request().postDataJSON().action === action)
    await button(label).click()
    const response = await sent
    const data = await response.json()
    assert.equal(response.status(),200,data.error)
    return data
  }
  await open('/parish')
  await chooseRole('parishioner')
  await open('/my-parish/requests/service')
  await page.getByLabel(/^Request type/).selectOption('memorial')
  await page.getByLabel(/^Preferred date/).fill('2026-11-22')
  await page.getByLabel(/^Names to remember/).fill('Irene')
  await button('Review request').click()
  const request = (await posted('orthodox.submitRequest','Submit parish request')).result.record
  await chooseRole('secretary')
  await open('/orthodox/' + request.id)
  await page.getByLabel('Processing decision').selectOption('request_information')
  const question = 'Is the spelling Irene correct?'
  await page.getByLabel(/^Question for the family/).fill(question)
  await page.getByLabel(/^Administrative triage notes/).fill('Internal schedule check')
  await posted('orthodox.reviewRequest','Save administrative triage')
  await chooseRole('parishioner')
  await page.setViewportSize({width:360,height:780})
  await page.getByRole('link',{name:/The parish has a question/}).click()
  const details = page.locator('details').filter({hasText:question})
  await details.locator('summary').click()
  assert.doesNotMatch(await page.locator('body').innerText(),/Internal schedule check|St. George|Row 5|Plot 9/)
  await page.getByLabel(/^Your reply/).fill('Yes, please use Irene.')
  const result = await posted('orthodox.replyRequest','Submit reply')
  await page.getByText('Reply saved with your request for parish review.').waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.equal(result.result.record.id,request.id)
  assert.doesNotMatch(JSON.stringify(result.state.collections.worshipRequests),/Internal schedule check/)
  await chooseRole('secretary')
  await page.setViewportSize({width:1366,height:960})
  await page.getByRole('link',{name:/Review reply/}).click()
  await page.getByText('Yes, please use Irene.',{exact:true}).waitFor()
  const profile = page.getByLabel('Departed member of this household')
  assert.equal(await profile.inputValue(),'')
  await profile.selectOption('p129')
  await page.getByText(/Section St. George.*Row 5.*Plot 9/).waitFor()
  assert.ok(await button('Connect memorial').isDisabled())
  await page.getByRole('checkbox',{name:/I verified the family/}).check()
  const linked = await posted('orthodox.connectMemorial','Connect memorial')
  assert.equal(linked.result.record.id,request.id)
  assert.equal(linked.result.record.departedPersonId,'p129')
  assert.deepEqual(linked.result.record.names,['Irene'])
  await chooseRole('priest')
  await open('/orthodox/' + request.id)
  await page.getByLabel('Processing decision').selectOption('approve')
  await page.getByLabel(/^Review reason/).fill('Private clergy review')
  await page.getByLabel(/^Confirmed date — optional/).fill('2026-11-22')
  await posted('orthodox.reviewRequest','Save priest decision')
  await page.getByRole('link',{name:/Remembrance for Irene/}).click()
  await page.getByText(/Confirmed · November 22/).waitFor()
  await button('Review register link').click()
  await page.getByRole('checkbox',{name:/I verified/}).check()
  await posted('orthodox.linkReference','Link for clergy')
  await button('Preview visit sheet').click()
  await button('Print visit sheet').waitFor()
  await page.emulateMedia({media:'print'})
  const sheet = await page.locator('body').innerText()
  assert.equal((sheet.match(/Confirmed memorial · November 22/g) ?? []).length,1)
  assert.match(sheet,/St. George/)
  assert.match(sheet,/OM Records · Reposed August 12/)
  assert.doesNotMatch(sheet,/Private clergy review|Internal schedule check|spelling|please use|FICTIONAL-OMR/)
  await page.emulateMedia({media:'screen'})
  await button('Close').click()
  await chooseRole('parishioner')
  await open('/my-parish/requests')
  await details.locator('summary').click()
  assert.match(await details.innerText(),/Scheduled for Nov 22/)
  assert.doesNotMatch(await details.innerText(),/Private clergy review|Internal schedule check|Open this request to reply|St. George|Row 5|Plot 9/)
  assert.deepEqual(errors,[])
  console.log('PASS Family submission, staff question, household reply, existing-request link, priest scheduling, register review and one private grave visit')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
