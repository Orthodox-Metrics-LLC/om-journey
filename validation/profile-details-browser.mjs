// Local fictional profiles only. No clipboard access, mail, calls or messages.
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { tsImport } from 'tsx/esm/api'
import { createServer } from 'vite'

const { createState } = await tsImport('../src/chms/core.ts', import.meta.url)
const { CHMS_MODULES } = await tsImport('../src/chms/registry.ts', import.meta.url)
const state = createState(CHMS_MODULES)
const person = id => state.collections.people.find(row => row.id === id)
const email = 'alexandra.konstantinopoulou.family@example.invalid'
person('p004').email = email
// Presence of a contact on an office file does not authorize shortcuts.
for (const id of ['p043', 'p283', 'p006', 'p007']) {
  Object.assign(person(id), { email: id + '@example.invalid', phone: '202-555-0111', emailConsent: true, smsConsent: true })
}
person('p006').birthDate = ''
Object.assign(person('p007'), { emailConsent: false, smsConsent: false })

const runtime = await mkdtemp(join(tmpdir(), 'journey-profile-details-'))
const port = Number(process.env.OM_PROFILE_DETAILS_PORT || 5319)
const base = 'http://127.0.0.1:' + port
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
let server, browser
try {
  await writeFile(process.env.OM_CHMS_STORAGE_PATH, JSON.stringify(state))
  server = await createServer({ cacheDir: join(runtime, 'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 1350, height: 890 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(18000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => {
    const request = route.request()
    if (new URL(request.url()).origin !== base) return route.abort()
    if (request.url().endsWith('/api/chms/command') && request.postDataJSON()?.action !== 'operations.syncCatalog') {
      errors.push('A profile action attempted a command')
      return route.abort()
    }
    return route.continue()
  })
  await page.addInitScript(() => {
    window.copies = []
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => {
      if (window.deny) throw new Error('Clipboard disabled')
      window.copies.push(text)
    } } })
  })
  const profile = page.locator('.family-profile')
  const other = profile.getByRole('group', { name: 'Other household members' })
  const contacts = profile.getByRole('group', { name: 'Contact shortcuts' })
  const button = name => page.getByRole('button', { name, exact: true })
  const show = async id => {
    await page.goto(base + '/people/' + id)
    await profile.getByRole('heading', { level: 1 }).waitFor()
  }
  const role = async value => {
    const ready = page.waitForResponse(res => res.url().endsWith('/api/chms/state') && res.request().headers()['x-om-demo-role'] === value)
    await page.getByLabel('ChMS role preview').selectOption(value)
    await ready
  }
  const fits = async () => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Page must fit')
    const overflow = await page.locator('.family-contact-item, .family-links a, .family-members .chms-table-scroll').evaluateAll(list =>
      list.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className))
    assert.deepEqual(overflow, [])
  }

  await show('p043')
  assert.equal(await contacts.count(), 0)
  const adult = /Anna Cedar043.*Born 1981/
  const child = /Anna Cedar043.*Child of Nicholas · Born 2015/
  assert.equal(await other.getByRole('link', { name: adult }).getAttribute('href'), '/people/p163')
  assert.equal(await other.getByRole('link', { name: child }).getAttribute('href'), '/people/p283')
  await other.getByRole('link', { name: adult }).press('Enter')
  await page.waitForURL(base + '/people/p163')
  await profile.locator('#profile-identity').filter({ hasText: 'Born 1981' }).waitFor()
  assert.equal(await contacts.getByRole('button').count(), 1)
  await other.getByRole('link', { name: child }).click()
  await page.waitForURL(base + '/people/p283')
  await profile.locator('#profile-identity').filter({ hasText: 'Born 2015' }).waitFor()
  assert.equal(await contacts.count(), 0)

  await page.setViewportSize({ width: 320, height: 680 })
  await show('p043')
  await fits()
  await button('Family').click()
  const members = profile.getByRole('region', { name: 'Household members table' })
  await members.getByRole('link', { name: child }).waitFor()
  assert.equal(await members.getByRole('link', { name: adult }).count(), 1)
  const relationships = profile.getByRole('region', { name: 'Relationships table' })
  assert.match(await relationships.innerText(), adult)
  assert.match(await relationships.innerText(), child)
  await fits()
  await members.getByRole('link', { name: child }).click()
  await page.waitForURL(base + '/people/p283')
  await button('Close profile').click()
  await button('Households').click()
  await page.getByLabel('Find a household').fill('Cedar043')
  await button('Anna Cedar043 · Child of Nicholas · Born 2015').waitFor()
  await button('Anna Cedar043 · Born 1981').click()
  await page.waitForURL(base + '/people/p163')
  await fits()

  await show('p004')
  await contacts.waitFor()
  await fits()
  assert.equal(await profile.locator('a[href^="tel:"], a[href^="sms:"], a[href^="mailto:"]').count(), 0)
  const emailButton = button(/^Cop(y|ied) email$/)
  const phoneButton = button(/^Cop(y|ied) phone$/)
  for (const control of [emailButton, phoneButton]) {
    const box = await control.boundingBox()
    assert.ok(box.height >= 44 && box.width >= 44)
    assert.ok(box.y + box.height <= 680, 'Contact should be in reach without scrolling')
  }
  await emailButton.press('Enter')
  await contacts.getByText('Email copied.').waitFor({ state: 'attached' })
  assert.ok(await emailButton.evaluate(node => node === document.activeElement))
  await page.keyboard.press('Tab')
  assert.ok(await phoneButton.evaluate(node => node === document.activeElement))
  await page.keyboard.press('Space')
  await contacts.getByText('Phone copied.').waitFor({ state: 'attached' })
  assert.deepEqual(await page.evaluate(() => window.copies), [email, person('p004').phone])
  await page.evaluate(() => { window.deny = true })
  await phoneButton.click()
  await contacts.getByText('Phone selected. Use Copy on your device.').waitFor()
  assert.equal(await page.evaluate(() => window.getSelection().toString()), person('p004').phone)
  assert.equal(await page.evaluate(() => window.copies.length), 2)
  await fits()
  await button('Switch to dark mode').click()
  await emailButton.click()
  await contacts.getByText('Email selected. Use Copy on your device.').waitFor()
  assert.equal(await page.evaluate(() => window.getSelection().toString()), email)
  await fits()

  for (const id of ['p006', 'p007']) {
    await show(id)
    assert.equal(await contacts.count(), 0)
  }
  await show('p003')
  await contacts.waitFor()
  await role('parishioner')
  await show('p003')
  await profile.getByText(person('p003').email).waitFor()
  assert.equal(await contacts.count(), 0)
  assert.equal(await other.count(), 0)
  assert.doesNotMatch(await profile.innerText(), /Born |1991|2015|p123|p243/)
  await show('p009')
  await emailButton.waitFor()
  assert.equal(await phoneButton.count(), 0)
  assert.equal(await other.getByRole('link', { name: /Born 1972/ }).count(), 1)
  assert.equal(await other.getByRole('link', { name: /Born 2013/ }).count(), 1)
  await fits()
  await role('treasurer')
  await show('p003')
  assert.equal(await contacts.count(), 0)
  assert.equal(await other.count(), 0)
  assert.deepEqual(errors, [])
  console.log('PASS same-name household links, profile hints, consent-aware copy, fallback selection, scoped roles and phone layouts')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime, { recursive: true, force: true })
}
