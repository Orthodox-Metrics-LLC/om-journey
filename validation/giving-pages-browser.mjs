// Uses a separate fictional parish for register, sort, pagination and export checks.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const home = await mkdtemp(join(tmpdir(),'journey-gifts-'))
process.env.OM_CHMS_STORAGE_PATH = join(home,'state.json')
let server, browser
try {
  const port = Number(process.env.OM_GIVING_PAGES_PORT || 5317)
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
  const top = page.getByRole('navigation',{name:'Gifts pages'})
  const rows = page.locator('.giving-row')
  const table = page.locator('.chms-table-wrap')
  const receipts = table.locator('tbody tr td:first-child button')
  const field = name => page.getByLabel(name,{exact:true})
  const search = field('Find a gift')
  const turn = field('Gifts page')
  const exportCsv = async () => {
    const pending = page.waitForEvent('download')
    await button('Export view').click()
    const csv = await readFile(await (await pending).path(),'utf8')
    assert.doesNotMatch(csv,/memo|memorial|Fictional personal gift/i)
    return csv.trim().split(/\r?\n/).slice(1).map(line => line.slice(1,-1).split('","'))
  }
  const fits = async width => {
    await page.setViewportSize({width,height:740})
    await top.scrollIntoViewIfNeeded()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1),'Page overflows at '+width)
    assert.ok(await top.evaluate(node => node.scrollWidth <= node.clientWidth+1),'Control overflow at '+width)
    if (await table.isVisible()) {
      const size = await field('Rows per page').boundingBox()
      const compact = await button('Compact rows').boundingBox()
      assert.ok(size.x+size.width <= compact.x || size.y >= compact.y+compact.height,'Paging overlaps density at '+width)
    }
  }
  const inspect = async (trigger, back) => {
    await trigger.evaluate(button => button.scrollIntoView({block:'center'}))
    const before = await trigger.boundingBox()
    await trigger.press('Enter')
    await button('Close detail').waitFor()
    if (back) await page.goBack()
    else await button('Close detail').click()
    await trigger.waitFor()
    await page.waitForFunction(() => document.activeElement.matches('.giving-row,.chms-table .chms-text-button'))
    const after = await trigger.boundingBox()
    assert.ok(Math.abs(after.y - before.y) < 4, 'Did not return to the selected gift')
    assert.ok(await trigger.evaluate(node => node === document.activeElement))
  }

  await page.goto(base+'/stewardship/giving')
  await field('ChMS role preview').selectOption('treasurer')
  await page.waitForFunction(() => document.querySelector('[aria-label="ChMS role preview"]')?.value === 'treasurer')
  await page.goto(base+'/stewardship/giving')
  await top.waitFor()
  assert.match(await top.innerText(),/1–25 of 327/)
  assert.equal(await rows.count(),25)
  assert.ok((await top.boundingBox()).y < (await rows.first().boundingBox()).y)
  await fits(320)
  await button('Next').press('Enter')
  await inspect(rows.nth(12),false)
  assert.equal(await turn.inputValue(),'1')
  const selected = await rows.first().locator('small').first().innerText()
  await button('Table view').click()
  assert.equal(await receipts.count(),25)
  assert.equal(await receipts.first().innerText(),selected)
  assert.ok((await top.boundingBox()).y < (await receipts.first().boundingBox()).y)
  await button('Switch to dark mode').click()
  for (const width of [320,360,390,600,768,1024,1366]) await fits(width)
  await button('Amount').click()
  assert.equal(await turn.inputValue(),'0')
  await turn.selectOption('13')
  assert.equal(await receipts.count(),2)
  const all = await exportCsv()
  assert.equal(all.length,327)
  assert.equal(new Set(all.map(line => line[0])).size,327)
  const amounts = all.map(line => Number(line[6]))
  assert.deepEqual(amounts,[...amounts].sort((a,b) => a-b))
  assert.deepEqual(await receipts.allInnerTexts(),all.slice(-2).map(line => line[0]))
  await field('Rows per page').selectOption('50')
  assert.equal(await receipts.count(),50)
  await button('Next page of gifts').click()
  assert.ok(await top.evaluate(node => document.activeElement === node && node.getBoundingClientRect().top >= 75))
  await inspect(receipts.nth(24),true)
  await button('List view').click()
  assert.equal(await rows.count(),50)
  assert.equal(await rows.first().locator('small').first().innerText(),all[50][0])
  await search.fill('check')
  assert.equal(await turn.inputValue(),'0')
  await button('Next').click()
  await search.fill('cash')
  assert.equal(await turn.inputValue(),'0')
  const cash = await exportCsv()
  assert.deepEqual(cash,all.filter(line => line[5] === 'cash'))
  await button('Next').click()
  await button('Previous month').click()
  assert.equal(await turn.inputValue(),'0')
  await search.fill('Missing gift')
  assert.equal(await rows.count(),0)
  assert.equal(await top.count(),0)
  assert.ok(await button('Export view').isDisabled())
  await button('Clear filters').click()
  await button('Table view').click()
  assert.equal(await receipts.count(),50)
  assert.match(await top.innerText(),/1–50 of 300/)
  assert.deepEqual(problems,[])
  console.log('PASS Giving, 327 matching gifts, list and table paging, full sorted and filtered exports, receipt focus on Close and Back')
} finally {
  await browser?.close()
  await server?.close()
  await rm(home,{recursive:true,force:true})
}
