// Two fictional parish staff using the same local demo. No live contacts.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-follow-up-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.OM_FOLLOW_UP_TEST_PORT || 5348)
const base = 'http://127.0.0.1:' + port
const queue = '/people/follow-ups'
let server, browser
try {
  server = await createServer({ cacheDir:join(runtime, 'vite'), server:{ host:'127.0.0.1', port, strictPort:true, hmr:false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless:true, ...(executablePath ? { executablePath } : { channel:process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const session = await browser.newContext({ viewport:{width:1366,height:860}, reducedMotion:'reduce' })
  await session.route('**/*',route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort())
  const page = await session.newPage()
  page.setDefaultTimeout(18000)
  await page.addInitScript(() => sessionStorage.setItem('omj-chms-demo-role','secretary'))
  const errors = [], saves = []
  page.on('pageerror',error => errors.push(error.message))
  page.on('request',request => {
    if (request.url().endsWith('/api/chms/command') && request.postDataJSON().action !== 'operations.syncCatalog') saves.push(request.postDataJSON())
  })
  const staff = {'X-OM-Demo-Role':'administrator'}
  const state = async () => (await (await session.request.get(base+'/api/chms/state',{ headers:staff })).json()).state
  let serial = 0
  const command = async (action,payload) => {
    const res = await session.request.post(base+'/api/chms/command',{ headers:staff, data:{action,payload,commandId:'follow-'+(++serial)} })
    const body = await res.json()
    assert.equal(res.status(),200,body.error)
  }
  const { people, households } = (await state()).collections
  const contacts = households.filter(row => row.status === 'active' && !row.welcomeTask)
    .flatMap(home => people.find(row => row.householdId === home.id && home.memberIds.includes(row.id) &&
      row.status === 'active') || []).slice(0,12)
  assert.equal(contacts.length,12)
  const plan = {title:'Plan a personal welcome', dueDate:'2026-11-04', assigneeRole:'secretary'}
  for (const person of contacts) await command('people.welcomeHousehold',{
    personId:person.id, householdId:person.householdId, welcomeTask:plan,
  })
  const task = async person => (await state()).collections.households.find(row => row.id === person.householdId).welcomeTask
  const change = (person,action,version = 1,changes = {}) => command('people.updateWelcomeTask',{
    householdId:person.householdId, action, version, ...(action === 'reschedule' ? {plan:{...plan,...changes}} : {}),
  })
  const button = (name,owner=page) => owner.getByRole('button',{ name, exact:true })
  const link = person => page.locator('.welcome-queue a[href="/people/'+person.id+'"]')
  const card = person => page.locator('.welcome-queue .family-followup').filter({has:page.locator('a[href="/people/'+person.id+'"]')})
  const mine = page.getByLabel('Assigned to my role')
  const profile = page.locator('.family-profile')
  const edit = 'Reschedule or reassign', save = 'Save follow-up'
  const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const sync = async () => {
    const updated = page.waitForResponse('**/api/chms/state')
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await updated
  }
  const confirmDiscard = async (action,accept=false) => {
    let prompt = ''
    page.once('dialog',async dialog => { prompt = dialog.message(); await (accept ? dialog.accept() : dialog.dismiss()) })
    await action()
    assert.match(prompt,/unsaved welcome follow-up/)
  }
  const navigate = async (person,close) => {
    const target = link(person)
    await target.evaluate(node => {node.scrollIntoView({block:'center'}); node.focus({preventScroll:true})})
    const before = await page.evaluate(() => scrollY)
    assert.ok(before > 150)
    await page.keyboard.press('Enter')
    await profile.locator('h1:focus').waitFor()
    await button('Welcome follow-ups').waitFor()
    await fits()
    await close()
    await page.waitForURL(base + queue)
    await page.waitForFunction(id => document.activeElement?.getAttribute('href') === '/people/'+id,person.id)
    assert.equal(await mine.isChecked(),true)
    assert.ok(Math.abs(await page.evaluate(() => scrollY) - before) < 3)
    await fits()
  }

  // A section click and a direct visit both activate WorkUpdates. Return
  // from a profile restores the exact link rather than the first task.
  await page.goto(base+'/people')
  await page.getByRole('button',{name:/^Follow-ups/}).click()
  await page.waitForURL(base+queue)
  await mine.check()
  await navigate(contacts[9],() => button('Close profile').click())
  await navigate(contacts[8],() => page.goBack())
  await page.setViewportSize({width:320,height:690})
  await page.goto(base+queue)
  await button('Switch to dark mode').click()
  await mine.check()
  await navigate(contacts[9],() => button('Welcome follow-ups').click())
  await navigate(contacts[7],() => page.goBack())

  const first = contacts[5]
  await button(edit,card(first)).click()
  await button('In a week').click()
  await confirmDiscard(() => mine.click())
  assert.ok(await mine.isChecked())
  await confirmDiscard(() => button('Completed · 0').click())
  await confirmDiscard(() => link(first).click())
  await confirmDiscard(() => button('People').click())
  assert.equal(await page.evaluate(() => window.dispatchEvent(new Event('beforeunload',{cancelable:true}))),false)
  assert.equal(await page.locator('input[type="date"]').inputValue(),'2026-11-11')
  await change(first,'reschedule',1,{assigneeRole:'priest',title:'Arrange a parish tour'})
  await sync()
  await card(first).getByText('This task moved outside your filters.').waitFor()
  await button('Continue editing').waitFor()
  assert.match(await card(first).locator('.follow-proposal').innerText(),/Arrange a parish tour[\s\S]*Priest · Wed, Nov 11/)
  assert.equal(await button(save).count(),0)
  assert.equal(saves.length,0)
  await fits()
  await button('Continue editing').click()
  assert.equal(await page.getByLabel('Assigned to',{exact:true}).inputValue(),'priest')
  assert.equal(await page.getByLabel('Next step',{exact:true}).inputValue(),'Arrange a parish tour')
  assert.equal(await page.locator('input[type="date"]').inputValue(),'2026-11-11')
  assert.equal(saves.length,0)
  await button(save).click()
  await card(first).waitFor({state:'detached'})
  await page.locator('.welcome-queue button[aria-pressed="true"]:focus').waitFor()
  assert.equal(saves[0].payload.version,2)
  assert.equal((await task(first)).version,3)
  assert.equal((await task(first)).assigneeRole,'priest')

  // A completed task or retired contact must not inherit the earlier draft.
  const second = contacts[6]
  await button(edit,card(second)).click()
  await button('Tomorrow').click()
  await change(second,'complete')
  await sync()
  await card(second).getByText('This follow-up was completed').waitFor()
  assert.match(await card(second).innerText(),/Thu, Nov 5/)
  assert.equal(await button('Continue editing').count(),0)
  await confirmDiscard(() => button('Discard draft').click(),true)
  await button('Completed · 1').click()
  await link(second).click()
  await button('Close profile').click()
  await page.waitForURL(base+queue)
  await page.locator('.welcome-queue [aria-pressed="true"]').filter({hasText:'Completed'}).waitFor()
  await page.getByRole('button',{name:/^Open ·/}).click()

  const retired = contacts[4]
  await button(edit,card(retired)).click()
  await button('In a week').click()
  await command('people.savePerson',{id:retired.id,status:'deceased',deceasedDate:'2026-11-04'})
  await sync()
  await page.getByText('This follow-up is no longer available').waitFor()
  assert.equal(await link(retired).count(),0)
  assert.equal(await button(save).count(),0)
  await confirmDiscard(() => button('Discard draft').click(),true)
  await fits()

  // A profile does not poll. Handle a real stale save, then the failure of
  // the subsequent refresh, without letting either overwrite a newer task.
  await page.setViewportSize({width:390,height:844})
  const third = contacts[3]
  await link(third).click()
  await button(edit,profile).click()
  await button('In a week',profile).click()
  await confirmDiscard(() => button('Family',profile).click())
  await change(third,'reschedule',1,{title:'Introduce the ministry team',dueDate:'2026-11-05'})
  await page.route('**/api/chms/state',route => route.abort(),{times:1})
  const conflict = page.waitForResponse('**/api/chms/command')
  await button(save,profile).click()
  assert.equal((await conflict).status(),409)
  await button('Check latest task').waitFor()
  assert.equal(await button(save,profile).isDisabled(),true)
  await button('Check latest task').click()
  await profile.getByText(/both edited the same fields/).waitFor()
  await button('Continue editing').click()
  assert.equal(await profile.getByLabel('Next step').inputValue(),'Introduce the ministry team')
  assert.equal(await profile.locator('input[type="date"]').inputValue(),'2026-11-11')
  assert.equal((await task(third)).version,2)
  await page.route('**/api/chms/command',async route => {
    const response = await route.fetch()
    assert.equal(response.status(),200)
    await route.abort()
  },{times:1})
  await button(save,profile).click()
  await profile.getByText(/couldn’t confirm the change/).waitFor()
  await button(save,profile).click()
  await button(edit,profile).waitFor()
  assert.deepEqual(saves.at(-1),saves.at(-2))
  assert.equal((await task(third)).version,3)
  assert.equal((await task(third)).dueDate,'2026-11-11')
  await button('Mark done',profile).click()
  await button('Reopen',profile).waitFor()
  await button('Close profile').click()
  await page.waitForURL(base+queue)
  await page.locator('.welcome-queue button[aria-pressed="true"]:focus').waitFor()
  assert.ok(await mine.isChecked())
  assert.equal(await link(third).count(),0)
  await fits()

  await page.goto(base+'/people/'+third.id)
  await button('Preferences',profile).waitFor()
  await button('Edit',profile).click()
  await profile.getByLabel('Email consent',{exact:true}).waitFor()
  await profile.getByLabel('Membership status',{exact:true}).selectOption('deceased')
  assert.equal(await profile.getByText('Email consent').count(),0)
  await profile.getByLabel(/^Date of repose/).waitFor()
  await page.goto(base+'/people/'+retired.id)
  await button('Edit',profile).click()
  assert.equal(await button('Preferences',profile).count(),0)
  assert.equal(await profile.getByText('Email consent').count(),0)
  await profile.getByLabel(/^Date of repose/).waitFor()
  await fits()
  assert.deepEqual(errors,[])
  console.log('PASS Welcome queue return, profile and filter draft guards, live reassignment, completion, contact retirement, rejected save and safe retry')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
