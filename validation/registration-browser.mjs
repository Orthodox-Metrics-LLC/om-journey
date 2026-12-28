// Isolated fictional parish. Drop the first successful registration response to
// exercise real retry behavior, without connecting to any outside service.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'om-registration-'))
const store = join(runtime,'parish.json')
process.env.OM_CHMS_STORAGE_PATH = store
const port = Number(process.env.CHMS_REGISTRATION_TEST_PORT || 5301)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const page = await browser.newPage({viewport:{width:320,height:640},timezoneId:'Asia/Tokyo',reducedMotion:'reduce'})
  page.setDefaultTimeout(18000)
  const errors = [], sent = [], dialogs = []
  page.on('pageerror',error => errors.push(error.message))
  let leave = false
  page.on('dialog',async dialog => {
    dialogs.push(dialog.message())
    if (leave) await dialog.accept()
    else await dialog.dismiss()
  })
  await page.route('**/*',route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort())
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('omj-chms-demo-role')) sessionStorage.setItem('omj-chms-demo-role','parishioner')
  })
  let release, posted
  const paused = new Promise(resolve => { release = resolve })
  const started = new Promise(resolve => { posted = resolve })
  await page.route('**/api/chms/command', async route => {
    const command = route.request().postDataJSON()
    if (command.action !== 'events.register') return route.continue()
    sent.push(command)
    if (sent.length === 1 || sent.length === 3) {
      const response = await route.fetch()
      assert.equal(response.status(),200)
      return route.abort('failed')
    }
    if (sent.length === 2) {
      posted()
      await paused
    }
    return route.continue()
  })
  const button = name => page.getByRole('button',{name,exact:typeof name === 'string'})
  const link = name => page.getByRole('link',{name,exact:typeof name === 'string'})
  const fit = async () => {
    await page.evaluate(() => document.fonts.ready)
    const clipping = await page.evaluate(() => [...document.querySelectorAll('.ev-registration-form *')]
      .filter(node => node.getBoundingClientRect().right > innerWidth+1 || node.getBoundingClientRect().left < -1)
      .map(node => node.className))
    assert.deepEqual(clipping,[])
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  const saved = async () => JSON.parse(await readFile(store,'utf8')).collections
  const form = page.locator('.ev-registration-form')
  const chooser = form.getByLabel(/Primary attendee/)
  const summary = form.locator('.ev-registration-summary')
  const child = form.locator('input[value="p249"]')
  const guard = () => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload',{cancelable:true})))
  const verifyNames = async () => {
    const party = await summary.innerText()
    assert.match(party,/Peter Iris009/)
    assert.match(party,/Irene Iris009/)
    assert.match(party,/2 seats/)
  }
  const verifyBooking = async (event,first,expected) => {
    await form.locator('.ev-registration-result').waitFor()
    const result = await form.locator('.ev-registration-result').innerText()
    assert.match(result,/Registration confirmed/)
    assert.match(result,/Peter Iris009/)
    assert.match(result,/Irene Iris009/)
    assert.equal(sent[first].commandId,sent[first+1].commandId)
    assert.deepEqual(sent[first].payload,sent[first+1].payload)
    assert.deepEqual(sent[first].payload.participantIds,expected)
    const data = await saved()
    const bookings = data.registrations.filter(row => row.eventId === event && row.participantIds?.includes('p249'))
    assert.equal(bookings.length,1)
    assert.equal(bookings[0].count,2)
    assert.ok(!data.attendance.some(row => row.registrationId === bookings[0].id))
    assert.equal(await guard(),false)
    await fit()
  }

  await page.goto(base+'/my-parish')
  await page.locator('.member-weekend').getByRole('link',{name:/Sunday school/}).click()
  await link('Register').click()
  await chooser.waitFor()
  const box = await chooser.boundingBox()
  assert.ok(box && box.y+box.height < 640)
  await child.check()
  assert.match(await summary.innerText(),/Sun, Nov 8 · 12:00 PM parish time/)
  await verifyNames()
  await fit()
  assert.equal(await guard(),true)
  await link('Overview').click()
  await link('Return to your group →').waitFor()
  await link('My registrations').click()
  await link('Register').click()
  assert.ok(await child.isChecked())
  await link('← My parish').click()
  assert.equal(dialogs.length,1)
  assert.ok(await child.isChecked())
  assert.equal(sent.length,0)
  await chooser.selectOption('p249')
  assert.ok(await form.locator('input[value="p009"]').isChecked())
  await verifyNames()
  await button('Confirm registration').click()
  await form.getByText(/Failed to fetch/).waitFor()
  await link('Overview').click()
  await link('Return to your group →').click()
  await verifyNames()
  assert.equal(await chooser.inputValue(),'p249')
  await button('Confirm registration').click()
  await started
  await link('Overview').click()
  assert.equal(new URL(page.url()).pathname,'/events/e014/register')
  release()
  await verifyBooking('e014',0,['p249','p009'])

  await page.goto(base+'/my-parish/events')
  await button('Switch to dark mode').click()
  await button('Find events').click()
  await page.getByLabel('Search parish events').fill('Divine Liturgy')
  await button(/^Register · Divine Liturgy/).first().click()
  await page.waitForFunction(() => document.activeElement?.matches('.ev-registration-form h2'))
  await child.check()
  await verifyNames()
  await fit()
  await button(/^Close · Divine Liturgy/).first().click()
  assert.equal(dialogs.length,2)
  assert.ok(await child.isChecked())
  await button('Confirm registration').click()
  await form.getByText(/Failed to fetch/).waitFor()
  await button('Confirm registration').click()
  await verifyBooking('e001',2,['p009','p249'])

  await page.evaluate(() => sessionStorage.setItem('omj-chms-demo-role','secretary'))
  await page.goto(base+'/events/e016/register')
  const search = form.getByLabel('Find a parishioner')
  await search.fill('Peter Iris009')
  await search.press('Enter')
  await page.waitForFunction(() => document.activeElement?.matches('.ev-registration-form select'))
  await chooser.selectOption('p009')
  await child.check()
  await verifyNames()
  await fit()
  await search.fill('Another person')
  assert.equal(dialogs.length,3)
  assert.ok(await child.isChecked())
  await link('Preparation').click()
  await page.goBack()
  await verifyNames()
  assert.equal(await search.inputValue(),'Peter Iris009')
  assert.ok(await page.evaluate(() => !JSON.stringify([history.state,localStorage,sessionStorage]).includes('Iris009')))
  await page.setViewportSize({width:1440,height:900})
  await fit()
  await link('← Parish calendar').click()
  assert.equal(dialogs.length,4)
  await verifyNames()
  leave = true
  await link('← Parish calendar').click()
  await page.waitForURL('**/events')
  await page.goBack()
  assert.equal(await chooser.inputValue(),'')
  assert.equal(await search.inputValue(),'')
  assert.equal(sent.length,4)
  assert.deepEqual(errors,[])
  console.log('PASS Named family and office registrations, changing the primary attendee, event tabs and browser Back, protected exits, safe retries, phone and desktop layouts')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
