// Verify office-only, reasoned corrections in an isolated demonstration parish.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const home = await mkdtemp(join(tmpdir(),'journey-receipt-review-'))
process.env.OM_CHMS_STORAGE_PATH = join(home,'state.json')
let server, browser
try {
  const port = Number(process.env.CHMS_RECEIPT_REVIEW_PORT || 5487)
  const base = 'http://127.0.0.1:'+port
  server = await createServer({cacheDir:join(home,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const original = 'gift-2026-10-298'
  const receipt = id => base+'/stewardship/receipts/'+id
  const asStaff = {'X-OM-Demo-Role':'treasurer'}
  const read = async () => (await (await fetch(base+'/api/chms/state',{headers:asStaff})).json()).state.collections
  const page = await browser.newPage({viewport:{width:320,height:812},timezoneId:'America/New_York',reducedMotion:'reduce'})
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror',error => errors.push(error.message))
  await page.addInitScript(() => {
    sessionStorage.setItem('omj-chms-demo-role','treasurer')
    localStorage.setItem('omj-theme','dark')
  })
  const button = name => page.getByRole('button',{name,exact:true})
  const command = async (action,label,status=200) => {
    const pending = page.waitForResponse(response => response.url().endsWith('/api/chms/command') &&
      response.request().postDataJSON()?.action === action)
    await button(label).click()
    const response = await pending
    assert.equal(response.status(),status)
    return (await response.json()).result?.record
  }
  const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1),'Horizontal overflow')
  await page.goto(receipt(original))
  await button('Correct gift').waitFor()
  const before = await read()
  const source = before.contributions.find(row => row.id === original)
  const prior = before.financialEntries.find(row => row.id === source.postedEntryId)
  assert.equal(source.status,'posted')
  assert.equal(source.method,'cash')
  await button('Correct gift').click()
  const name = page.getByLabel('New batch name')
  const reason = page.getByLabel(/^Reason( |$)/)
  assert.equal(await page.getByLabel('Replacement method').inputValue(),'cash')
  assert.equal(await page.getByLabel('Replacement date').inputValue(),source.date)
  assert.equal(await page.getByLabel('Replacement deposit').count(),0,'Do not offer closed deposits')
  assert.match(await name.inputValue(),/Oct 15.*Cash/)
  assert.ok((await name.boundingBox()).y < 600,'Resolve missing deposit first')
  assert.equal(await page.getByLabel('Person donor').inputValue(),source.personId)
  assert.equal(await page.getByLabel('Private giving memo').inputValue(),source.memo)
  await fits()
  await button('Household').click()
  assert.equal(await page.getByLabel('Private giving memo').inputValue(),'')
  page.once('dialog',dialog => dialog.accept())
  await button('Cancel').click()
  await button('Correct gift').waitFor()
  assert.equal((await read()).givingBatches.length,before.givingBatches.length)
  await button('Correct gift').click()
  await name.fill('Fictional recount')
  await page.getByLabel('Amount (USD)').fill('40.07')
  assert.ok(await button('Review correction').isDisabled())
  await reason.fill('Corrected the envelope amount')
  await button('Review correction').click()
  await button('Save correction').waitFor()
  await page.getByText('Original · will be void').waitFor()
  await page.getByText('Replacement · unposted').waitFor()
  assert.match(await page.locator('.gift-review').innerText(),/40.07/)
  await fits()
  await button('Keep editing').click()
  assert.equal(await reason.inputValue(),'Corrected the envelope amount')
  assert.equal(await name.inputValue(),'Fictional recount')
  await button('Review correction').click()
  assert.equal((await read()).givingBatches.length,before.givingBatches.length)
  const corrected = await command('giving.correct','Save correction')
  await page.waitForURL(receipt(corrected.id))
  await button('Recount original deposit').waitFor()
  const after = await read()
  const voided = after.contributions.find(row => row.id === original)
  assert.equal(voided.status,'void')
  assert.equal(voided.replacementContributionId,corrected.id)
  assert.equal(corrected.status,'recorded')
  assert.equal(corrected.correctionOfId,original)
  assert.equal(corrected.personId,source.personId)
  assert.equal(corrected.amountCents,4007)
  assert.equal(after.givingBatches.length,before.givingBatches.length+1)
  assert.equal(after.givingBatches.find(row => row.id === corrected.batchId).name,'Fictional recount')
  assert.equal(after.givingBatches.find(row => row.id === source.batchId).status,'discrepancy')
  assert.deepEqual(after.financialEntries.find(row => row.id === prior.id),prior)
  const reversals = after.financialEntries.filter(row => row.reversesEntryId === prior.id)
  assert.equal(reversals.length,1)
  assert.equal(reversals[0].amountCents,-source.amountCents)
  assert.ok(!after.financialEntries.some(row => row.sourceContributionId === corrected.id))
  assert.equal(await button('Post contribution').count(),0)
  await fits()
  await button('Recount original deposit').click()
  await page.waitForURL('**/deposits/'+source.batchId)
  await page.getByLabel('Counted cash / check deposit total (USD)').waitFor()

  // Keep the original source when eligible. Only the matching discrepancy
  // and the new batch can receive the replacement.
  await page.setViewportSize({width:1366,height:840})
  await page.goto(receipt('gift-2026-10-148'))
  await button('Switch to light mode').click()
  await button('Correct gift').click()
  const select = page.getByLabel('Replacement deposit')
  assert.equal(await select.inputValue(),source.batchId)
  assert.equal(await select.locator('option').count(),4,'Only two actual deposits are eligible')
  await select.selectOption(corrected.batchId)
  assert.equal(await name.count(),0)
  await page.getByLabel('Replacement method').selectOption('check')
  await name.waitFor()
  assert.equal(await select.count(),0)
  await fits()
  page.once('dialog',dialog => dialog.accept())
  await button('Cancel').click()

  // A second cashier posts while this cashier considers voiding the record.
  // Never turn that decision into a ledger reversal without a fresh review.
  await page.goto(receipt(corrected.id))
  await button('Void gift').click()
  await reason.fill('Recheck entry')
  await page.getByLabel(/void it without a replacement/).check()
  const request = async (action,payload) => {
    const response = await page.request.post(base+'/api/chms/command',{headers:asStaff,data:{action,payload,commandId:'concurrent-'+action}})
    assert.equal(response.status(),200)
  }
  await request('giving.reconcile',{batchId:corrected.batchId,expectedAmount:'40.07'})
  await request('giving.post',{id:corrected.id})
  await command('giving.void','Void with reason',409)
  await button('Review latest receipt').click()
  await button('Correct gift').waitFor()
  assert.equal((await read()).contributions.find(row => row.id === corrected.id).status,'posted')
  await button('Void gift').click()
  await page.getByLabel('Reversal date').waitFor()
  await page.getByText(/reversal will offset/).waitFor()
  await fits()
  assert.deepEqual(errors,[])
  console.log('PASS Correction review, matching deposits, privacy on donor change, cancellation, reversal and concurrent posting')
} finally {
  await browser?.close()
  await server?.close()
  await rm(home,{recursive:true,force:true})
}
