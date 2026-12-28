// Exercise only an isolated fictional parish and temporary browser profile.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-intake-privacy-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.CHMS_INTAKE_PRIVACY_TEST_PORT || 5279)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({ cacheDir: join(runtime,'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', timezoneId: 'America/Los_Angeles' })
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const button = name => page.getByRole('button', { name, exact: true })
  const heading = name => page.getByRole('heading', {name, exact:true})
  const link = name => page.getByRole('link', {name})
  const field = name => page.getByLabel(new RegExp('^'+name+'(?: \\*)?$'))
  const fits = async () => {
    await page.evaluate(() => document.fonts.ready)
    const size = await page.evaluate(() => [document.documentElement.scrollWidth,window.innerWidth])
    assert.ok(size[0] <= size[1],page.url() + ' is ' + size[0] + 'px wide at ' + size[1] + 'px')
  }
  const command = async (name,element) => {
    const posted = page.waitForResponse(res => res.url().endsWith('/api/chms/command') && res.request().postDataJSON().action === name)
    await element.click()
    const response = await posted
    assert.equal(response.status(),200,(await response.json()).error)
    return (await response.json()).result
  }
  const download = async element => {
    const file = page.waitForEvent('download')
    await element.click()
    return readFile(await (await file).path(),'utf8')
  }
  const role = page.getByLabel('ChMS role preview')
  const changeRole = async (name, path) => {
    const ready = page.waitForResponse(res => res.url().endsWith('/api/chms/state') && res.request().headers()['x-om-demo-role'] === name)
    await role.selectOption(name)
    await ready
    await page.goto(base + path)
    assert.equal(await role.inputValue(),name)
  }
  const desk = page.locator('.intake-desk')
  const marker = 'DEMO-PRIVATE-'
  const contact = marker + 'CONTACT'
  const needs = marker + 'ACCESS'
  const checkClean = text => assert.ok(!text.includes(marker),'Private answer on ' + page.url())
  const printCheck = async () => {
    await page.emulateMedia({media:'print'})
    checkClean(await page.locator('body').innerText())
    assert.ok(!await page.getByText(contact,{exact:true}).isVisible())
    await page.emulateMedia({media:'screen'})
  }
  const openDetails = async () => {
    await desk.locator('.iq-care summary').waitFor()
    const answer = desk.getByText(contact,{exact:true})
    assert.equal(await answer.isVisible(),false)
    await desk.locator('.iq-care summary').focus()
    await page.keyboard.press('Enter')
    await answer.waitFor()
    await desk.getByText(needs,{exact:true}).waitFor()
    await fits()
    await printCheck()
  }
  await page.goto(base + '/parish')
  await changeRole('parishioner','/my-parish/requests/forms')
  await field('Parish form').selectOption('form-sunday-school')
  assert.equal(await field('Child attending').inputValue(),'')
  await field('Child attending').selectOption('p249')
  await field('Sunday school ministry').selectOption('m005')
  await field('Class level').selectOption('Elementary')
  await field('School year').fill('2026-2027')
  await field('Emergency contact').fill(contact)
  await field('Allergies or access needs').fill(needs)
  await field('I am the parent / guardian and consent to registration').selectOption('true')
  await page.emulateMedia({media:'print'})
  assert.ok(!await field('Emergency contact').isVisible())
  await page.emulateMedia({media:'screen'})
  await fits()
  const {record} = await command('workflows.submit',button('Submit form for parish review'))
  const path = '/forms/' + record.id
  await link(/View my request/).click()
  await openDetails()
  assert.ok(page.url().endsWith(path))
  await button('Switch to dark mode').click()
  await page.setViewportSize({width:320,height:810})
  await changeRole('secretary',path)
  await openDetails()
  assert.equal(await field('Assign staff role').locator('option[value="operations"]').count(),0)
  const staff = marker+'STAFF'
  const reply = marker+'REVIEW'
  await field('Follow-up note').fill(staff)
  await command('workflows.note',button('Add persistent note'))
  await desk.getByText(staff).waitFor()
  await field('Reason visible to requester').fill(reply)
  await command('workflows.review',button('Record review decision'))
  await desk.locator('.iq-result').getByText(reply).waitFor()
  await printCheck()
  await button('Back to request queue').click()
  await field('Search requests').fill(record.id)
  const csv = await download(button('Export visible queue'))
  checkClean(csv)
  assert.match(csv,/Private details withheld/)
  assert.doesNotMatch(csv,/p249|p009/)
  assert.ok(csv.includes(record.id))
  await changeRole('parishioner','/my-parish/requests')
  await page.getByText('Open this request to see its private update.').waitFor()
  checkClean(await page.locator('body').innerText())
  await page.locator('.mr-submission').filter({hasText:'Sunday school registration'}).getByRole('link').click()
  await desk.locator('.iq-result').getByText(reply).waitFor()
  assert.ok(!(await desk.textContent()).includes(staff))
  await printCheck()
  await page.setViewportSize({width:1280,height:920})
  for (const reviewer of ['operations','council','treasurer','ministry_leader','maintenance']) {
    await changeRole(reviewer,path)
    await heading('Request unavailable').waitFor()
    checkClean(await page.locator('body').textContent())
    await button('Back to request queue').click()
    await field('Search requests').waitFor()
    const file = await download(button('Export visible queue'))
    checkClean(file)
    assert.ok(!file.includes(record.id))
  }
  // General event coordination remains usable without disclosing the
  // registration's optional accessibility answer to the operations team.
  await changeRole('parishioner','/my-parish/requests/forms')
  await field('Parish form').selectOption('form-event-registration')
  await field('Family applicant for this form').selectOption('p009')
  await field('Parish event').selectOption('e001')
  await field('People attending').fill('2')
  await field('Access needs').fill(needs)
  await field('I consent to registration follow-up').selectOption('true')
  const event = await command('workflows.submit',button('Submit form for parish review'))
  const registration = '/forms/' + event.record.id
  await changeRole('operations',registration)
  await desk.getByText(/Private care details are restricted/).waitFor()
  await desk.getByText('People attending',{exact:true}).waitFor()
  assert.equal(await desk.locator('.iq-care').count(),0)
  checkClean(await page.locator('body').textContent())
  await changeRole('secretary',registration)
  await desk.locator('.iq-care summary').click()
  await desk.getByText(needs,{exact:true}).waitFor()
  await printCheck()
  assert.deepEqual(errors,[])
  console.log('Intake privacy passed for mobile form entry, intentional disclosure, print, private notes, role changes, deep links and CSV downloads.')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
