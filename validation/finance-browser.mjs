// Uses a separate fictional parish for expense, ledger and export tests.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const home = await mkdtemp(join(tmpdir(),'journey-finance-'))
process.env.OM_CHMS_STORAGE_PATH = join(home,'state.json')
let server, browser
try {
  const port = Number(process.env.OM_FINANCE_PORT || 5268)
  const base = 'http://127.0.0.1:'+port
  server = await createServer({cacheDir:join(home,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const page = await browser.newPage({viewport:{width:1280,height:920},timezoneId:'America/Los_Angeles',reducedMotion:'reduce'})
  const problems = []
  page.on('pageerror', e => problems.push(e.message))
  page.on('console', e => { if (e.type() === 'error' && !/net::ERR_FAILED/.test(e.text())) problems.push(e.text()) })
  const button = name => page.getByRole('button',{name,exact:true})
  const change = async role => {
    await page.getByLabel('ChMS role preview').selectOption(role)
    await page.waitForFunction(role => {
      const selector = document.querySelector('[aria-label="ChMS role preview"]')
      return selector?.value === role && !selector.disabled
    },role)
  }
  const fit = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),'page overflows')
  const command = async (action,label) => {
    const posted = page.waitForResponse(response => response.url().endsWith('/api/chms/command') && response.request().postDataJSON()?.action === action)
    await button(label).click()
    const response = await posted
    assert.equal(response.status(),200)
    return (await response.json()).result.record
  }
  const open = async suffix => {
    await page.goto(base+'/stewardship'+suffix)
    await page.getByRole('navigation',{name:'Finance views'}).waitFor()
  }
  await open('/finance/requests/new')
  await page.getByLabel('Payee').fill('Fictional vendor')
  await page.getByLabel('Amount (USD)').fill('64.03')
  await page.getByLabel('Designated fund').selectOption('f001')
  await page.getByLabel('Purpose and designated use').fill('Test entry for private item review')
  await page.getByLabel('Invoice or evidence reference').fill('TEST-INVOICE-42')
  const request = await command('finance.submitRequest','Submit for independent approval')
  await page.getByText('Another person must review your request.').waitFor()
  assert.equal(await button('Save decision').count(),0)
  await change('council')
  await open('?tab=finance&request='+request.id)
  await page.getByRole('heading',{name:'Fictional vendor'}).waitFor()
  const decision = page.getByLabel(/^Decision/)
  assert.equal(await decision.inputValue(),'')
  await decision.selectOption('approved')
  await page.getByLabel(/^Independent review reason/).fill('Reviewed fictional budget and evidence')
  await command('finance.reviewRequest','Save decision')
  await page.getByText(/The treasurer can record/).waitFor()
  assert.equal(await button('Ledger').count(),0)
  await button('Council report').click()
  await page.setViewportSize({width:320,height:820})
  await button('Switch to dark mode').click()
  await fit()
  const csv = page.waitForEvent('download')
  await button('Generate council CSV').click()
  const text = await readFile(await (await csv).path(),'utf8')
  assert.match(text,/2026-10/)
  assert.doesNotMatch(text,/Fictional vendor|Iris009|TEST-INVOICE|p009|gift-person/)
  await button('Print preview').click()
  await fit()
  await page.emulateMedia({media:'print'})
  const printed = await page.locator('body').innerText()
  assert.match(printed,/Council report · October 2026/)
  assert.match(printed,/18,617.93/)
  assert.doesNotMatch(printed,/Fictional vendor|Iris009|TEST-INVOICE|p009|gift-person|review reason|Report month/)
  assert.equal(await page.locator('main').isVisible(),false)
  await page.emulateMedia({media:'screen'})
  await change('treasurer')
  await open('/finance/requests/'+request.id)
  const entry = await command('finance.recordExpense','Record approved expense (no transfer)')
  const show = button('View ledger entry')
  await show.click()
  await page.getByRole('heading',{name:'Ledger entry '+entry.id,exact:true}).waitFor()
  assert.equal(await page.getByLabel('Report month').inputValue(),'2026-11')
  await page.getByText('Reverse this expense').click()
  await page.getByLabel(/^Expense reversal reason/).fill('Not submitted')
  await button('Previous month').click()
  await page.waitForURL('**/finance/ledger')
  assert.equal(await page.getByLabel('Report month').inputValue(),'2026-10')
  assert.equal(await button('Append expense reversal').count(),0)
  await page.setViewportSize({width:1280,height:900})
  await page.getByLabel('Find an entry').fill('fin-expense-2026-10')
  await button('fin-expense-2026-10').click()
  await page.getByRole('link',{name:'Open full source record'}).click()
  await button('View ledger entry').waitFor()
  await open('?tab=finance&request=request-2026-09')
  await show.click()
  await page.getByRole('heading',{name:'Ledger entry fin-expense-2026-09'}).waitFor()
  assert.equal(await page.getByLabel('Report month').inputValue(),'2026-09')
  const state = await (await fetch(base+'/api/chms/state',{headers:{'X-OM-Demo-Role':'treasurer'}})).json()
  assert.equal(state.state.collections.financialEntries.filter(row => row.sourceRequestId === request.id).length,1)
  assert.equal(state.state.collections.financialEntries.some(row => row.reversesEntryId === entry.id),false)
  assert.deepEqual(problems,[])
  console.log('PASS expense submission, independent decision, donor-free report print and CSV, linked ledger month, cleared reversal and legacy links')
} finally {
  await browser?.close()
  await server?.close()
  await rm(home,{recursive:true,force:true})
}
