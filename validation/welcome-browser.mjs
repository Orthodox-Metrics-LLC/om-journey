// Exercise a fresh fictional parish. No production contacts or notifications.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-welcome-browser-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
let server, browser
try {
  const port = Number(process.env.OM_WELCOME_TEST_PORT || 5198)
  const base = 'http://127.0.0.1:' + port
  server = await createServer({ server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce', timezoneId: 'America/New_York' })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const button = (name, owner = page) => owner.getByRole('button', { name, exact: true })
  const field = (name, owner = page) => owner.getByLabel(new RegExp('^' + name + '(?: \\*)?$'))
  const open = async route => {
    await page.goto(base + route)
    await page.getByLabel('ChMS role preview').waitFor()
  }
  const fitsScreen = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const snapshot = async () => {
    const response = await fetch(base + '/api/chms/state', { headers: { 'X-OM-Demo-Role': 'administrator' } })
    assert.equal(response.status, 200)
    return (await response.json()).state
  }

  await open('/people')
  await button('Register a family').click()
  await field('First name').fill('Alena')
  const roles = page.getByLabel('ChMS role preview')
  const currentRole = await roles.inputValue()
  let question = ''
  page.once('dialog', async dialog => { question = dialog.message(); await dialog.dismiss() })
  await roles.selectOption('parishioner')
  assert.match(question, /unsaved family registration/)
  assert.equal(await roles.inputValue(), currentRole)
  assert.equal(await field('First name').inputValue(), 'Alena')
  await field('Last name').fill('Petrova')
  await field('Email').fill('alena@fictional.invalid')
  await field('Phone').fill('202-555-0199')
  await fitsScreen()
  const review = page.getByRole('checkbox', { name: /I reviewed the matches/ })
  assert.ok(await button('Register family').isDisabled())
  await review.check()
  await button('Add child').click()
  const member = page.locator('fieldset.welcome-member')
  await field('First name', member).fill('Hannah')
  await field('Birth date', member).fill('2015-08-10')
  assert.equal(await field('Last name', member).inputValue(), 'Petrova')
  assert.ok(!(await review.isChecked()))
  await review.check()
  await button('Today').click()
  await button('Register family').click()
  await button('Family').waitFor()
  assert.equal((await snapshot()).collections.people.length, 302)

  await button('Reschedule or reassign').click()
  await button('In a week').click()
  await field('Assigned to').selectOption('priest')
  await button('Save follow-up').click()
  await page.getByText(/Priest · Wed, Nov 11/).waitFor()
  await button('Mark done').click()
  await button('Reopen').waitFor()
  await open('/people/follow-ups')
  await button('Completed · 1').click()
  await button('Reopen').click()
  await button('Open · 1').click()
  await button('Mark done').waitFor()

  await open('/people/welcome')
  await field('First name').fill('Alena')
  await field('Last name').fill('Petrova')
  await button('Use household').click()
  await button('Add relative').click()
  await field('First name', member).fill('Ivan')
  await button('Update household').click()
  await button('Family').waitFor()
  assert.equal((await snapshot()).collections.people.length, 303)
  assert.equal((await snapshot()).collections.households.length, 121)

  await open('/forms/sub0001')
  await field('Reason visible to requester').fill('Registration checked')
  await button('Record review decision').click()
  await page.getByRole('link', { name: /Review this household/ }).click()
  await field('Completion notes').fill('Welcome to our parish')
  await button('Link household & complete').click()
  await button('Family').waitFor()
  const registration = (await snapshot()).collections.submissions.find(row => row.id === 'sub0001')
  assert.equal(registration.relatedRecordId, 'p009')
  assert.equal(registration.status, 'completed')

  await page.setViewportSize({ width: 390, height: 844 })
  await open('/people/welcome')
  await fitsScreen()
  await button('Switch to dark mode').click()
  await fitsScreen()
  await open('/people')
  await page.getByLabel('Search name, contact, ecclesiastical name or permitted custom field').fill('alena')
  await fitsScreen()
  await button('Alena Petrova').click()
  await button('Family').waitFor()
  await fitsScreen()
  const changed = page.waitForResponse(response => response.url().endsWith('/api/chms/state') && response.request().headers()['x-om-demo-role'] === 'parishioner')
  await page.getByLabel('ChMS role preview').selectOption('parishioner')
  await changed
  await open('/people/welcome')
  await page.getByText(/Family registration is available to parish staff/).waitFor()
  assert.equal(await button('Register family').count(), 0)
  assert.deepEqual(errors, [])
  console.log('PASS Duplicate review, family intake, existing households, staff follow-ups, request closure, mobile and role privacy')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime, { recursive: true, force: true })
}
