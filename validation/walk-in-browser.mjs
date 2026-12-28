// Start a private demo instance. The computer and parish intentionally use different clocks.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-walk-in-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
let server, browser
try {
  const port = Number(process.env.CHMS_WALK_IN_TEST_PORT || 5288)
  server = await createServer({ cacheDir: join(runtime,"vite"), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 390, height: 850 }, reducedMotion: 'reduce', timezoneId: 'America/Los_Angeles' })
  await page.context().route('**/*',route => route.request().url().startsWith('http://127.0.0.1:' + port + '/') ? route.continue() : route.abort())
  page.setDefaultTimeout(20000)
  const errors = []
  const prompts = []
  let leave = false
  page.on('dialog',async dialog => {
    prompts.push(dialog.message())
    if (leave) await dialog.accept()
    else await dialog.dismiss()
  })
  page.on('pageerror', error => errors.push(error.message))
  const open = route => page.goto('http://127.0.0.1:' + port + route)
  const button = name => page.getByRole('button', { name, exact: true })
  const chooseRole = async role => {
    const ready = page.waitForResponse(res => res.url().endsWith('/api/chms/state') && res.request().headers()['x-om-demo-role'] === role)
    await page.getByLabel('ChMS role preview').selectOption(role)
    await ready
  }
  const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const { createState } = await server.ssrLoadModule('/src/chms/core.ts')
  const { CHMS_MODULES } = await server.ssrLoadModule('/src/chms/registry.ts')
  const data = createState(CHMS_MODULES)
  // Two seats left for the first family. The second must go to the waitlist.
  data.collections.events.find(e => e.id === 'e010').capacity = 8
  await writeFile(process.env.OM_CHMS_STORAGE_PATH, JSON.stringify(data))
  const saved = async () => JSON.parse(await readFile(process.env.OM_CHMS_STORAGE_PATH, 'utf8')).collections
  const field = (name, owner = page) => owner.getByLabel(new RegExp('^' + name + '(?: \\*)?$'))
  const lookup = page.getByLabel('Find a guest or family')
  const picked = page.locator('.ev-selected')
  const visibleParty = async () => {
    await page.locator('.ev-selected:focus').waitFor()
    const box = await picked.boundingBox()
    assert.ok(box.y >= 72 && box.y + box.height <= page.viewportSize().height, 'Review the party below the toolbar without scrolling')
  }
  const next = button('Register walk-in')
  const visitor = button('Welcome a new family')
  const desk = '/events/e010/check-in'
  await open(desk)
  await chooseRole('secretary')
  await open(desk)
  await button('Switch to dark mode').click()
  await next.click()
  await lookup.fill('Alder001')
  await page.getByRole('button', {name:/Alexis.*View booking/}).click()
  await picked.getByRole('button', {name:/^Check in 3 · Alexis/}).waitFor()
  await visibleParty()
  await next.click()
  await visitor.click()
  await field('First name').fill('Coralie')
  await field('Last name').fill('Willowtest')
  assert.equal(await page.getByLabel('Add a staff reminder').isChecked(), false)
  await button('Add child').click()
  const child = page.locator('.welcome-member')
  await field('First name', child).fill('Robin')
  await field('Birth date', child).fill('2018-08-10')
  await fits()
  await button('Save & choose attendees').click()
  const also = page.getByRole('checkbox', {name:'Robin Willowtest'})
  await also.waitFor()
  assert.equal(await also.isChecked(), false)
  assert.equal(await page.locator('.ev-picked strong').innerText(), 'Coralie Willowtest')
  assert.equal(new URL(page.url()).pathname, '/events/e010/arrival')
  assert.equal(await page.evaluate(() => JSON.stringify(history.state).includes('Willowtest')), false)
  const back = page.getByRole('link',{name:'← Welcome desk'})
  await back.click()
  assert.match(prompts[0],/Discard the walk-in choices/)
  assert.equal(await page.locator('.ev-picked strong').innerText(), 'Coralie Willowtest')
  await also.check()
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goBack()
  await page.waitForURL('**/events/e010/arrival')
  assert.equal(prompts.length,2)
  assert.ok(await also.isChecked())
  assert.ok(await page.evaluate(() => !window.dispatchEvent(new Event('beforeunload',{cancelable:true}))))
  await fits()
  const ids = []
  let release, received
  const held = new Promise(resolve => {release = resolve})
  const committed = new Promise(resolve => {received = resolve})
  await page.route('**/api/chms/command', async route => {
    const command = route.request().postDataJSON()
    if (command.action === 'events.register') {
      ids.push(command.commandId)
      if (ids.length === 1) {
        const response = await route.fetch()
        assert.equal(response.status(), 200)
        received()
        await held
        return route.abort('failed')
      }
    }
    return route.continue()
  })
  const confirm = button('Confirm registration')
  await confirm.click()
  let timeout
  try {
    await Promise.race([committed,new Promise((_,reject) => {
      timeout = setTimeout(() => reject(new Error('Missing in-flight walk-in registration')),20000)
    })])
    await back.click()
    assert.equal(new URL(page.url()).pathname,'/events/e010/arrival')
    assert.equal(prompts.length,2,'No discard option while saving')
  } finally { clearTimeout(timeout); release() }
  await page.locator('.ev-walkin').getByText(/Failed to fetch/).waitFor()
  assert.equal(await also.isChecked(), true)
  await back.click()
  assert.equal(prompts.length,3)
  assert.ok(await also.isChecked())
  await confirm.click()
  await picked.getByText('With Robin Willowtest').waitFor()
  await visibleParty()
  assert.equal(prompts.length,3,'Successful registration returns without a discard prompt')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  assert.ok(await picked.getByRole('button',{name:/^Check in \d+ · Coralie/}).evaluate(node => document.activeElement === node))
  assert.equal(new URL(page.url()).pathname, desk)
  assert.equal(ids.length, 2)
  assert.equal(ids[0], ids[1])
  const state = await saved()
  const contact = state.people.find(p => p.firstName === 'Coralie')
  const party = state.registrations.filter(r => r.personId === contact.id)
  assert.equal(party.length, 1)
  assert.equal(party[0].status, 'confirmed')
  assert.equal(party[0].count, 2)
  assert.ok(!state.attendance.some(row => row.registrationId === party[0].id))
  await fits()
  await picked.getByRole('button', {name:/^Check in 2 · Coralie/}).click()
  await button('Undo check-in').click()
  await page.getByRole('button', {name:/^Check in \d+ · Coralie/}).waitFor()
  assert.equal((await saved()).attendance.find(a => a.registrationId === party[0].id).status, 'reversed')
  await page.setViewportSize({width: 1280, height: 900})
  await next.click()
  await lookup.fill('p009')
  await page.getByRole('button', {name:/p009.*Choose/}).click()
  leave = true
  await page.goBack()
  await page.waitForURL('**' + desk)
  await next.waitFor()
  assert.equal(prompts.length,4)
  leave = false
  await next.click()
  assert.equal(await lookup.inputValue(),'')
  await lookup.fill('p009')
  await page.getByRole('button', {name:/p009.*Choose/}).click()
  await button('Join waitlist').click()
  await picked.getByText(/Waitlist only/).waitFor()
  await visibleParty()
  assert.equal(await picked.getByRole('button', {name:/Check in/}).count(), 0)
  assert.equal(await page.getByLabel('Guest status').inputValue(), 'waitlisted')
  await page.reload()
  await next.waitFor()
  assert.equal(await picked.count(), 0)
  await chooseRole('operations')
  await open(desk)
  await next.click()
  await page.getByLabel(/Primary attendee/).waitFor()
  assert.equal(await visitor.count(), 0)
  await open('/events/e010/welcome')
  await page.getByText(/This view is unavailable/).waitFor()
  assert.equal(await button('Add child').count(), 0)
  await chooseRole('parishioner')
  await open('/events/e010/arrival')
  await page.getByText(/This view is unavailable/).waitFor()
  assert.equal(await visitor.count(), 0)
  assert.equal(await lookup.count(), 0)
  assert.deepEqual(errors, [])
  console.log('PASS Walk-in from family welcome, existing booking, party selection, lost registration response, explicit arrival, undo, waitlist and role limits')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime, { recursive: true, force: true })
}
