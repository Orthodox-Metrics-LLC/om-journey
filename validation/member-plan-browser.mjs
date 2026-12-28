// An isolated fictional family on a phone in a different time zone.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-member-plan-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.CHMS_MEMBER_PLAN_TEST_PORT || 5327)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({ cacheDir:join(runtime,'vite'), server:{host:'127.0.0.1', port, strictPort:true, hmr:false} })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless:true, ...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'}) })
  const errors = []
  const open = async (role, route, width) => {
    const context = await browser.newContext({viewport:{width,height:840}, timezoneId:'America/Los_Angeles', reducedMotion:'reduce'})
    const page = await context.newPage()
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
  const page = await open('parishioner','/my-parish',320)
  const plan = page.locator('.sunday-schedule')
  const link = name => page.getByRole('link',{name,exact:true})
  const btn = name => button(page,name)
  const sunday = page.getByRole('link',{name:/Sunday plan/})
  const school = plan.getByRole('link',{name:/Sunday school/})
  const duty = plan.getByRole('link',{name:/Choir/})
  const posting = async (action, control) => {
    const response = page.waitForResponse(res => res.url().endsWith('/api/chms/command') &&
      res.request().postDataJSON().action === action)
    await control.click()
    const posted = await response
    assert.equal(posted.status(),200)
    return (await posted.json()).result
  }
  const returnHere = async control => {
    await link('← Sunday plan').click()
    await plan.waitFor()
    await page.waitForFunction(() => document.activeElement?.closest('.sunday-schedule'))
    assert.ok(await control.evaluate(node => node === document.activeElement))
  }
  // Inspect the duty, location and Sunday before deciding. The invitation
  // still needs a reply, and Back should restore the original volunteer card.
  await page.goto(base + '/my-parish/serve')
  const view = page.locator('.member-duty').filter({hasText:'Choir'}).getByRole('link',{name:'View assignment'})
  await view.press('Enter')
  await page.waitForURL(base + '/ministries/m001/assignments/as001')
  await btn('Request a substitute').waitFor()
  await link('Event details').waitFor()
  assert.equal(await link('Sunday plan').getAttribute('href'),'/my-parish/events/sunday')
  await link('← My assignments').click()
  await page.waitForFunction(() => document.activeElement?.textContent === 'View assignment')
  assert.ok(await view.evaluate(node => document.activeElement === node))
  await fits(page)
  await view.click()
  await link('Sunday plan').click()
  await plan.waitFor()
  await plan.getByText('One service invitation needs your reply.').waitFor()
  await page.goto(base + '/my-parish')
  await sunday.click()
  await plan.waitFor()
  await fits(page)
  assert.equal(new URL(page.url()).pathname,'/my-parish/events/sunday')
  assert.match(await plan.innerText(),/1 hr between events/)
  assert.match(await school.innerText(),/12:00 PM/)
  assert.match(await school.innerText(),/Parish Hall/)
  assert.doesNotMatch(await plan.innerText(),/Festival committee|Iris009|p249|h009|Scheduled blessing/)
  const bell = await plan.locator('.sunday-bell').boundingBox()
  assert.ok(bell && bell.width > 100 && bell.height > 70)
  await duty.click()
  await posting('ministries.respond',btn('I can serve'))
  await returnHere(duty)
  await duty.getByText('Serving').waitFor()
  await btn('Switch to dark mode').click()
  await school.click()
  await link('Register').click()
  await page.locator('.ev-options input[value=p249]').check()
  const booking = await posting('events.register',btn('Confirm registration'))
  assert.deepEqual(booking.record.participantIds,['p009','p249'])
  await returnHere(school)
  const party = plan.locator('.sunday-party')
  await party.waitFor()
  assert.match(await party.innerText(),/Booked\s*You, .+/)
  assert.doesNotMatch(await plan.innerText(),/p249|h009|p009|@/)
  await fits(page)
  await page.emulateMedia({media:'print'})
  assert.equal(await plan.isVisible(),false)
  await page.emulateMedia({media:'screen'})
  await page.setViewportSize({width:1280,height:820})
  await fits(page)
  await page.route('**/api/chms/state',route => route.abort('failed'),{times:1})
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await btn('Try again').waitFor()
  assert.equal(await party.count(),0)
  await btn('Try again').click()
  await party.waitFor()
  await page.setViewportSize({width:390,height:820})
  await fits(page)
  await link('Bookings & calendar').click()
  await page.getByRole('heading',{name:'My plans'}).waitFor()
  await page.locator('[data-plan=e014]').waitFor()
  await page.goBack()
  await party.waitFor()
  // A second visible window can release seats without this plan ever
  // receiving a visibility change. Keep the most recent keyboard position.
  const other = await page.context().newPage()
  other.on('pageerror', error => errors.push(error.message))
  await other.addInitScript(() => sessionStorage.setItem('omj-chms-demo-role','parishioner'))
  await other.goto(base+'/my-parish/events')
  const registration = other.locator('[data-plan=e014] .member-booking')
  await button(registration,'Cancel booking').click()
  await duty.focus()
  const rechecked = page.waitForResponse(response => response.url().endsWith('/api/chms/state'))
  await button(registration,'Yes, cancel booking').click()
  await rechecked
  await party.waitFor({state:'detached'})
  await duty.getByText('Serving').waitFor()
  assert.equal(await party.count(),0)
  assert.ok(await duty.evaluate(node => document.activeElement === node))
  // A roster change also invalidates private dates. If access cannot be
  // rechecked, cover the schedule until the member returns and verifies it.
  await page.route('**/api/chms/state',route => route.abort('failed'),{times:1})
  await other.evaluate(() => {
    const channel = new BroadcastChannel('om-journey:reference-changed')
    channel.postMessage('team-refresh')
    channel.close()
  })
  await btn('Try again').waitFor()
  assert.equal(await plan.count(),0)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await plan.waitFor()
  assert.equal(await party.count(),0)
  await other.close()
  assert.deepEqual(errors,[])
  console.log('PASS Sunday rooms, duties, household registration, return focus, private reload, phone, desktop, timezone and print')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
