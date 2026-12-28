// One seat remains at each public event. Two separate bookings must not
// become a blanket household confirmation. Only this fictional parish runs.
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-current-events-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'state.json')
const port = Number(process.env.CHMS_ACTIVE_EVENTS_PORT || 5478)
const base = 'http://127.0.0.1:' + port
let server,browser
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const { createState, applyCommand, demoContext } = await server.ssrLoadModule('/src/chms/core.ts')
  const { CHMS_MODULES } = await server.ssrLoadModule('/src/chms/registry.ts')
  let state = createState(CHMS_MODULES)
  const event = id => state.collections.events.find(row => row.id === id)
  for (const id of ['e014','e010']) event(id).capacity = 7
  for (const id of ['e015','e020']) {
    event(id).start = event('e010').start
    event(id).end = event('e010').end
  }
  for (const personId of ['p009','p249']) {
    state = applyCommand(state,CHMS_MODULES,demoContext('parishioner'),'events.register',
      {eventId:'e014',personId,count:1,participantIds:[personId]},'school-'+personId).state
  }
  // Withdrawal of a household invitation leaves a masked booking. The
  // still-invited parent may choose a separate booking without seeing it.
  state = applyCommand(state,CHMS_MODULES,demoContext('parishioner'),'events.register',
    {eventId:'e012',personId:'p249',count:1,participantIds:['p249']},'prior-guest').state
  Object.assign(event('e012'),{invitedHouseholdIds:[],invitedPersonIds:['p009'],ministryIds:[]})
  await writeFile(process.env.OM_CHMS_STORAGE_PATH,JSON.stringify(state))
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const page = await browser.newPage({viewport:{width:320,height:640},reducedMotion:'reduce',timezoneId:'America/Los_Angeles'})
  page.setDefaultTimeout(20000)
  const errors = [], writes = []
  page.on('pageerror',error => errors.push(error.message))
  await page.route('**/*',route => {
    const request = route.request()
    if (!request.url().startsWith(base+'/')) return route.abort()
    if (request.method() === 'POST') writes.push(request.postDataJSON())
    return route.continue()
  })
  await page.addInitScript(() => {
    sessionStorage.setItem('omj-chms-demo-role','parishioner')
    localStorage.setItem('omj-theme','dark')
  })
  const button = name => page.getByRole('button',{name,exact:true})
  const finder = page.locator('.member-event-search')
  const result = finder.locator('.member-event')
  const search = finder.getByLabel('Search parish events')
  const form = result.locator('.ev-registration-form')
  const fits = async () => {
    await page.evaluate(() => document.fonts.ready)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  const mixed = async card => {
    await card.getByText(/1 confirmed · 1 waitlisted/).waitFor()
    assert.doesNotMatch(await card.innerText(),/Family registration confirmed|Iris009|p009|p249/)
  }
  await page.goto(base+'/my-parish')
  const school = page.locator('.member-weekend .member-summary').filter({hasText:'Sunday school'})
  await mixed(school)
  const gathering = page.locator('.member-event').filter({hasText:'Wednesday parish gathering'})
  assert.match(await gathering.innerText(),/In progress/)
  await fits()

  await page.goto(base+'/my-parish/events')
  await button('Find events').click()
  await search.fill('Wednesday parish gathering')
  const link = result.getByRole('link',{name:/Wednesday parish gathering/})
  assert.match(await link.innerText(),/In progress.*8:00 AM.*12:00 PM/)
  await link.press('Enter')
  await page.getByRole('link',{name:'← My parish events'}).click()
  await link.and(page.locator(':focus')).waitFor()
  assert.equal(await search.inputValue(),'Wednesday parish gathering')
  await button(/^Register · Wednesday/).click()
  await button('Confirm registration').click()
  await form.getByText(/Registration confirmed/).waitFor()
  await button(/^Close · Wednesday/).click()
  await button(/^Join waitlist · Wednesday/).click()
  await form.getByLabel(/Primary attendee/).selectOption('p249')
  await button('Join waitlist').click()
  await form.getByText(/Added to the waitlist/).waitFor()
  await button(/^Close · Wednesday/).click()
  await mixed(result)
  assert.equal(await result.getByRole('button').count(),1)
  await button(/^View my booking · Wednesday/).click()
  const plan = page.locator('[data-plan="e010"]')
  await plan.getByRole('link').and(page.locator(':focus')).waitFor()
  assert.match(await plan.innerText(),/In progress/)
  assert.equal(await plan.getByRole('button',{name:'Cancel booking'}).count(),2)
  await fits()

  await search.fill('Parish council')
  await finder.getByText(/No upcoming events match/).waitFor()
  await search.fill('Catechumen')
  const privateLink = result.getByRole('link',{name:/Catechumen class/})
  assert.match(await privateLink.innerText(),/Personal invitation/)
  await button(/^Register · Catechumen/).click()
  await form.getByText('This invitation is for you only.').waitFor()
  assert.equal(await form.getByRole('checkbox').count(),0)
  await button('Confirm registration').click()
  await form.getByText(/Registration confirmed/).waitFor()
  await button(/^Close · Catechumen/).click()
  await button(/^View my booking · Catechumen/).waitFor()
  assert.equal(await result.getByRole('button').count(),1)
  await search.fill('Festival committee')
  await button(/^Review other attendees · Festival committee/).click()
  const chooser = form.getByLabel(/Primary attendee/)
  await form.getByText(/A booking needs office review/).waitFor()
  assert.equal(await chooser.inputValue(),'')
  assert.equal(await button('Confirm registration').isEnabled(),false)
  assert.doesNotMatch(await result.innerText(),/Irene|p249|Family registration confirmed/)
  await chooser.selectOption('p009')
  await button('Confirm registration').click()
  await form.getByText(/Registration confirmed/).waitFor()
  await button(/^Close · Festival committee/).click()
  await button(/^View my booking · Festival committee/).waitFor()
  assert.equal(await result.getByRole('button').count(),1)
  assert.match(await result.innerText(),/Ask the office to review/)
  assert.doesNotMatch(await result.innerText(),/Irene|p249|Family registration confirmed/)
  await page.goto(base+'/my-parish')
  await mixed(gathering)
  await mixed(school)
  await fits()
  await page.setViewportSize({width:1366,height:818})
  await button('Switch to light mode').click()
  await mixed(gathering)
  await mixed(school)
  await fits()
  assert.deepEqual(writes.map(item => [item.action,item.payload.eventId,item.payload.participantIds]),[
    ['events.register','e010',['p009']],['events.register','e010',['p249']],['events.register','e015',['p009']],['events.register','e012',['p009']],
  ])
  assert.deepEqual(errors,[])
  console.log('PASS Ongoing events, private invitations, search return and separate confirmed and waitlisted family seats.')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
