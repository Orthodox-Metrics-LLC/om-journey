// Fresh fictional parish only. Browser checks do not reach any delivery provider.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-communications-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.CHMS_COMMUNICATIONS_TEST_PORT || 5262)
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
  const desk = page.locator('.communications-desk')
  const button = (name, area = desk) => area.getByRole('button', { name, exact: true })
  const field = label => desk.getByLabel(new RegExp('^' + label.replaceAll('(', '\\(').replaceAll(')', '\\)') + '(?: \\*)?$'))
  const role = page.getByLabel('ChMS role preview')
  const snapshot = async () => {
    const response = await fetch(base + '/api/chms/state', { headers: { 'X-OM-Demo-Role': 'administrator' } })
    assert.equal(response.status, 200)
    return (await response.json()).state.collections
  }
  const asRole = async value => {
    const ready = page.waitForResponse(res => res.url().endsWith('/api/chms/state') && res.request().headers()['x-om-demo-role'] === value)
    await role.selectOption(value)
    await ready
    // Role changes return to the parish home. Deep links must recheck access.
    await page.goto(base + '/communications/compose')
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
  const preview = () => commit('communications.preview', button('Preview eligible audience'))
  const review = () => button('Confirm SIMULATED send')
  const title = 'Fictional choir notice'
  await page.goto(base + '/communications/campaigns')
  const scheduled = desk.getByRole('row').filter({ hasText: 'Upcoming parish bulletin' })
  await scheduled.waitFor()
  assert.match(await scheduled.innerText(), /Nov 5, 2026.*10:00\s*AM/)
  await button('Compose').click()
  await field('Title').fill(title)
  await field('Message body').fill('Choir rehearsal reminder.')
  await field('Channel').selectOption('ministry_announcement')
  await field('Audience').selectOption('ministry')
  await field('Audience reference').selectOption('m001')
  const choir = await preview()
  assert.ok(choir.eligibleCount > 0)
  await desk.locator('.cd-checked').waitFor()
  assert.equal(await review().count(), 0)
  const before = (await snapshot()).deliveries.length
  const draft = await commit('communications.compose', button('Save draft (no send)'))
  assert.equal(draft.record.status, 'draft')
  assert.equal((await snapshot()).deliveries.length, before)
  const sent = await commit('communications.send', review())
  assert.equal(sent.deliveredCount, choir.eligibleCount)
  assert.equal(sent.record.excludedCount, choir.excludedCount)
  assert.ok((await snapshot()).deliveries.every(row => row.mode === 'SIMULATED'))
  await button('View delivery history').click()
  await button('All messages').waitFor()
  const download = page.waitForEvent('download')
  await button('Export visible history CSV').click()
  const csv = await readFile(await (await download).path(), 'utf8')
  assert.ok(csv.includes(draft.record.id) && !csv.includes('msg002'))

  await page.setViewportSize({width:320,height:810})
  await page.getByRole('button', { name: 'Switch to dark mode' }).click()
  await fits()
  await button('New bulletin').click()
  await field('Title').fill('This weekend at the parish')
  assert.equal(await field('Channel').inputValue(), 'bulletin')
  await desk.getByText('Add a public calendar date', { exact:true }).click()
  const events = (await snapshot()).events
  const available = await field('Published public event').locator('option').evaluateAll(options => options.map(option => option.value).filter(Boolean))
  assert.ok(available.length)
  assert.ok(available.every(id => events.some(row => row.id === id && row.status === 'published' && row.visibility === 'public')))
  await field('Published public event').selectOption(available[0])
  await button('Add to message').click()
  const content = await field('Message body').inputValue()
  assert.ok(content.includes(events.find(row => row.id === available[0]).title))
  await desk.getByText('Public parish post.', {exact:true}).waitFor()
  await fits()
  await button('Phone preview').click()
  await desk.getByRole('article', { name:'Message preview' }).getByText(content, { exact:true }).waitFor()
  await fits()
  await button('Back to writing').click()
  let guard = ''
  page.once('dialog', async prompt => { guard = prompt.message(); await prompt.dismiss() })
  await button('Templates').click()
  assert.match(guard, /unsaved communication/)
  assert.equal(await field('Message body').inputValue(), content)
  await field('Scheduled time (optional)').fill('2026-11-05T10:00')
  const future = await commit('communications.compose', button('Save SIMULATED scheduled message'))
  assert.equal(future.record.sendAt, '2026-11-05T15:00:00.000Z')
  assert.ok(await review().isDisabled())
  await fits()
  await button('Reuse message').click()
  assert.equal(await field('Scheduled time (optional)').inputValue(), '')
  assert.equal(await field('Message body').inputValue(), content)
  await field('Channel').selectOption('newsletter')
  const email = await preview()
  assert.ok(email.eligibleCount > 0 && email.excludedCount > 0)
  assert.equal(email.eligibleCount + email.excludedCount, email.candidateCount)
  await field('Channel').selectOption('sms')
  assert.equal(await desk.locator('.cd-checked').count(), 0)
  await field('Audience').selectOption('person')
  await field('Audience reference').selectOption('p009')
  await field('Find by name').fill('p249')
  assert.equal(await field('Audience reference').inputValue(), '')
  assert.ok(await button('Preview eligible audience').isDisabled())
  await field('Audience reference').selectOption('p249')
  const child = await preview()
  assert.equal(child.eligibleCount, 0)
  assert.equal(child.excludedCount, 1)

  // Save on the server and simulate a lost response. The retry must use the same command ID.
  const path = '**/api/chms/command'
  const keys = []
  await page.route(path, async route => {
    keys.push(route.request().postDataJSON().commandId)
    if (keys.length === 1) {
      await route.fetch()
      return route.fulfill({ status:503, json:{ error:'Response interrupted. Please retry.' } })
    }
    await route.continue()
  })
  const save = button('Save draft (no send)')
  const count = (await snapshot()).messages.length
  await save.click()
  await desk.getByText('Response interrupted. Please retry.').waitFor()
  await commit('communications.compose', save)
  await page.unroute(path)
  assert.equal(keys.length, 2)
  assert.equal(keys[0], keys[1])
  assert.equal((await snapshot()).messages.length, count + 1)
  assert.ok(await review().isDisabled())
  await button('Cancel unsent').click()
  await commit('communications.cancel', button('Confirm cancellation'))

  await desk.getByRole('button',{name:/^Campaigns & queue/}).click()
  await button('Review due queue').click()
  await fits()
  const due = await commit('communications.deliverDue', button('Process due queue — SIMULATED'))
  assert.deepEqual(due.ids, ['msg003'])
  assert.equal((await snapshot()).messages.find(row => row.id === future.record.id).status, 'scheduled')
  await button('Templates').click()
  await field('Template name').fill('Fictional welcome')
  await field('Default title').fill('Welcome to the choir')
  await field('Template body').fill('Join us after worship.')
  await commit('communications.saveTemplate', button('Save template (no send)'))
  const template = desk.locator('details').filter({ hasText:'Fictional welcome' })
  await template.locator('summary').click()
  await fits()
  await button('Use in compose', template).click()
  assert.equal(await field('Title').inputValue(), 'Welcome to the choir')
  await asRole('ministry_leader')
  await field('Audience').waitFor()
  const choices = await field('Audience').locator('option').evaluateAll(options => options.map(item => item.value))
  assert.ok(choices.every(value => ['ministry','person'].includes(value)))
  assert.equal(await field('Audience reference').inputValue(), 'm001')
  await asRole('parishioner')
  await field('Search inbox').waitFor()
  assert.equal(await button('Compose').count(),0)
  assert.equal(await button('Templates').count(),0)
  await desk.getByText(title,{exact:true}).waitFor()
  await fits()
  const notice = desk.locator('details').filter({ hasText:title })
  await notice.locator('summary').click()
  await commit('communications.markRead', button('Mark message read', notice))
  await button('Consent & preferences').click()
  await field('Consent to parish SMS').selectOption('true')
  await commit('people.preferences', button('Save communication consent'))
  await fits()
  assert.deepEqual(errors,[])
  console.log('Communications desk passed: scoped audiences, bulletin, timezone, queue, retry, history, preferences and simulation only.')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{ recursive:true, force:true })
}
