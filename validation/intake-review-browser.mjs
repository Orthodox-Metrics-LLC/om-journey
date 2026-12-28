// Two independent browser sessions on a disposable fictional parish.
// No messages, email or external services are used.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const tmp = await mkdtemp(join(tmpdir(), 'journey-intake-review-'))
process.env.OM_CHMS_STORAGE_PATH = join(tmp, 'state.json')
const port = Number(process.env.CHMS_INTAKE_REVIEW_TEST_PORT || 5387)
const base = 'http://127.0.0.1:' + port
const url = base + '/api/chms/command'
let server, browser, counter = 0
try {
  server = await createServer({ cacheDir: join(tmp, 'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const errors = []
  const state = async () => JSON.parse(await readFile(process.env.OM_CHMS_STORAGE_PATH, 'utf8')).collections
  async function actor(role) {
    const page = await browser.newPage({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' })
    page.setDefaultTimeout(22000)
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(value => sessionStorage.setItem('omj-chms-demo-role', value), role)
    await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort())
    return page
  }
  async function post(role, action, payload, status = 200) {
    const response = await fetch(url, { method: 'POST', headers: {'Content-Type':'application/json', 'X-OM-Demo-Role':role},
      body: JSON.stringify({ commandId: 'intake-review-' + ++counter, action, payload }) })
    const data = await response.json()
    assert.equal(response.status, status, data.error)
    return data.result
  }
  const submit = async question => (await post('parishioner', 'workflows.submit', {
    formId: 'form-office-inquiry', personId: 'p009', data: { question },
  })).record.id
  const staff = await actor('secretary')
  const member = await actor('parishioner')
  const btn = (page, name) => page.getByRole('button', { name, exact: true })
  const field = (page, label) => page.getByLabel(new RegExp('^' + label + '(?: [*])?$'))
  async function open(page, id) {
    await page.goto(base + '/forms/' + id)
    await page.locator('.iq-details').waitFor()
  }
  async function commit(page, action, label, status = 200) {
    const pending = page.waitForResponse(res => res.url() === url && res.request().postDataJSON().action === action)
    await btn(page, label).click()
    const response = await pending
    assert.equal(response.status(), status)
    await response.finished()
    return response.request().postDataJSON()
  }
  async function note(message) {
    await field(member, 'Follow-up note').fill(message)
    await commit(member, 'workflows.note', 'Add a note')
    await member.locator('.iq-history').getByText(message, { exact:true }).waitFor()
  }
  const updates = staff.getByRole('region', { name:'Review new activity' })
  const approve = btn(staff, 'I’ve reviewed the updates')
  const answer = field(staff, 'Reply visible to requester')
  const reply = 'Reply and close'
  const fit = async () => assert.ok(await staff.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  const id = await submit('When is choir rehearsal?')
  const original = 'Can you confirm the meeting place as well?'
  const correction = 'Correction, I meant the December rehearsal.'
  const draft = 'The next rehearsal will be in November.'
  await open(member, id)
  await note(original)
  const noticeCount = page => page.locator('.iq-activity .chms-count')
  assert.equal(await noticeCount(member).innerText(), '0 unread')
  await open(staff, id)
  assert.equal(await noticeCount(staff).innerText(), '2 unread')
  await staff.locator('.iq-jump').click()
  const latest = staff.getByRole('region', { name:'Latest requester note' })
  await latest.getByText(original).waitFor()
  assert.ok((await latest.boundingBox()).y < 260, 'The note should be visible after jumping to the decision')
  await answer.fill(draft)
  await note(correction)
  const rejected = await commit(staff, 'workflows.review', reply, 409)
  assert.equal(rejected.payload.expectedHistoryLength, 2)
  await updates.getByText(correction).waitFor()
  assert.ok(await updates.evaluate(node => node === document.activeElement))
  assert.equal(await answer.inputValue(), draft)
  assert.ok(await btn(staff, reply).isDisabled())
  assert.equal((await state()).submissions.find(row => row.id === id).status, 'submitted')
  await fit()
  const cancelled = staff.waitForEvent('dialog').then(dialog => dialog.dismiss())
  await btn(staff,'Back to request queue').click()
  await cancelled
  assert.equal(await answer.inputValue(), draft)
  await approve.click()
  await latest.getByText(correction).waitFor()
  await staff.waitForFunction(() => document.activeElement?.tagName === 'TEXTAREA')
  const final = 'December rehearsal is in the parish hall.'
  await answer.fill(final)
  // The first response is lost after the actual write. An identical retry must
  // replay that receipt even though the request now has a longer history.
  await staff.route(url, async route => {
    const saved = await route.fetch()
    assert.equal(saved.status(), 200)
    await route.fulfill({ status:503, json:{error:'Reply response interrupted'} })
  }, { times:1 })
  const lost = await commit(staff, 'workflows.review', reply, 503)
  await staff.locator('.intake-desk').getByText('Reply response interrupted').waitFor()
  const retry = await commit(staff, 'workflows.review', reply)
  assert.deepEqual(lost, retry)
  assert.equal(retry.payload.expectedHistoryLength, 3)
  await staff.locator('.iq-details[data-closed=true]').waitFor()
  const saved = await state()
  assert.equal(saved.workflowRuns.find(row => row.submissionId === id).history.length, 4)
  assert.equal(saved.submissions.find(row => row.id === id).reviewReason, final)
  assert.ok(!JSON.stringify(saved).includes(draft))
  assert.equal(await noticeCount(staff).innerText(), '3 unread', 'Only the family submission and two incoming notes count')
  await open(member,id)
  assert.equal(await noticeCount(member).innerText(), '1 unread', 'Only the new staff answer counts')
  await commit(member,'workflows.acknowledge','Mark notification read')
  await noticeCount(member).filter({hasText:'0 unread'}).waitFor()

  // A second staff decision must leave a local draft readable, never submit it.
  const closedId = await submit('Is the office open tomorrow?')
  await open(staff, closedId)
  await answer.fill('An unfinished answer')
  await post('priest','workflows.review',{id:closedId, decision:'answer', reason:'The office is closed.', expectedHistoryLength:1})
  await commit(staff, 'workflows.review', reply, 409)
  const closed = staff.getByRole('region',{name:'This request is already closed'})
  await closed.getByText('View unsaved draft').click()
  await closed.getByText('An unfinished answer').waitFor()
  assert.equal(await btn(staff,reply).count(), 0)
  assert.equal(await approve.count(), 0)
  staff.once('dialog', dialog => dialog.accept())
  await btn(staff,'Back to request queue').click()
  await staff.locator('.iq-list').waitFor()

  // Recheck only this request. A failed reload must not unblock completion.
  const complete = await submit('Can I volunteer on Saturday?')
  await post('secretary','workflows.review',{id:complete,decision:'approve',reason:'Checking the rota.',expectedHistoryLength:1})
  await open(staff, complete)
  await open(member, complete)
  const completion = field(staff,'Completion notes')
  await staff.setViewportSize({width:320,height:710})
  await btn(staff,'Switch to dark mode').click()
  await completion.fill('We put you on the rota.')
  await note('I can only come on Sundays.')
  await staff.route(base+'/api/chms/state', route => route.abort(), {times:1})
  await commit(staff,'workflows.complete','Complete intake workflow',409)
  await btn(staff,'Check for updates').waitFor()
  assert.ok(await btn(staff,'Complete intake workflow').isDisabled())
  await btn(staff,'Check for updates').click()
  await updates.getByText('I can only come on Sundays.').waitFor()
  await fit()
  await approve.click()
  assert.equal(await completion.inputValue(), 'We put you on the rota.')
  await completion.fill('Thanks. We will check the Sunday rota instead.')
  await commit(staff,'workflows.complete','Complete intake workflow')
  await staff.locator('.iq-details[data-closed=true]').waitFor()

  // The family handoff also closes a workflow. Do not create any household
  // records while a new reply is waiting, or discard the entered relatives.
  await post('secretary','workflows.review',{id:'sub0001',decision:'approve',reason:'Family confirmed.',expectedHistoryLength:1})
  await open(member, 'sub0001')
  await staff.goto(base + '/people/welcome/request/sub0001')
  await field(staff,'Completion notes').fill('Welcome to the parish.')
  await btn(staff,'Add child').click()
  const child = staff.locator('.welcome-member')
  await field(child,'First name').fill('Maria')
  await field(child,'Last name').fill('Iris009')
  await note('Please use her middle name.')
  await commit(staff,'people.welcomeHousehold','Link household & complete',409)
  await updates.getByText('Please use her middle name.').waitFor()
  assert.equal((await state()).people.length, 300)
  assert.equal(await field(child,'First name').inputValue(), 'Maria')
  await fit()
  await approve.click()
  await field(child,'First name').fill('Elena')
  await commit(staff,'people.welcomeHousehold','Link household & complete')
  await staff.locator('.family-profile').waitFor()
  const family = await state()
  assert.equal(family.people.length,301)
  assert.equal(family.people.at(-1).firstName,'Elena')
  assert.equal(family.submissions.find(row => row.id === 'sub0001').status,'completed')

  // Reassignment can remove a reviewer entirely. Do not keep a private local
  // draft or offer a retry against the old role projection in that case.
  const assigned = (await post('parishioner','workflows.submit',{
    formId:'form-volunteer', personId:'p009',
    data:{ministryId:'m001',availability:'Fictional evenings only',consent:true},
  })).record.id
  await post('secretary','workflows.assign',{id:assigned,assigneeRole:'ministry_leader'})
  const leader = await actor('ministry_leader')
  await open(leader,assigned)
  await field(leader,'Reason visible to requester').fill('Draft from the previous reviewer')
  await post('secretary','workflows.assign',{id:assigned,assigneeRole:'secretary'})
  await commit(leader,'workflows.review','Record review decision',403)
  await leader.getByRole('heading',{name:'Request unavailable'}).waitFor()
  assert.doesNotMatch(await leader.locator('body').innerText(),/Fictional evenings only|Draft from the previous reviewer/)
  assert.equal(await leader.locator('.iq-details').count(),0)

  const service = (await post('parishioner','orthodox.submitRequest',{
    type:'clergy_appointment', personId:'p009', requestedDate:'2026-11-25',
  })).record
  for (const [page, expected] of [[member,'Read'], [staff,'Unread']]) {
    await page.goto(base + '/orthodox/notifications')
    const row = page.getByRole('row').filter({hasText:service.id})
    await row.getByRole('cell',{name:expected,exact:true}).waitFor()
  }
  assert.deepEqual(errors, [])
  console.log('PASS two-actor intake review, late correction, interrupted refresh, safe replay, closed drafts and household completion')
} finally {
  await browser?.close()
  await server?.close()
  await rm(tmp,{recursive:true,force:true})
}
