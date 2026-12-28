// Only a disposable local parish is used. An office change tests export freshness.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ExcelJS from 'exceljs'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-member-directory-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'state.json')
const port = Number(process.env.CHMS_MEMBER_DIRECTORY_TEST_PORT || 5356)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const page = await browser.newPage({viewport:{width:1440,height:960},reducedMotion:'reduce'})
  page.setDefaultTimeout(15000)
  const errors = [], downloads = []
  page.on('pageerror',error => errors.push(error.message))
  page.on('download',download => downloads.push(download.suggestedFilename()))
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('omj-chms-demo-role')) sessionStorage.setItem('omj-chms-demo-role','parishioner')
  })
  await page.goto(base+'/people')
  const rows = page.locator('.mdr li')
  const search = page.getByRole('searchbox',{name:'Search the parish directory'})
  const button = name => page.getByRole('button',{name,exact:true})
  const toggle = button('Filters and export')
  const fits = async (required = 0) => {
    await page.evaluate(() => document.fonts.ready)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    const visible = await rows.evaluateAll(items => items.filter(item => {
      const box = item.getBoundingClientRect()
      return box.top >= 72 && box.bottom <= innerHeight
    }).length)
    assert.ok(visible >= required,'Too few visible listings at ' + page.viewportSize().width)
    return visible
  }
  await rows.first().waitFor()
  assert.equal(await rows.count(),24)
  const first = rows.first()
  const firstName = await first.locator('.mdr-identity').innerText()
  const firstButton = first.getByRole('button',{name:firstName,exact:true})
  assert.equal(await firstButton.getAttribute('aria-describedby'),await first.locator('.mdr-details').getAttribute('id'))
  const avatar = await first.locator('.family-monogram').boundingBox()
  assert.ok(avatar)
  await page.mouse.click(avatar.x+avatar.width/2,avatar.y+avatar.height/2)
  await page.locator('.family-profile h1:focus').waitFor()
  await button('Close profile').click()
  await firstButton.and(page.locator(':focus')).waitFor()
  assert.equal(await page.locator('.family-directory, .mdr table').count(),0)
  assert.match(await page.locator('.mdr-summary').innerText(),/1–24 of 138/)
  assert.equal(await page.getByLabel('Contact details').count(),0)
  const wide = await fits(10)
  const pager = page.getByLabel('Parishioners page',{exact:true})
  await pager.selectOption('1')
  const source = rows.nth(15).getByRole('button')
  const scroll = await source.evaluate(button => {
    button.scrollIntoView({block:'center'})
    button.focus()
    return scrollY
  })
  await page.keyboard.press('Enter')
  await page.locator('.family-profile h1:focus').waitFor()
  await page.goBack()
  await page.locator('.mdr li button:focus').waitFor()
  assert.ok(await source.evaluate((node,y) => document.activeElement === node && Math.abs(scrollY - y) < 2,scroll))
  assert.equal(await pager.inputValue(),'1')
  await search.fill('Nícholas 2025550103')
  await search.press('Enter')
  assert.ok(await button('Nicholas Cedar003').evaluate(node => node === document.activeElement))
  await page.keyboard.press('Enter')
  await page.waitForURL(base+'/people/p003')
  await button('Close profile').click()
  await page.locator('.mdr li button:focus').waitFor()
  assert.equal(await search.inputValue(),'Nícholas 2025550103')
  await search.fill('Irene Iris009')
  await page.getByText(/No matching people/).waitFor()
  await button('Clear filters').click()
  await page.evaluate(() => scrollTo(0,0))
  await page.setViewportSize({width:390,height:844})
  const phone = await fits(4)
  await button('Switch to dark mode').click()
  await page.setViewportSize({width:320,height:720})
  const small = await fits(2)
  await toggle.click()
  await fits()
  await page.getByLabel('Sort by').focus()
  await page.keyboard.press('Escape')
  assert.ok(await toggle.evaluate(node => document.activeElement === node && node.getAttribute('aria-expanded') === 'false'))
  await button('My household').click()
  await page.waitForURL(base+'/people/households')
  await page.getByRole('heading',{name:'My household',exact:true}).waitFor()
  assert.equal(await rows.count(),3)
  assert.equal(await toggle.count(),0)
  assert.doesNotMatch(await page.locator('.mdr').innerText(),/fictional\.|202-555|Export/)
  await fits()
  for (const [hint,id] of [['Departed','p129'],['Family member','p249']]) {
    const relative = button('Irene Iris009 '+hint)
    await relative.click()
    await page.waitForURL(base+'/people/'+id)
    await button('Close profile').click()
    await page.locator('.mdr li button:focus').waitFor()
    assert.ok(await relative.evaluate(node => document.activeElement === node))
  }
  await button('Directory').click()
  await toggle.click()
  await page.getByLabel('Contact details').selectOption('shared')
  await page.getByLabel('Sort by').selectOption('church')
  await page.getByText(/46 matching listings/).waitFor()
  const download = async format => {
    const [file] = await Promise.all([page.waitForEvent('download'),button('Export filtered '+format).click()])
    return file.path()
  }
  const csv = await readFile(await download('CSV'),'utf8')
  assert.equal(csv.trim().split('\r\n').length,47)
  assert.match(csv,/fictional\.person3@example\.invalid/)
  assert.doesNotMatch(csv,/fictional\.person1@example|p003|Irene","Iris009|household|birth|address|status/i)
  const book = new ExcelJS.Workbook()
  await book.xlsx.readFile(await download('Excel'))
  const sheet = book.worksheets[0]
  assert.equal(sheet.rowCount,47)
  assert.deepEqual(sheet.getRow(1).values.slice(1),['First name','Last name','Church name','Email','Phone'])
  assert.equal(sheet.getSheetValues().slice(1).map(row => row.slice(1).map(value => '"' + value + '"').join(',')).join('\r\n')+'\r\n',csv)

  // Withdraw contact sharing between search and download. Neither format may
  // fall back to a stale profile when sharing is changed or unverifiable.
  await button('Clear filters').click()
  await search.fill('Nicholas Cedar003')
  await page.getByText(/1 matching listing /).waitFor()
  assert.match(await rows.innerText(),/fictional\.person3@example\.invalid/)
  const changed = await page.request.post(base+'/api/chms/command',{
    headers:{'X-OM-Demo-Role':'secretary'},
    data:{commandId:'member-directory-sharing',action:'people.savePerson',payload:{id:'p003',directoryContactVisible:false}},
  })
  assert.equal(changed.status(),200,(await changed.json()).error)
  await button('Export filtered CSV').click()
  await page.getByText(/The directory changed/).waitFor()
  assert.doesNotMatch(await rows.innerText(),/fictional\.|202-555/)
  const stateUrl = '**/api/chms/state'
  await page.route(stateUrl,route => route.fulfill({status:503,body:'Unavailable'}))
  await button('Export filtered Excel').click()
  await page.getByText(/couldn’t verify the directory/).waitFor()
  await page.unroute(stateUrl)
  const revised = await readFile(await download('CSV'),'utf8')
  assert.equal(revised,'"First name","Last name","Church name"\r\n"Nicholas","Cedar003","Gabriel"\r\n')
  assert.deepEqual(downloads,['parish-directory.csv','parish-directory.xlsx','parish-directory.csv'])

  await page.setViewportSize({width:1440,height:960})
  for (const role of ['council','treasurer','administrator']) {
    const result = page.waitForResponse(res => res.url().endsWith('/api/chms/state') && res.request().headers()['x-om-demo-role'] === role)
    await page.getByLabel('ChMS role preview').selectOption(role)
    await result
    await page.goto(base+'/people')
    await page.locator('.family-directory tbody tr').first().waitFor()
    assert.equal(await page.locator('.family-directory tbody tr').count(),25)
    assert.equal(await page.locator('.mdr').count(),0)
    const menu = page.locator('.family-exports summary')
    await menu.click()
    if (role === 'council') {
      const contacts = await readFile(await download('CSV'),'utf8')
      assert.match(contacts,/fictional\.person6@example\.invalid/)
      assert.doesNotMatch(contacts,/household|birth|address|status|person5@|person3@/i)
      await button('Export filtered CSV').press('Escape')
      assert.ok(await menu.evaluate(node => document.activeElement === node))
      await page.locator('.family-search input').fill('Field006')
      await menu.click()
      const withdrawal = await page.request.post(base+'/api/chms/command',{
        headers:{'X-OM-Demo-Role':'secretary'},
        data:{commandId:'council-directory-sharing',action:'people.savePerson',payload:{id:'p006',directoryContactVisible:false}},
      })
      assert.equal(withdrawal.status(),200)
      const before = downloads.length
      await button('Export filtered Excel').click()
      await page.getByText(/The directory changed/).waitFor()
      assert.equal(downloads.length,before)
      const updated = new ExcelJS.Workbook()
      await updated.xlsx.readFile(await download('Excel'))
      // They share a last name. Anna withdrew sharing, Peter did not.
      const results = updated.worksheets[0].getSheetValues().slice(2).map(row => row.slice(1))
      assert.equal(results.length,2)
      assert.deepEqual(results.find(row => row[0] === 'Anna').slice(0,3),['Anna','Field006','Marina'])
      assert.ok(results.find(row => row[0] === 'Anna').slice(3).every(cell => !cell))
      assert.match(JSON.stringify(results.find(row => row[0] === 'Peter')),/fictional\.person126@example\.invalid/)
      assert.doesNotMatch(JSON.stringify(results),/fictional\.person6@|202-555-0106/)
      await page.locator('.family-search input').click()
      await page.locator('.family-download').waitFor({ state:'detached' })
    } else {
      const output = await readFile(await download('CSV'),'utf8')
      if (role === 'treasurer') {
        assert.doesNotMatch(output,/household|birth|address|status|person4@/i)
        assert.match(output,/fictional\.person6@example\.invalid/)
      } else {
        assert.match(output,/householdId/)
        assert.equal(output.trim().split('\r\n').length,301)
        // Simulate an API restart with another store at the same revision.
        // Same role, same selection, one corrected email in the fresh copy.
        const snapshot = await page.request.get(base+'/api/chms/state', {headers:{'X-OM-Demo-Role':role}})
        const replacement = await snapshot.json()
        replacement.state.collections.people.find(person => person.id === 'p006').email = 'corrected@example.invalid'
        await page.route(stateUrl,route => route.fulfill({status:200,json:replacement,headers:{etag:'W/"replacement"'}}))
        const before = downloads.length
        await button('Export filtered CSV').click()
        await page.getByText(/The directory changed/).waitFor()
        assert.equal(downloads.length,before)
        const current = await readFile(await download('CSV'),'utf8')
        assert.match(current,/corrected@example\.invalid/)
        assert.doesNotMatch(current,/fictional\.person6@example/)
        await page.unroute(stateUrl)
      }
    }
  }
  assert.deepEqual(errors,[])
  console.log('Member directory checks passed. Fully visible listings',{wide,phone,small})
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
