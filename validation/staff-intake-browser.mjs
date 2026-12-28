// Exercise only an isolated fictional parish and temporary browser profile.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-staff-intake-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.OM_STAFF_INTAKE_TEST_PORT || 5394)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({ cacheDir:join(runtime,'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 320, height: 740 }, reducedMotion: 'reduce', timezoneId: 'America/Los_Angeles' })
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const button = name => page.getByRole('button', { name, exact: true })
  const heading = name => page.getByRole('heading', {name, exact:true})
  const field = name => page.getByLabel(new RegExp('^'+name+'(?: \\*)?$'))
  const fits = async () => {
    await page.evaluate(() => document.fonts.ready)
    const size = await page.evaluate(() => [document.documentElement.scrollWidth,window.innerWidth])
    assert.ok(size[0] <= size[1],page.url() + ' is ' + size[0] + 'px wide at ' + size[1] + 'px')
  }
  const command = async (action,control) => {
    const post = page.waitForResponse(res => res.url().endsWith('/api/chms/command') && res.request().postDataJSON().action === action)
    await control.click()
    const response = await post
    const {result,error} = await response.json()
    assert.equal(response.status(),200,error)
    return result.record
  }
  const veto = async (target,word) => {
    let message = ''
    page.once('dialog',async dialog => {message=dialog.message(); await dialog.dismiss()})
    await target.click()
    assert.match(message,word)
  }
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('omj-chms-demo-role')) sessionStorage.setItem('omj-chms-demo-role','secretary')
  })
  await page.goto(base+'/orthodox/submit')
  const intake = page.locator('.staff-request')
  await intake.waitFor()
  assert.equal(await field('Parish applicant').inputValue(),'')
  assert.equal(await field('Requested date').inputValue(),'')
  assert.equal(await field('Notes for the household and office').isDisabled(),true)
  await fits()
  const select = async id => {
    await field('Find the applicant').fill(id)
    await field('Parish applicant').selectOption(id)
    await intake.locator('.staff-audience').waitFor()
  }
  await select('p003')
  await field('Request type').selectOption('memorial')
  const names = field('Names to remember')
  const notes = field('Notes for the household and office')
  await names.fill('Fictional name for a different family')
  await notes.fill('A private detail from a different household')
  await veto(button('Change applicant'),/another household/)
  assert.match(await notes.inputValue(),/different household/)
  page.once('dialog',dialog => dialog.accept())
  await button('Change applicant').click()
  await select('p009')
  assert.equal(await names.inputValue(),'')
  assert.equal(await notes.inputValue(),'')
  await intake.getByText('Peter Iris009',{exact:true}).waitFor()
  await field('Requested date').fill('2026-12-01')
  await names.fill('Fictional Eleni, Fictional Anna, Fictional Eleni')
  const detail = 'Fictional names approved for the household.'
  await notes.fill(detail)
  await veto(button('All requests'),/unsaved parish request/)
  await button('Review request').click()
  await intake.locator('h3').waitFor()
  await intake.getByText('Fictional Eleni, Fictional Anna',{exact:true}).waitFor()
  await fits()
  await button('Edit request').click()
  assert.equal(await notes.inputValue(),detail)
  await button('Review request').click()
  const row = await command('orthodox.submitRequest',button('Submit request for review'))
  assert.equal(row.personId,'p009')
  assert.equal(row.notes,detail)
  assert.deepEqual(row.names,['Fictional Eleni','Fictional Anna'])
  await page.waitForURL(base+'/orthodox/'+row.id)
  await page.getByLabel('ChMS role preview').selectOption('parishioner')
  await page.waitForURL(base+'/parish')
  await page.goto(base+'/my-parish/requests/family/'+row.id)
  const request = page.locator('.mr-family[open]')
  await request.getByText('Request details',{exact:true}).waitFor()
  assert.match(await request.innerText(),/approved for the household/)
  assert.doesNotMatch(await page.locator('body').innerText(),/different household|different family/)
  await button('Switch to dark mode').click()
  await request.getByRole('link',{name:'Withdraw request'}).click()
  await field('Cancellation reason').fill('Fictional family withdraws.')
  await fits()
  await veto(page.getByRole('link',{name:'Back to request'}),/unfinished request review/)
  // A new question must be readable without discarding a withdrawal draft.
  const question = 'Can you check the spelling before we close the request?'
  const reply = await fetch(base+'/api/chms/command',{method:'POST',headers:{
    'Content-Type':'application/json','X-OM-Demo-Role':'secretary',
  },body:JSON.stringify({action:'orthodox.reviewRequest',payload:{
    id:row.id,decision:'request_information',expectedHistoryLength:row.history.length,
    question,notes:'Fictional private review note.',
  },commandId:'local-office-intake-question'})})
  assert.equal(reply.status,200)
  const conflict = page.waitForResponse(r => r.url().endsWith('/api/chms/command'))
  await button('Cancel request, retain history').click()
  assert.equal((await conflict).status(),409)
  await button('Read the latest message').click()
  assert.match(await page.locator(':focus').innerText(),/check the spelling/)
  assert.doesNotMatch(await page.locator('body').innerText(),/Fictional private review/)
  assert.equal(await page.locator('.family-reply form').count(),0)
  await button('Continue with my draft').click()
  assert.equal(await field('Cancellation reason').inputValue(),'Fictional family withdraws.')
  const closed = await command('orthodox.cancelRequest',button('Cancel request, retain history'))
  assert.equal(closed.status,'cancelled')
  await page.getByText('This request is cancelled.').waitFor()
  await page.getByRole('link',{name:'Back to request'}).click()
  await request.waitFor()
  assert.equal(await request.getByRole('link',{name:'Withdraw request'}).count(),0)
  await page.goto(base+'/my-parish/requests/withdraw/not-your-request')
  await page.getByText('This service is unavailable for your household.').waitFor()
  assert.equal(await field('Cancellation reason').count(),0)
  assert.deepEqual(errors,[])
  console.log('PASS Staff applicant choice, household visibility, switching privacy, review, family withdrawal and retained history')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
