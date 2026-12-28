// The parish and browser run on localhost. Only the fictional state lives in the temporary directory.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-intake-registration-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'parish.json')
const port = Number(process.env.CHMS_INTAKE_REGISTRATION_TEST_PORT || 5397)
const base = 'http://127.0.0.1:'+port
let server,browser
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const page = await browser.newPage({viewport:{width:320,height:680},reducedMotion:'reduce',serviceWorkers:'block'})
  page.setDefaultTimeout(20000)
  await page.route('**/*',route => route.request().url().startsWith(base+'/') ? route.continue() : route.abort())
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('omj-chms-demo-role')) sessionStorage.setItem('omj-chms-demo-role','parishioner')
  })
  const errors = []
  page.on('pageerror',reason => errors.push(reason.message))
  const field = name => page.getByLabel(new RegExp('^'+name))
  const button = name => page.getByRole('button',{name,exact:true})
  const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  const office = async path => {
    await page.evaluate(() => sessionStorage.setItem('omj-chms-demo-role','secretary'))
    await page.goto(base+path)
  }
  let seq = 0
  const command = async (action,payload,role='secretary') => {
    const response = await page.request.post(base+'/api/chms/command',{headers:{'X-OM-Demo-Role':role},
      data:{action,commandId:'intake-test-'+(++seq),payload}})
    const data = await response.json()
    assert.equal(response.status(),200,data.error)
    return data.result.record
  }
  const approved = async (eventId,attendees) => {
    const { id } = await command('workflows.submit',{formId:'form-event-registration',personId:'p010',
      expectedHouseholdId:'h010',data:{eventId,attendees,consent:true}})
    await command('workflows.review',{id,decision:'approve',reason:'Check the attendees with the family.',expectedHistoryLength:1})
    return id
  }
  const click = async (action,control,status=200) => {
    const waiting = page.waitForResponse(res => res.url().endsWith('/api/chms/command') && res.request().postDataJSON().action === action)
    await control.click()
    const response = await waiting
    const data = await response.json()
    assert.equal(response.status(),status,data.error)
    return data.result?.record
  }
  await page.goto(base+'/events/e014/register')
  await page.getByText(/This booking covers one date only/).waitFor()
  await page.locator('.ev-registration-form').getByRole('link',{name:'Parish forms'}).click()
  await field('Parish form').selectOption('form-sunday-school')
  assert.equal(await field('Parish form').locator('option:checked').innerText(),'Sunday school year')
  const child = field('Child attending')
  assert.equal(await child.inputValue(),'')
  assert.equal(await field('Emergency contact').count(),0)
  await page.getByText(/Choose the child for the school year/).waitFor()
  await child.selectOption('p249')
  await field('School year').fill('2026–2027')
  page.once('dialog',dialog => dialog.dismiss())
  await field('Parish form').selectOption('form-event-registration')
  assert.equal(await child.inputValue(),'p249')
  assert.equal(await field('School year').inputValue(),'2026–2027')
  page.once('dialog',dialog => dialog.accept())
  await field('Parish form').selectOption('form-event-registration')
  await page.getByText(/reserves no seats/).waitFor()
  await page.getByRole('link',{name:'Find events →'}).waitFor()
  assert.equal(await field('Family applicant for this form').inputValue(),'p009')
  await fits()

  const id = await approved('e014',2)
  await office('/forms/'+id)
  const register = button('Register selected attendees')
  const party = page.locator('.iq-party')
  const guest = party.getByRole('checkbox',{name:/p250/})
  assert.ok(await register.isDisabled())
  assert.equal(await party.getByRole('checkbox').count(),2)
  assert.equal(await party.getByRole('checkbox',{checked:true}).count(),0)
  await guest.focus()
  await page.keyboard.press('Space')
  assert.ok(await guest.isChecked())
  assert.match(await party.getByRole('status').innerText(),/2 of 2 selected/)
  assert.ok(await party.getByRole('checkbox',{name:/p130/}).isDisabled())
  await fits()
  await field('Completion notes').fill('Confirmed the two names with the family.')
  let warning = ''
  page.once('dialog',dialog => { warning = dialog.message(); return dialog.dismiss() })
  await button('Complete intake workflow').click()
  assert.match(warning,/without registering the selected attendees/)
  await command('workflows.note',{id,visibility:'staff',notes:'Please verify names.'},'priest')
  await click('events.register',register,409)
  await button('I’ve reviewed the updates').waitFor()
  assert.ok(await register.isDisabled())
  await button('I’ve reviewed the updates').click()
  assert.ok(await guest.isChecked())

  // A missing response must retry exactly the same group and command ID.
  const attempts = []
  await page.route('**/api/chms/command',async route => {
    const body = route.request().postDataJSON()
    if (body.action !== 'events.register') return route.continue()
    attempts.push(body)
    if (attempts.length > 1) return route.continue()
    const response = await route.fetch()
    assert.equal(response.status(),200)
    return route.abort('failed')
  })
  await register.click()
  await page.getByText(/Failed to fetch/).first().waitFor()
  assert.ok(await guest.isChecked())
  const result = await click('events.register',register)
  assert.deepEqual(attempts[0],attempts[1])
  assert.deepEqual(result.participantIds,['p010','p250'])
  assert.equal(attempts[0].payload.expectedHistoryLength,3)
  await page.waitForFunction(() => document.activeElement?.textContent?.startsWith('Booking confirmed · '))
  assert.equal(await field('Related registrations record').inputValue(),result.id)
  await party.getByText(/p250/).waitFor()
  assert.doesNotMatch(await party.innerText(),/p130/)
  await fits()
  await click('workflows.complete',button('Complete intake workflow'))
  await page.getByText(/Linked record ·/).waitFor()

  await page.setViewportSize({width:1280,height:800})
  await button('Switch to dark mode').click()
  await office('/forms/new')
  await page.getByLabel('Form',{exact:true}).selectOption('form-sunday-school')
  assert.equal(await child.inputValue(),'')
  assert.equal(await field('Class level').count(),0)
  await office('/forms/'+await approved('e013',1))
  assert.equal(await party.getByRole('checkbox').count(),0)
  const single = await click('events.register',button('Register this attendee'))
  assert.deepEqual(single.participantIds,['p010'])
  await field('Completion notes').fill('Booked the named attendee.')
  await click('workflows.complete',button('Complete intake workflow'))
  await page.getByText(/Linked record ·/).waitFor()

  await command('events.register',{eventId:'e018',personId:'p130'})
  await office('/forms/'+await approved('e018',2))
  assert.ok(await party.getByRole('checkbox',{name:/p130.*Already registered/}).isDisabled())
  assert.ok(await guest.isEnabled())
  assert.ok(await register.isDisabled())
  await fits()
  assert.deepEqual(errors,[])
  console.log('PASS School-year choice, named group approval, review changes, safe retry, single applicant, prior booking, mobile and desktop.')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
