// Exercise two role projections backed by a single disposable fictional parish.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-member-scope-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.CHMS_MEMBER_SCOPE_TEST_PORT || 5323)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({ cacheDir:join(runtime,'vite'), server:{host:'127.0.0.1', port, strictPort:true, hmr:false} })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless:true, ...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'}) })
  const errors = []
  const open = async (role, route, width) => {
    const page = await browser.newPage({viewport:{width,height:840}, timezoneId:'America/Los_Angeles', reducedMotion:'reduce'})
    page.setDefaultTimeout(20000)
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(value => sessionStorage.setItem('omj-chms-demo-role', value), role)
    await page.goto(base + route)
    return page
  }
  const button = (area,name) => area.getByRole('button',{name,exact:true})
  const fits = async page => {
    await page.evaluate(() => document.fonts.ready)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), page.url())
  }
  let sequence = 0
  async function command(page, action, payload, status=200) {
    const response = await page.request.post(base + '/api/chms/command', {
      headers:{'X-OM-Demo-Role':await page.evaluate(() => sessionStorage.getItem('omj-chms-demo-role'))},
      data:{action,payload,commandId:'member-scope-' + ++sequence},
    })
    const data = await response.json()
    assert.equal(response.status(),status,data.error)
    return data
  }
  const member = await open('parishioner','/my-parish/events',320)
  const post = async (action, control, status=200) => {
    const posted = member.waitForResponse(response => response.url().endsWith('/api/chms/command') &&
      response.request().postDataJSON().action === action)
    await control.click()
    const response = await posted
    const data = await response.json()
    assert.equal(response.status(),status,data.error)
    return data
  }
  const party = member.locator('[data-plan="e002"] .member-booking')
  const schedule = member.getByRole('button',{name:/Download my schedule/})
  const attendees = /Iris009|p009|p249|h009/
  await button(member,'Switch to dark mode').click()
  await member.getByRole('button',{name:/^Register · Parish festival/}).click()
  await member.locator('.ev-options input[value="p249"]').check()
  const saved = await post('events.register',button(member,'Confirm registration'))
  const {id,participantIds,status} = saved.result.record
  assert.equal(status,'confirmed')
  assert.deepEqual(participantIds,['p009','p249'])
  await button(party,'Simulate fee payment').click()
  await button(party,'Confirm simulated payment').waitFor()
  await fits(member)

  const office = await open('secretary','/events/e002/guests',390)
  const guest = office.locator('.ev-guest').filter({hasText:id})
  const review = guest.locator('.ev-review-party')
  const change = fields => command(office,'people.savePerson',{id:'p249',...fields,reason:'Fictional participant change'})
  await guest.getByText(/Peter Iris009/).waitFor()

  // An office change occurs after payment review opened in another session.
  await change({status:'inactive'})
  const unavailable = route => route.fulfill({status:503,json:{error:'Parish refresh interrupted'}})
  await member.route('**/api/chms/state',unavailable)
  const rejected = await post('events.payRegistration',button(party,'Confirm simulated payment'),409)
  assert.match(rejected.error,/review this booking/i)
  const retry = button(member,'Refresh my plans')
  await retry.waitFor()
  assert.equal(await schedule.count(),0)
  assert.equal(await party.count(),0)
  assert.doesNotMatch(await member.locator('.member-area').innerText(),attendees)
  await member.unroute('**/api/chms/state',unavailable)
  await retry.click()
  await party.getByText('Needs review',{exact:true}).waitFor()
  assert.match(await party.innerText(),/Party of 2/)
  assert.doesNotMatch(await party.innerText(),attendees)
  assert.equal(await party.getByRole('button',{name:/payment/i}).count(),0)
  assert.equal(await schedule.count(),0)
  await fits(member)
  await office.reload()
  await review.locator('summary').click()
  assert.doesNotMatch(await guest.innerText(),attendees)
  assert.equal(await guest.getByRole('button',{name:/payment/i}).count(),0)
  await fits(member)

  // The same booking and due amount return after the office corrects the roster.
  await change({status:'active'})
  await button(review,'Refresh guest list').click()
  await guest.getByText(/Peter Iris009/).waitFor()
  assert.equal(await review.count(),0)
  await member.reload()
  await button(party,'Simulate fee payment').waitFor()
  assert.match(await party.innerText(),/\$30\.00/)
  const download = member.waitForEvent('download')
  await schedule.click()
  const file = await readFile(await (await download).path(),'utf8')
  assert.match(file,/SUMMARY:Parish festival/)
  assert.doesNotMatch(file,attendees)

  // A real household move removes access to the whole party, including by ID.
  await button(party,'Cancel booking').click()
  await change({householdId:'h010'})
  await post('events.cancelRegistration',button(party,'Yes, cancel booking'),403)
  await member.getByText(/We refreshed your plans/).waitFor()
  await member.locator('.member-event-search').waitFor()
  assert.equal(await party.count(),0)
  assert.equal(await schedule.count(),0)
  await command(member,'events.cancelRegistration',{id},403)
  await office.reload()
  await review.waitFor()
  assert.doesNotMatch(await guest.innerText(),attendees)

  // Once everyone is on the same roster again, the family may release
  // its seats even if the booking itself still needs an office review.
  await change({householdId:'h009',status:'inactive'})
  await member.reload()
  await party.getByText('Needs review',{exact:true}).waitFor()
  await button(party,'Cancel booking').click()
  await party.getByText(/whole party/).waitFor()
  await button(party,'Go back').click()
  await button(party,'Cancel booking').click()
  const released = await post('events.cancelRegistration',button(party,'Yes, cancel booking'))
  const booking = released.state.collections.registrations.find(row => row.id === id)
  assert.equal(booking?.status,'cancelled')
  assert.equal(booking?.paymentStatus,'void')
  assert.doesNotMatch(JSON.stringify(booking),attendees)
  await party.waitFor({state:'detached'})
  await member.reload()
  await member.getByText(/Past and cancelled bookings/).click()
  const history = member.locator('.member-booking').filter({hasText:'Parish festival'})
  await history.getByText('Cancelled',{exact:true}).waitFor()
  assert.match(await history.innerText(),/Party of 2/)
  assert.doesNotMatch(await history.innerText(),attendees)
  assert.doesNotMatch(await history.innerText(),/Needs review|before you attend/)
  await fits(member)
  await office.reload()
  await guest.getByText('Cancelled',{exact:true}).waitFor()
  assert.equal(await guest.getByRole('button',{name:/payment|Cancel registration/}).count(),0)
  assert.deepEqual(errors,[])
  console.log('Member scope passed for changed eligibility, payment, office correction, calendar access, household moves and cancellation.')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
