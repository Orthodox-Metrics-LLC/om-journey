// A disposable local parish only. Opening titles, reviewing availability and
// retracing these trips must never submit a registration or download a date.
import assert from 'node:assert/strict'
import { mkdtemp,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-event-path-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'state.json')
const port = Number(process.env.CHMS_MEMBER_EVENT_PATH_TEST_PORT || 5372)
const base = 'http://127.0.0.1:' + port
let server,browser
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const phone = {width:320,height:690}
  const desktop = {width:1260,height:800}
  const page = await browser.newPage({viewport:phone,timezoneId:'Asia/Tokyo',reducedMotion:'reduce',serviceWorkers:'block'})
  page.setDefaultTimeout(18000)
  await page.route('**/*',route => route.request().url().startsWith(base+'/') ? route.continue() : route.abort())
  await page.addInitScript(() => sessionStorage.setItem('omj-chms-demo-role','parishioner'))
  const errors = []
  page.on('pageerror',e => errors.push(e.message))
  page.on('request',req => { if (req.url().endsWith('/api/chms/command')) errors.push('Unexpected form submission') })
  page.on('download',() => errors.push('Unexpected calendar file'))
  let sequence = 0
  async function seed(role,action,payload) {
    const response = await page.request.post(base+'/api/chms/command',{
      headers:{'X-OM-Demo-Role':role},data:{commandId:'event-path-'+ ++sequence,action,payload},
    })
    assert.equal(response.status(),200,await response.text())
  }
  const invite = allowedRoles => seed('priest','events.setScope',{eventId:'e020',allowedRoles,ministryIds:[]})
  await invite(['parishioner'])
  await seed('parishioner','events.register',{eventId:'e014',personId:'p009',count:1})
  const button = name => page.getByRole('button',{name,exact:true})
  const link = name => page.getByRole('link',{name,exact:true})
  const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const fits = async () => {
    await page.evaluate(() => document.fonts.ready)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1),page.url())
  }
  async function enter(control) {
    await control.evaluate(node => { node.scrollIntoView({block:'center'}); node.focus({preventScroll:true}) })
    await settle()
    const y = await page.evaluate(() => scrollY)
    await page.keyboard.press('Enter')
    return y
  }
  async function returned(control,expectedScroll) {
    await control.waitFor()
    await page.waitForFunction(node => document.activeElement === node,await control.elementHandle())
    await settle()
    assert.ok(await control.evaluate(node => document.activeElement === node &&
      node.getBoundingClientRect().top >= 0 && node.getBoundingClientRect().bottom <= innerHeight))
    if (expectedScroll !== undefined) assert.ok(Math.abs(await page.evaluate(() => scrollY)-expectedScroll) < 3)
  }
  const overview = page.getByRole('region',{name:'Event details'})
  const sunday = page.locator('.member-plan-sunday')
  const plan = page.locator('.sunday-schedule')
  const weekend = page.locator('.member-weekend')
  const search = page.getByLabel('Search parish events')
  const row = (id,control='title') => page.locator('.ev-'+control+'[href="/events/'+id+'"]')
  async function familyOverview() {
    await overview.waitFor()
    assert.equal(await link('Overview').getAttribute('aria-current'),'page')
    assert.equal(await page.locator('.ev-registration-form').count(),0)
    const text = await overview.innerText()
    assert.doesNotMatch(text,/Equipment|p009|h009|@/)
    await fits()
    return text
  }
  async function plansReturned() {
    await returned(sunday)
    assert.equal(await search.inputValue(),'Sunday sc')
    assert.equal(await button('All events').getAttribute('aria-pressed'),'true')
    assert.equal(await page.locator('.member-event .member-summary').count(),1)
    assert.ok(await page.evaluate(() => !JSON.stringify([history.state,localStorage,sessionStorage,location.href]).includes('Sunday sc')))
  }

  await page.goto(base+'/my-parish')
  const homeEvent = weekend.getByRole('link',{name:/Divine Liturgy/})
  await enter(homeEvent)
  const worship = await familyOverview()
  assert.match(worship,/9:00 AM.*11:00 AM.*EST/)
  assert.match(worship,/Church[\s\S]+Free[\s\S]+Choir · Reply needed/)
  await link('← My parish').click()
  await returned(homeEvent)
  await enter(sunday)
  await plan.waitFor()
  await page.locator('.member-heading a').click()
  await returned(sunday)
  await enter(sunday)
  await plan.waitFor()
  await page.goBack()
  await returned(sunday)

  await weekend.getByRole('link',{name:'All events'}).click()
  await button('All dates').click()
  const start = await enter(row('e001'))
  assert.equal(await familyOverview(),worship)
  await link('← Parish calendar').click()
  await returned(row('e001'),start)
  await button('Filters').click()
  await page.getByLabel('Event type').selectOption('community')
  const filtered = await enter(row('e002'))
  assert.match(await familyOverview(),/Parish Hall[\s\S]+\$15\.00 per person · simulated/)
  await button('Register your family').click()
  await page.locator('.ev-registration-form').waitFor()
  await link('← Parish calendar').click()
  await returned(row('e002'),filtered)
  assert.equal(await page.getByLabel('Event type').inputValue(),'community')
  assert.equal(await page.locator('.ev-advanced-toggle').getAttribute('aria-expanded'),'true')
  assert.equal(await button('All dates').getAttribute('aria-pressed'),'true')
  await page.setViewportSize(desktop)
  const wide = await enter(row('e012','open'))
  assert.match(await familyOverview(),/Private/)
  await page.goBack()
  await returned(row('e012','open'),wide)
  await enter(row('e012','open'))
  await overview.waitFor()
  await page.setViewportSize(phone)
  await link('← Parish calendar').click()
  await returned(row('e012'))

  // The original invitation disappears before a fresh calendar download.
  // The former event must not be reconstructed from any saved return state.
  await enter(row('e020'))
  await overview.waitFor()
  await invite([])
  await button('Add to calendar').click()
  await page.getByText(/That event is unavailable/).waitFor()
  await page.goBack()
  await returned(page.getByLabel('Search events'))
  assert.equal(await row('e020').count(),0)
  assert.doesNotMatch(await page.locator('body').innerText(),/Parish council meeting/)
  await fits()

  await page.setViewportSize({width:390,height:844})
  await page.goto(base+'/my-parish/events')
  await button('Switch to dark mode').click()
  await button('Find events').click()
  await search.fill('Sunday sc')
  await button('Family bookings').click()
  const service = page.locator('.mr-services').getByRole('link',{name:/House blessing/})
  for (const exit of ['link','browser','navigation']) {
    const scroll = await enter(service)
    const plans = page.getByRole('link',{name:/View my plans/})
    await plans.waitFor()
    assert.ok(await page.evaluate(() => !JSON.stringify([history.state,localStorage,sessionStorage,location.href]).includes('Sunday sc')))
    if (exit === 'browser') await page.goBack()
    else if (exit === 'navigation') await page.locator('.member-links').getByRole('link',{name:'Events'}).click()
    else await plans.click()
    await returned(service,scroll)
    assert.equal(await search.inputValue(),'Sunday sc')
    assert.equal(await button('All events').getAttribute('aria-pressed'),'true')
    await fits()
  }
  await enter(sunday)
  await plan.waitFor()
  await page.goBack()
  await plansReturned()

  // A nested trip through a second detail tab must not replace the outer
  // Sunday-plan return point. The inline booking and the event stay distinct.
  await enter(sunday)
  const school = plan.getByRole('link',{name:/Sunday school/})
  await enter(school)
  assert.match(await familyOverview(),/Family bookings[\s\S]+Confirmed · 1 person/)
  await overview.getByRole('link',{name:/Family bookings/}).click()
  await page.waitForURL(base+'/events/e014/guests')
  await link('← Sunday plan').click()
  await returned(school)
  await link('Bookings & calendar').click()
  await plansReturned()
  await enter(sunday)
  await plan.waitFor()
  await page.locator('.member-links').getByRole('link',{name:'Events'}).click()
  await plansReturned()
  await fits()
  await enter(sunday)
  await plan.waitFor()
  await page.reload()
  await plan.waitFor()
  await link('Bookings & calendar').click()
  assert.equal(await search.inputValue(),'')
  assert.equal(await button('Family bookings').getAttribute('aria-pressed'),'false')
  // Switching views should not substitute a personal search for a parish
  // calendar filter, nor persist either beyond the active session.
  await page.setViewportSize(phone)
  const views = page.getByRole('navigation',{name:'Event calendars'})
  const browse = views.getByRole('link',{name:'Parish calendar',exact:true})
  const schedule = views.getByRole('link',{name:'My plans',exact:true})
  await search.fill('Sunday sc')
  await button('Family bookings').click()
  await browse.click()
  const parishSearch = page.getByLabel('Search events',{exact:true})
  assert.equal(await parishSearch.inputValue(),'')
  await page.getByRole('navigation',{name:'My parish',exact:true}).waitFor()
  await button('All dates').click()
  await parishSearch.fill('festival')
  await fits()
  await schedule.click()
  assert.equal(await search.inputValue(),'Sunday sc')
  assert.equal(await button('All events').getAttribute('aria-pressed'),'true')
  await browse.click()
  assert.equal(await parishSearch.inputValue(),'festival')
  assert.equal(await button('All dates').getAttribute('aria-pressed'),'true')
  await page.goBack()
  assert.equal(await search.inputValue(),'Sunday sc')
  const marked = await page.evaluate(() => JSON.stringify([location.href,history.state,sessionStorage,localStorage]))
  assert.doesNotMatch(marked,/Sunday sc|festival/)
  await page.reload()
  assert.equal(await search.inputValue(),'')
  await browse.click()
  assert.equal(await parishSearch.inputValue(),'')
  await fits()
  assert.deepEqual(errors,[])
  console.log('PASS Family overview, nested Sunday and event returns, keyboard focus, changed access, phone rotation and ephemeral filters')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
