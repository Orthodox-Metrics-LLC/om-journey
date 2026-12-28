// A secretary and a family reply in separate sessions in a disposable parish.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-memorial-race-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'state.json')
const port = Number(process.env.OM_MEMORIAL_RACE_PORT || 5452)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const errors = []
  async function session(role) {
    const page = await browser.newPage({viewport:{width:375,height:812},reducedMotion:'reduce'})
    page.setDefaultTimeout(16000)
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(value => {
      if (!sessionStorage.getItem('omj-chms-demo-role')) sessionStorage.setItem('omj-chms-demo-role',value)
    },role)
    return page
  }
  const button = (page, name) => page.getByRole('button',{name,exact:true})
  async function post(page, action, name, status = 200) {
    const sent = page.waitForResponse(res => res.url() === base + '/api/chms/command' &&
      res.request().postDataJSON()?.action === 'orthodox.' + action)
    await button(page,name).click()
    const response = await sent
    const data = await response.json()
    assert.equal(response.status(),status,data.error)
    return { data, payload:response.request().postDataJSON().payload }
  }
  const member = await session('parishioner')
  const clerk = await session('secretary')
  await member.goto(base + '/my-parish/requests/service')
  await button(member,'Memorial').click()
  await member.getByLabel(/^Preferred date/).fill('2026-11-22')
  await member.getByLabel(/^Names to remember/).fill('Irene')
  await button(member,'Review request').click()
  const created = await post(member,'submitRequest','Submit parish request')
  const id = created.data.result.record.id
  const path = base + '/orthodox/' + id
  await clerk.goto(path)
  await clerk.getByLabel('Processing decision').selectOption('request_information')
  await clerk.getByLabel(/^Question for the family/).fill('Is this Irene Iris or another Irene?')
  await clerk.getByLabel(/^Administrative triage notes/).fill('Internal spelling check')
  await post(clerk,'reviewRequest','Save administrative triage')
  const picker = clerk.getByLabel('Departed member of this household')
  const verify = clerk.getByRole('checkbox',{name:/I verified the family/})
  const connect = button(clerk,'Connect memorial')
  const reading = clerk.waitForResponse(res => res.url() === base + '/api/chms/remembrance' &&
    res.request().headers()['x-om-request'] === id)
  await picker.selectOption('p129')
  const preview = await (await reading).json()
  assert.equal(preview.entries.length,1)
  assert.equal(preview.entries[0].personId,'p129')
  assert.doesNotMatch(JSON.stringify(preview), /register|FICTIONAL-OMR|plan|Iris009|Internal spelling/)
  await verify.check()
  assert.ok(await connect.isEnabled())

  await member.goto(base + '/my-parish/requests/family/' + id)
  const reply = 'A different Irene. Please do not link our relative.'
  await member.getByLabel(/^Your reply/).fill(reply)
  await post(member,'replyRequest','Submit reply')
  assert.ok(await verify.isChecked())
  const stale = await post(clerk,'connectMemorial','Connect memorial',409)
  assert.equal(stale.payload.expectedHistoryLength,2)
  assert.equal(stale.payload.reviewKey,preview.review.reviewKey)
  assert.doesNotMatch(JSON.stringify(stale.payload),/Irene|Iris009|St. George|Plot 9/)
  assert.ok(!await connect.count())
  await button(clerk,'Refresh request').click()
  const correction = clerk.getByText(reply,{exact:true})
  await correction.waitFor()
  await clerk.locator('.wr-conversation li:focus').waitFor()
  assert.equal(await picker.inputValue(),'')
  assert.equal(await clerk.getByRole('link',{name:/Remembrance for Irene/}).count(),0)
  await picker.selectOption('p129')
  await verify.waitFor()
  assert.ok(!await verify.isChecked())
  assert.ok(await connect.isDisabled())
  assert.ok(await clerk.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

  // A role change discards even a checked selection. A certificate may
  // still use a sacramental reference but never a burial.
  await verify.check()
  const role = clerk.getByLabel('ChMS role preview')
  await role.selectOption('priest')
  await clerk.locator('.parish-home').waitFor()
  await clerk.goto(path)
  assert.equal(await picker.inputValue(),'')
  await clerk.goto(base + '/orthodox/wr-demo-007')
  await button(clerk,'Review OM Records').click()
  await clerk.getByLabel('Person named on the record').selectOption('p009')
  await button(clerk,'Link a reference').click()
  const types = clerk.getByRole('dialog').getByLabel('Reference type')
  await types.waitFor()
  assert.deepEqual(await types.locator('option').evaluateAll(rows => rows.map(row => row.value)),['','baptism','chrismation','marriage','certificate'])
  await button(clerk,'Cancel').click()
  await clerk.goto(base + '/remembrance/p129')
  await button(clerk,'Review register link').click()
  await button(clerk,'Link for clergy').waitFor()
  assert.deepEqual(errors,[])
  console.log('PASS memorial race, scoped cemetery read, family correction focus, fresh identity check and clergy reference types')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
