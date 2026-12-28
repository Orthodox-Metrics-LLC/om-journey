// Synthetic parish with a second campaign and a same-household donor.
// The browser only talks to a local disposable demo service.
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { tsImport } from 'tsx/esm/api'
import { createServer } from 'vite'

const { createState, DEMO_DATE } = await tsImport('../src/chms/core.ts', import.meta.url)
const { CHMS_MODULES } = await tsImport('../src/chms/registry.ts', import.meta.url)
const state = createState(CHMS_MODULES)
const { campaigns, pledges, recurringGifts } = state.collections
campaigns.push({...campaigns[0],id:'second',name:'Parish garden',fundId:'f001'})
pledges.push({...pledges.find(row => row.personId === 'p009'),id:'private-pledge',personId:'p249',amountCents:543219})
recurringGifts.push({...recurringGifts.find(row => row.personId === 'p009'),id:'private-plan',personId:'p249',amountCents:8943,paymentHistory:[]})
const runtime = await mkdtemp(join(tmpdir(),'journey-funds-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'state.json')
const port = Number(process.env.CHMS_MEMBER_FUNDS_TEST_PORT || 5369)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  await writeFile(process.env.OM_CHMS_STORAGE_PATH, JSON.stringify(state))
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const errors = [], writes = []
  const open = async (width, theme, role='parishioner') => {
    const page = await browser.newPage({viewport:{width,height:850},reducedMotion:'reduce'})
    page.setDefaultTimeout(15000)
    page.on('pageerror',error => errors.push(error.message))
    page.on('request',request => {
      if (request.url().endsWith('/api/chms/command') && request.postDataJSON().action.startsWith('giving.')) writes.push(request.postDataJSON())
    })
    await page.addInitScript(({role,theme}) => {
      sessionStorage.setItem('omj-chms-demo-role',role)
      localStorage.setItem('omj-theme',theme)
    },{role,theme})
    await page.goto(base+'/stewardship/funds')
    return page
  }
  const button = (scope,name) => scope.getByRole('button',{name,exact:true})
  const heading = (scope,name) => scope.getByRole('heading',{name,exact:true}).waitFor()
  const field = (scope,name) => scope.getByLabel(name)
  const fits = async page => {
    await page.evaluate(() => document.fonts.ready)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1 &&
      [...document.querySelectorAll('.mfund, .mfund .mg-summary, .mfund .mg-history, .mfund .mg-dialog')].every(el => el.scrollWidth <= el.clientWidth + 1)))
  }
  const desktop = await open(1440,'light')
  await heading(desktop,'Funds & pledges')
  const hero = desktop.locator('.mfund .mg-summary')
  assert.match(await hero.innerText(),/\$3,400\.00/)
  assert.doesNotMatch(await desktop.locator('.mfund').innerText(),/\$5,432\.19|\$89\.43|p249|p129/)
  assert.equal(await desktop.getByRole('table').count(),0)
  assert.equal(await button(hero,'Make a pledge').count(),0)
  await hero.getByText('Parish campaign totals').click()
  await fits(desktop)
  await desktop.goto(base+'/stewardship/statements')
  await heading(desktop,'Annual personal giving statements')
  assert.deepEqual(await field(desktop,'Statement person').locator('option').allTextContents(),['My personal giving'])
  assert.deepEqual(await field(desktop,'Household').locator('option').allTextContents(),['My household'])
  await desktop.close()

  const page = await open(320,'dark')
  const dialog = page.getByRole('dialog')
  const pledge = page.locator('.mfund .mg-summary')
  await heading(page,'Funds & pledges')
  await fits(page)
  await button(pledge,'Simulate a gift').click()
  assert.equal(await field(dialog,'Gift amount (USD)').inputValue(),'')
  assert.equal(await field(dialog,'Giving fund').inputValue(),'f002')
  assert.equal(await field(dialog,'Optional campaign').inputValue(),'c001')
  await field(dialog,'Gift amount (USD)').fill('17.09')
  await button(dialog,'Review gift').click()
  assert.match(await dialog.innerText(),/Restore our parish home/)
  assert.equal(writes.length,0)
  await fits(page)
  await button(dialog,'Record simulated gift').click()
  await heading(dialog,'Simulated gift recorded')
  await page.keyboard.press('Escape')
  await pledge.getByText('$17.09',{exact:true}).waitFor()
  assert.equal(writes[0].payload.personId,'p009')
  assert.equal(writes[0].payload.campaignId,'c001')

  await button(page,'Make a pledge').click()
  assert.match(await dialog.innerText(),/Parish garden/)
  assert.equal(await dialog.getByRole('combobox').count(),0)
  await field(dialog,'Pledge amount (USD)').fill('54.31')
  await button(dialog,'Review pledge').click()
  await fits(page)
  await button(dialog,'Edit details').click()
  assert.equal(await field(dialog,'Pledge amount (USD)').inputValue(),'54.31')
  await button(dialog,'Review pledge').click()
  assert.equal(writes.length,1)
  // Drop a successful response. The retry must use exactly the same key.
  await page.route('**/api/chms/command',async route => {
    await route.fetch()
    await route.abort('failed')
  },{times:1})
  await button(dialog,'Save pledge').click()
  await dialog.locator('.omj-notice').waitFor()
  await button(dialog,'Retry confirmation').click()
  await heading(dialog,'Pledge saved')
  await button(dialog,'Done').click()
  assert.deepEqual(writes[1],writes[2])
  assert.deepEqual(writes[1].payload,{personId:'p009',householdId:'h009',campaignId:'second',fundId:'f001',
    amount:'54.31',startDate:DEMO_DATE,endDate:'2027-10-31'})
  assert.equal(await button(page,'Make a pledge').count(),0)
  await fits(page)

  await button(page,'Simulate installment').click()
  await button(dialog,'Review installment').click()
  await button(dialog,'Record installment').click()
  await heading(dialog,'Simulated installment recorded')
  await button(dialog,'Done').click()
  await page.getByText('This month’s installment recorded.').waitFor()
  assert.equal(writes[3].payload.recurringGiftId,'recur009')
  assert.equal(writes[3].payload.paymentKey,writes[3].commandId)
  assert.equal(await button(page,'Simulate installment').count(),0)
  await button(page,'Create plan').click()
  await field(dialog,'Amount per installment (USD)').fill('7.65')
  await field(dialog,'Giving fund').selectOption('f003')
  await field(dialog,'Frequency').selectOption('weekly')
  await field(dialog,'Memorial dedication').fill('Alex Example')
  await fits(page)
  await button(dialog,'Review plan').click()
  await button(dialog,'Save simulated plan').click()
  await heading(dialog,'Simulated plan saved')
  await button(dialog,'Done').click()
  assert.equal(writes[4].payload.personId,'p009')
  assert.equal(writes[4].payload.memo,'Alex Example')
  const plan = page.getByRole('article',{name:/Memorial gifts/})
  await button(plan,'Cancel plan').click()
  await button(dialog,'Keep plan').click()
  assert.equal(writes.length,5)
  await button(plan,'Cancel plan').click()
  await button(dialog,'Confirm cancellation').click()
  await heading(dialog,'Simulated plan cancelled')
  await button(dialog,'Done').click()
  await page.getByText('Past plans (1)').waitFor()
  await page.waitForFunction(() => document.activeElement?.textContent === 'Simulated plans')
  assert.equal(writes.length,6)
  assert.equal(page.url(),base+'/stewardship/funds')
  await page.getByRole('link',{name:'My giving history'}).click()
  await heading(page,'My giving history')
  await page.getByRole('link',{name:'View funds & pledges'}).click()
  await heading(page,'Funds & pledges')
  await fits(page)
  await page.close()

  const mobile = await open(390,'light')
  await heading(mobile,'Funds & pledges')
  await fits(mobile)
  await button(mobile,'Create plan').click()
  const modal = mobile.getByRole('dialog')
  await field(modal,'Amount per installment (USD)').fill('4')
  await field(modal,'Giving fund').selectOption('f001')
  await button(modal,'Review plan').click()
  const response = await mobile.request.post(base+'/api/chms/command',{
    headers:{'X-OM-Demo-Role':'secretary'},data:{commandId:'office-change',
      action:'people.savePerson',payload:{id:'p009',status:'inactive',reason:'Fictional membership change'}},
  })
  assert.equal(response.status(),200,(await response.json()).error)
  await button(modal,'Save simulated plan').click()
  await mobile.getByText(/Your parish identity does not match|This parish record is unavailable/).first().waitFor()
  assert.equal(await mobile.locator('.mfund').count(),0)
  assert.doesNotMatch(await mobile.locator('body').innerText(),/\$3,400\.00|\$95\.00/)
  await mobile.close()
  const staff = await open(1390,'dark','treasurer')
  await heading(staff,'Campaigns and designated funds')
  assert.equal(await staff.locator('.mfund').count(),0)
  await staff.close()
  assert.deepEqual(errors,[])
  console.log('PASS Member pledges, reviewed gift handoff, manual plans, lost-response retry, membership change, staff boundaries, 320/390 and desktop')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
