// Fictional family only. Exercise private return visits in a disposable local parish.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-member-return-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.CHMS_MEMBER_RETURN_TEST_PORT || 5284)
const base = 'http://127.0.0.1:' + port
let server,browser
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const page = await browser.newPage({viewport:{width:320,height:770},reducedMotion:'reduce',timezoneId:'America/Los_Angeles'})
  page.setDefaultTimeout(16000)
  const errors = []
  page.on('pageerror',error => errors.push(error.message))
  const area = page.locator('.member-area')
  const button = name => page.getByRole('button',{name,exact:true})
  const link = name => page.getByRole('link',{name,exact:true})
  const open = name => page.getByRole('navigation',{name:'My parish',exact:true}).getByRole('link',{name,exact:true}).click()
  const fits = async () => {
    await page.evaluate(() => document.fonts.ready)
    const [width,screen] = await page.evaluate(() => [document.documentElement.scrollWidth,innerWidth])
    assert.ok(width <= screen,page.url() + ' is ' + width + 'px wide on a ' + screen + 'px display')
  }
  const focused = async selector => page.waitForFunction(value => document.activeElement?.matches(value),selector)
  const keep = async action => {
    let prompt
    page.once('dialog',async dialog => { prompt=dialog.message(); await dialog.dismiss() })
    await action()
    assert.match(prompt || '',/unsaved/)
  }
  let sequence = 0
  const submit = async (action,payload,role='parishioner') => {
    const response = await fetch(base+'/api/chms/command',{method:'POST',headers:{
      'Content-Type':'application/json','X-OM-Demo-Role':role,
    },body:JSON.stringify({action,payload,commandId:'local-member-return-'+(++sequence)})})
    const {result,error} = await response.json()
    assert.equal(response.status,200,error)
    return result
  }
  // Headless Chromium keeps all tabs visible. Dispatch the native lifecycle
  // signal without mocking the provider, the request service or its data.
  const visibility = value => page.evaluate(next => {
    Object.defineProperty(document,'visibilityState',{configurable:true,value:next})
    document.dispatchEvent(new Event('visibilitychange'))
    if (next === 'visible') delete document.visibilityState
  },value)
  let reads = 0
  page.on('request',request => { if (request.url().endsWith('/api/chms/state')) reads++ })
  const waitForPaint = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const stayPut = async () => {
    const before = reads
    await visibility('hidden')
    await visibility('visible')
    await waitForPaint()
    assert.equal(reads,before)
  }
  const changeRole = async (role,path) => {
    const ready = page.waitForResponse(res => res.url().endsWith('/api/chms/state') &&
      res.request().headers()['x-om-demo-role'] === role)
    await page.getByLabel('ChMS role preview').selectOption(role)
    await ready
    await page.goto(base+path)
  }
  await page.goto(base+'/parish')
  await changeRole('parishioner','/my-parish/inbox')
  await button('Unread only').click()
  const mark = button('Mark as read')
  assert.equal(await mark.count(),2)
  for (const next of ['.member-letter h3','.member-area p[tabindex="-1"]']) {
    await mark.first().focus()
    await page.keyboard.press('Enter')
    await focused(next)
  }
  await area.getByText('You’re all caught up.').waitFor()
  const hidden = 'DEMO-OFFICE-PRIVATE'
  const answer = 'DEMO-REPLY-SHOWN-ON-REQUEST'
  const question = 'DEMO-QUESTION-ONLY-ON-REQUEST'
  const {record} = await submit('workflows.submit',{formId:'form-office-inquiry',personId:'p009',data:{question}})
  const id = record.id
  await submit('workflows.note',{id,notes:'Requester follow-up'})
  await submit('workflows.note',{id,visibility:'staff',notes:hidden},'secretary')
  await page.goto(base+'/my-parish')
  await area.locator('.member-hero').waitFor()
  assert.equal(await area.locator('.member-request-count').count(),0)
  await button('I can’t make it').click()
  await stayPut()
  await button('Go back').click()
  await visibility('hidden')
  await submit('workflows.note',{id,notes:'The secretary is looking into it.'},'secretary')
  await submit('workflows.review',{id,decision:'answer',reason:answer,expectedHistoryLength:4},'secretary')
  const beforeResume = reads
  await visibility('visible')
  const updates = area.getByRole('region',{name:'New request updates'})
  await updates.waitFor()
  assert.equal(reads,beforeResume+1)
  const badge = area.locator('.member-request-count')
  assert.equal(await badge.innerText(),'1')
  assert.equal(await updates.getByRole('link').count(),1)
  assert.equal(await updates.getByRole('link').getAttribute('href'),'/forms/'+id)
  for (const detail of [hidden,answer,question]) assert.ok(!(await area.textContent()).includes(detail))
  const bounds = await updates.boundingBox()
  assert.ok(bounds && bounds.y+bounds.height<770)
  await fits()
  await button('Switch to dark mode').click()
  await open('Requests')
  await updates.waitFor()
  assert.ok(!(await area.textContent()).includes(hidden))
  await open('Home')
  await area.getByRole('link',{name:'Open inbox'}).click()
  await button('Unread only').click()
  await area.getByText('No unread messages.').waitFor()
  await open('Home')
  await updates.waitFor()
  // Hold an older home refresh. A later read receipt must win even if the
  // previously requested snapshot arrives after both acknowledgements.
  let fetched, release
  const fetchedState = new Promise(done => { fetched=done })
  const held = new Promise(done => { release=done })
  await page.route('**/api/chms/state',async route => {
    const response = await route.fetch()
    fetched()
    await held
    await route.fulfill({response})
  },{times:1})
  const oldState = page.waitForResponse(response => response.url().endsWith('/api/chms/state'))
  await visibility('hidden')
  await visibility('visible')
  await fetchedState
  await updates.getByRole('link').click()
  await page.locator('.iq-result').getByText(answer).waitFor()
  assert.ok(!(await page.locator('body').textContent()).includes(hidden))
  await fits()
  await button('Mark updates read').click()
  await page.getByText('Updates marked as read.').waitFor()
  release()
  await (await oldState).finished()
  await waitForPaint()
  assert.equal(await button('Mark updates read').count(),0)
  await page.reload()
  await page.locator('.iq-result').getByText(answer).waitFor()
  assert.equal(await button('Mark updates read').count(),0)
  await page.getByRole('link',{name:/My parish requests/}).click()
  await area.locator('.mr-submission').first().waitFor()
  assert.equal(await updates.count(),0)
  assert.equal(await badge.count(),0)

  // A failed action needs the member's attention. Resuming must not clear
  // that error or the retry button.
  await open('Home')
  await page.route('**/api/chms/command',route => route.fulfill({status:409,json:{error:'Fictional invitation retry'}}),{times:1})
  await button('I can serve').click()
  await area.getByText('Fictional invitation retry').waitFor()
  await stayPut()
  await area.getByText('Fictional invitation retry').waitFor()
  await button('I can serve').click()
  await area.getByRole('heading',{name:'Your next service'}).waitFor()

  // Five bookings in deliberately unsorted order. Two parties booked the
  // same event separately and both must remain distinct and manageable.
  for (const eventId of ['e025','e002','e001','e013','e014']) {
    await submit('events.register',{eventId,personId:'p009',participantIds:['p009'],count:1})
  }
  await submit('events.register',{eventId:'e014',personId:'p249',participantIds:['p249'],count:1})
  await page.goto(base+'/my-parish/events')
  await area.locator('.member-plan-link').first().waitFor()
  assert.deepEqual(await area.locator('.member-plan').evaluateAll(rows => rows.map(item => item.dataset.plan)),
    ['e013','e001','e014','e002','e025'])
  const school = area.locator('[data-plan="e014"]')
  assert.match(await school.innerText(),/12:00 PM/)
  assert.equal(await school.getByRole('button',{name:'Cancel booking'}).count(),2)
  await fits()
  const search = page.getByLabel('Search parish events')
  await button('Find events').click()
  await focused('.member-event-search input')
  await search.fill('Sunday school')
  await button('Family bookings').click()
  await page.getByRole('button',{name:/^View my booking · .*Sunday school/i}).click()
  await focused('[data-plan="e014"] .member-plan-link')
  await page.keyboard.press('Tab')
  await focused('[data-plan="e014"] button')
  await school.getByRole('link').click()
  const back = link('← My parish events')
  await back.click()
  await focused('[data-plan="e014"] .member-plan-link')
  assert.equal(await search.inputValue(),'Sunday school')
  assert.equal(await button('All events').getAttribute('aria-pressed'),'true')
  const result = area.locator('.member-event .member-summary')
  await result.click()
  await back.waitFor()
  assert.equal(new URL(page.url()).search,'')
  await page.goBack()
  await focused('.member-event .member-summary')
  assert.equal(await search.inputValue(),'Sunday school')
  assert.equal(await result.count(),1)
  assert.ok(await page.evaluate(() => !JSON.stringify([history.state,sessionStorage,localStorage]).includes('Sunday school')))
  await fits()

  await button('All events').click()
  await search.fill('Nicholas')
  await page.getByRole('button',{name:/^Register · .*Nicholas/}).click()
  const other = page.locator('.ev-options input[type=checkbox]:enabled').first()
  await other.check()
  await stayPut()
  await search.fill('Nichol')
  assert.ok(await other.isChecked())
  await keep(() => search.fill('Festival'))
  assert.equal(await search.inputValue(),'Nichol')
  await keep(() => button('Family bookings').click())
  await keep(() => page.getByRole('button',{name:/^Close · .*Nicholas/}).click())
  await keep(() => open('Requests'))
  await keep(() => result.click())
  assert.ok(await other.isChecked())
  await button('Confirm registration').click()
  await area.locator('.member-plan[data-plan="e022"]').waitFor()
  await open('Home')
  await area.locator('.member-hero').waitFor()
  const weekend = page.locator('.member-weekend a.member-summary').filter({hasText:'Sunday school'})
  await weekend.click()
  await link('← My parish').click()
  await focused('.member-weekend a.member-summary')
  assert.ok(await weekend.evaluate(anchor => anchor === document.activeElement))
  await page.setViewportSize({width:1280,height:850})
  await open('Events')
  await search.waitFor()
  await fits()
  await page.goto(base+'/events/e014/overview')
  await link('← Parish calendar').waitFor()
  assert.equal(await back.count(),0)
  assert.deepEqual(errors,[])
  console.log('Member return visits passed for safe resume, delayed reads, private replies, keyboard inbox, chronological family plans, targeted booking links, return focus and protected selections.')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
