// Calendar snapshots from the isolated demo only. No calendar provider is contacted.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-member-calendar-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'state.json')
const port = Number(process.env.CHMS_MEMBER_CALENDAR_TEST_PORT || 5346)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const page = await browser.newPage({viewport:{width:320,height:840},timezoneId:'America/Los_Angeles',reducedMotion:'reduce'})
  page.setDefaultTimeout(20000)
  const errors = []
  let downloads = 0, sequence = 0
  page.on('pageerror',err => errors.push(err.message))
  page.on('download',() => downloads++)
  await page.addInitScript(() => sessionStorage.setItem('omj-chms-demo-role','parishioner'))
  const command = async (role,action,payload) => {
    const response = await page.request.post(base+'/api/chms/command',{
      headers:{'X-OM-Demo-Role':role},data:{commandId:'calendar-'+ ++sequence,action,payload},
    })
    const data = await response.json()
    assert.equal(response.status(),200,data.error)
    return data.result.record
  }
  async function read(control,filename) {
    const [result] = await Promise.all([page.waitForEvent('download'),control.click()])
    assert.equal(result.suggestedFilename(),filename)
    const contents = await readFile(await result.path(),'utf8')
    assert.doesNotMatch(contents,/ATTENDEE|ORGANIZER|DESCRIPTION|@|202-555|Iris009|p009|h009|demo-chms|wr-demo|CAL-ADDRESS/)
    return contents
  }
  const fits = async () => {
    await page.evaluate(() => document.fonts.ready)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1),page.url())
  }
  const button = name => page.getByRole('button',{name,exact:true})
  const summary = page.getByText('Download the parish calendar',{exact:true})
  const options = page.locator('.om-calendar-options')
  const extra = options.getByRole('checkbox',{name:/other private invitation/})
  const parish = button('Download all upcoming events')
  const personal = page.getByRole('button',{name:/Download my schedule/})
  const single = button('Add to calendar')
  const plans = base+'/my-parish/events'
  const state = '**/api/chms/state'
  const all = () => read(parish,'parish-calendar.ics')

  await page.goto(plans)
  await summary.click()
  assert.equal(await extra.isChecked(),false)
  await options.getByText(/Public events only/).waitFor()
  const publicDates = await all()
  assert.match(publicDates,/SUMMARY:Divine Liturgy/)
  assert.doesNotMatch(publicDates,/PRIVATE|Catechumen class|Festival committee|Parish council/)
  await fits()
  await button('Switch to dark mode').click()
  await extra.check()
  await options.getByText(/2 private dates/).waitFor()
  const invited = await all()
  assert.match(invited,/CLASS:PRIVATE\r\nSUMMARY:Catechumen class/)
  assert.match(invited,/CLASS:PRIVATE\r\nSUMMARY:Festival committee/)
  assert.doesNotMatch(invited,/Parish council/)
  assert.equal(invited.split('STATUS:TENTATIVE\r\nTRANSP:TRANSPARENT').length,3)
  await fits()
  await summary.click()
  await options.waitFor({state:'detached'})
  await summary.click()
  assert.equal(await extra.isChecked(),false)
  await extra.check()
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})))
  await page.waitForFunction(() => !document.querySelector('.om-calendar-options input')?.checked)
  await extra.check()
  await page.route(state,route => route.fulfill({status:503,json:{error:'Offline'}}),{times:1})
  await parish.click()
  await options.getByText(/couldn’t verify/).waitFor()
  assert.equal(await extra.isChecked(),false)
  assert.equal(downloads,2)

  // A booking in another session changes the default scope.
  const registration = await command('parishioner','events.register',{eventId:'e015',personId:'p009',count:1})
  await parish.click()
  await options.getByText(/calendar changed/).waitFor()
  assert.equal(downloads,2)
  assert.equal(await extra.isChecked(),false)
  const confirmed = await all()
  assert.match(confirmed,/CLASS:PRIVATE\r\nSUMMARY:Catechumen class/)
  assert.doesNotMatch(confirmed,/Festival committee|TENTATIVE|TRANSPARENT/)
  await personal.locator('..').getByText(/1 private date/).waitFor()
  const mine = await read(personal,'my-parish-schedule.ics')
  assert.match(mine,/CLASS:PRIVATE\r\nSUMMARY:Catechumen class/)
  assert.equal(mine.split('BEGIN:VEVENT').length,2)
  await fits()

  // A stale personal button cannot retain cancelled dates.
  await command('parishioner','events.cancelRegistration',{id:registration.id})
  await personal.click()
  await personal.waitFor({state:'detached'})
  await page.getByText(/Your schedule changed/).waitFor()
  assert.equal(downloads,4)
  assert.doesNotMatch(await all(),/PRIVATE|Catechumen class/)
  assert.equal(downloads,5)

  // Closing the scope stops a pending download, even before navigation.
  let release
  const blocked = new Promise(resolve => { release = resolve })
  await page.route(state,async route => {
    await blocked
    await route.continue().catch(() => {})
  },{times:1})
  const pending = page.waitForRequest(state)
  await extra.check()
  await parish.click()
  const request = await pending
  const cancelled = page.waitForEvent('requestfailed',r => r === request)
  await summary.click()
  await options.waitFor({state:'detached'})
  release()
  await cancelled
  assert.equal(downloads,5)

  const scope = allowedRoles => command('priest','events.setScope',{eventId:'e020',allowedRoles,ministryIds:[]})
  await scope(['parishioner'])
  await page.goto(base+'/events/e020/overview')
  await single.waitFor()
  await fits()
  await page.locator('.om-calendar-single').getByText(/private date/).waitFor()
  const date = await read(single,'2026-11-24-parish-event.ics')
  assert.match(date,/CLASS:PRIVATE\r\nSUMMARY:Parish council meeting/)
  await scope([])
  await single.click()
  await page.getByText(/That event is unavailable/).waitFor()
  assert.equal(downloads,6)
  assert.doesNotMatch(await page.locator('body').innerText(),/Parish council meeting/)

  // Even if the revision matches, compare the latest file classification.
  // Simulate a response with changed access in this browser only.
  await page.goto(base+'/events/e001/overview')
  await single.waitFor()
  await page.route(state,async route => {
    const response = await page.request.get(base+'/api/chms/state',{headers:{'X-OM-Demo-Role':'parishioner'}})
    const data = await response.json()
    Object.assign(data.state.collections.events.find(e => e.id === 'e001'),{visibility:'private',personallyInvited:true})
    await route.fulfill({response,json:data})
  },{times:1})
  await single.press('Enter')
  await page.locator('.om-calendar-single').getByText(/calendar changed/).waitFor()
  assert.equal(downloads,6)
  await fits()
  await page.reload()
  await single.waitFor()
  await command('priest','people.savePerson',{id:'p009',status:'inactive'})
  await single.click()
  await single.waitFor({state:'detached'})
  assert.equal(downloads,6)
  await page.goto(plans)
  await page.getByText(/couldn’t verify your household/).waitFor()
  assert.equal(await personal.count()+await parish.count(),0)
  assert.deepEqual(errors,[])
  console.log('PASS private calendar choices, confirmation, reclassification, revocation, lost access and interrupted downloads')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
