// Isolated fictional parish. All commands use the disposable local workflow store.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-intake-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.CHMS_INTAKE_TEST_PORT || 5264)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({ cacheDir: join(runtime, 'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  // The browser clock is intentionally different from the parish timezone.
  const page = await browser.newPage({ viewport: { width: 1360, height: 960 }, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce' })
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const desk = page.locator('.intake-desk')
  const button = (name, area = desk) => area.getByRole('button', { name, exact: true })
  const field = label => desk.getByLabel(new RegExp('^' + label.replaceAll('(', '\\(').replaceAll(')', '\\)') + '(?: \\*)?$'))
  const role = page.getByLabel('ChMS role preview')
  const snapshot = async () => {
    const response = await fetch(base + '/api/chms/state', { headers: { 'X-OM-Demo-Role': 'administrator' } })
    assert.equal(response.status, 200)
    return (await response.json()).state.collections
  }
  const asRole = async (value, path = '') => {
    const ready = page.waitForResponse(res => res.url().endsWith('/api/chms/state') && res.request().headers()['x-om-demo-role'] === value)
    await role.selectOption(value)
    await ready
    // Role changes return to the parish home. Deep links must recheck access.
    await page.goto(base + '/forms' + path)
    await desk.waitFor()
    assert.equal(await role.inputValue(), value)
  }
  const commit = async (action, control) => {
    const response = page.waitForResponse(res => res.url().endsWith('/api/chms/command') && res.request().postDataJSON().action === action)
    await control.click()
    const post = await response
    const data = await post.json()
    assert.equal(post.status(), 200, data.error)
    return data.result
  }
  const fits = async () => {
    await page.evaluate(() => document.fonts.ready)
    const [width, viewport] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
    assert.ok(width <= viewport, page.url() + ' is ' + width + 'px wide at ' + viewport + 'px')
  }
  const returnToQueue = () => button('Back to request queue').click()
  const item = id => desk.locator('.iq-list button').filter({ hasText:id })
  const keepDraft = async action => {
    let message
    page.once('dialog', async dialog => { message = dialog.message(); await dialog.dismiss() })
    await action()
    assert.match(message || '', /unsaved/)
  }

  await page.goto(base + '/forms')
  await field('Search requests').waitFor()
  await fits()
  await desk.getByText('Sort & layout').click()
  await field('Sort by').selectOption('id')
  await field('Order').selectOption('true')
  assert.match(await desk.locator('.iq-list button').first().innerText(), /sub0003/)
  await button('Compact rows').click()
  await desk.getByText('Sort & layout').click()
  await field('Search requests').fill('sub0001')
  const download = page.waitForEvent('download')
  await button('Export visible queue').click()
  const csv = await readFile(await (await download).path(), 'utf8')
  assert.ok(csv.includes('sub0001') && !csv.includes('sub0003'))
  await item('sub0001').focus()
  await page.keyboard.press('Enter')
  await button('Review request').click()
  const answers = desk.getByRole('region',{name:'Submitted answers'})
  assert.ok(await answers.evaluate(section => section === document.activeElement))
  assert.ok(await answers.locator('.iq-answers dd').first().evaluate(node => {
    const box = node.getBoundingClientRect()
    return box.top >= document.querySelector('.topbar').getBoundingClientRect().bottom && box.bottom <= innerHeight
  }), 'The first submitted answer should be readable before the decision')
  await button('Continue to decision').press('Enter')
  assert.ok(await desk.locator('.iq-action-column').evaluate(section => section === document.activeElement))
  await field('Reason visible to requester').fill('Fictional registration checked.')
  await fits()
  await commit('workflows.review', button('Record review decision'))
  const welcome = desk.getByRole('link',{name:/Review this household/})
  assert.equal(await welcome.getAttribute('href'), '/people/welcome/request/sub0001')
  await returnToQueue()
  assert.equal(await field('Search requests').inputValue(), 'sub0001')
  assert.ok(await item('sub0001').evaluate(row => row === document.activeElement))
  await button('Clear filters').click()
  await desk.locator('.iq-filters button').filter({hasText:'Follow-up'}).click()
  assert.equal(await desk.locator('.iq-list button').count(), 1)

  await asRole('parishioner')
  await page.setViewportSize({ width:320, height:810 })
  await page.getByRole('button',{name:'Switch to dark mode'}).click()
  await fits()
  assert.ok(!(await field('Status filter').isVisible()))
  await button('More filters').click()
  await field('Status filter').selectOption('approved')
  assert.equal(await desk.locator('.iq-list button').count(),1)
  await button('Clear filters').click()
  await button('Hide filters').click()
  await button('New request').click()
  await fits()
  await field('Form').selectOption('form-volunteer')
  await field('Request concerns').selectOption('p009')
  await field('Ministry').selectOption('m012')
  await field('Availability').fill('Fictional weekend availability')
  await field('I agree to staff contacting me about volunteering').selectOption('true')
  await keepDraft(returnToQueue)
  assert.equal(await field('Availability').inputValue(), 'Fictional weekend availability')
  await fits()
  const request = await commit('workflows.submit', button('Submit request'))
  const path = '/' + request.record.id
  await desk.locator('.iq-overview').waitFor()
  assert.ok(page.url().endsWith('/forms' + path))
  await fits()

  await asRole('administrator',path)
  await field('Assign staff role').selectOption('secretary')
  await commit('workflows.assign', button('Save assignment'))
  await asRole('secretary','/sub0003')
  await desk.getByText('Request unavailable').waitFor()
  assert.ok(!(await desk.innerText()).includes('Fictional parish supplies'))
  await page.goto(base + '/forms' + path)
  await commit('workflows.startReview',button('Start review'))
  const privateNote = 'FICTIONAL-PRIVATE-INTAKE-NOTE'
  assert.equal(await field('Note visibility').inputValue(),'staff')
  await field('Follow-up note').fill(privateNote)
  await field('Note visibility').selectOption('requester')
  assert.equal(await field('Follow-up note').inputValue(),'')
  await field('Note visibility').selectOption('staff')
  assert.equal(await field('Follow-up note').inputValue(),privateNote)
  await commit('workflows.note',button('Add persistent note'))
  await desk.locator('.iq-history li[data-visibility="staff"]').filter({hasText:privateNote}).waitFor()
  await field('Reason visible to requester').fill('The volunteer coordinator will follow up.')
  await commit('workflows.review',button('Record review decision'))
  await fits()
  await asRole('administrator',path)
  const application = await commit('ministries.apply',button('Create ministry application from this intake'))
  await desk.locator('.iq-success').waitFor()
  await field('Completion notes').fill('Your application is with the ministry lead.')
  await commit('workflows.complete',button('Complete intake workflow'))
  const state = await snapshot()
  const completed = state.submissions.find(row => row.id === request.record.id)
  assert.equal(completed.status,'completed')
  assert.equal(completed.relatedRecordId,application.record.id)
  assert.ok(!state.volunteers.some(row => row.ministryId === 'm012' && row.personId === 'p009'))
  await asRole('parishioner',path)
  assert.ok(!(await desk.innerText()).includes(privateNote))
  assert.ok((await desk.innerText()).includes(application.record.id))
  assert.ok((await desk.innerText()).includes('Your application is with the ministry lead.'))
  await commit('workflows.acknowledge',button('Mark notification read').first())
  await fits()

  await asRole('administrator','/manage')
  await field('Form title').fill('Parish visit')
  await field('Description and purpose').fill('Arrange a fictional parish tour')
  await field('Workflow type').selectOption('visitor')
  await button('Add schema field').click()
  const current = desk.locator('.iq-question[open]')
  await current.getByLabel(/^Question label/).fill('Preferred visit date')
  await current.getByLabel(/^Field type/).selectOption('date')
  await button('Preview form').click()
  await desk.locator('.iq-preview').getByLabel(/^Preferred visit date/).waitFor()
  await fits()
  await button('Back to editing').click()
  await keepDraft(returnToQueue)
  assert.equal(await field('Form title').inputValue(),'Parish visit')
  await fits()
  const draft = await commit('workflows.saveForm',button('Save reusable draft'))
  assert.equal(draft.record.status,'draft')
  await commit('workflows.setFormStatus',button('Publish saved version'))
  await page.setViewportSize({width:1360,height:960})
  await field('Form title').fill('Updated parish visit')
  await commit('workflows.saveForm',button('Save new form version'))
  const published = (await snapshot()).forms.find(row => row.id === draft.record.id)
  assert.equal(published.status,'published')
  assert.equal(published.version,2)
  assert.equal(published.fields.length,2)
  await fits()

  await asRole('parishioner','/new')
  await field('Form').selectOption(draft.record.id)
  await field('Request details').fill('Fictional parish tour request')
  // Simulate an interrupted response after the server has already saved the request.
  const routePattern = '**/api/chms/command'
  const keys = []
  await page.route(routePattern, async route => {
    keys.push(route.request().postDataJSON().commandId)
    if (keys.length === 1) {
      await route.fetch()
      return route.fulfill({ status:503, json:{ error:'Response interrupted. Please retry.' } })
    }
    await route.continue()
  })
  const before = (await snapshot()).submissions.length
  await button('Submit request').click()
  await desk.getByText('Response interrupted. Please retry.').waitFor()
  assert.equal(await field('Request details').inputValue(),'Fictional parish tour request')
  const tour = await commit('workflows.submit',button('Submit request'))
  await page.unroute(routePattern)
  assert.equal(keys.length,2)
  assert.equal(keys[0],keys[1])
  assert.equal((await snapshot()).submissions.length,before + 1)
  assert.equal(tour.record.formVersion,2)
  await desk.getByText('Withdraw your request').click()
  await field('Withdrawal reason').fill('My plans changed.')
  await commit('workflows.cancel',button('Withdraw request'))
  await desk.locator('.iq-details[data-closed=true]').waitFor()
  assert.equal((await snapshot()).submissions.find(row => row.id === tour.record.id).status,'cancelled')
  assert.deepEqual(errors,[])
  console.log('Intake desk passed including filtered export and return, private notes, household and ministry handoffs, form versions, mobile preview, save retry and withdrawal.')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
