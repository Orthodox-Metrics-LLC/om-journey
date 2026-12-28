// The wizard reads local, fictional files. No shared parish state or external service is used.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ExcelJS from 'exceljs/dist/exceljs.min.js'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-import-browser-'))
const storage = join(runtime, 'fictional.json')
process.env.OM_CHMS_STORAGE_PATH = storage
const port = Number(process.env.OM_DIRECTORY_IMPORT_PORT || 5319)
const base = 'http://127.0.0.1:' + port
const path = base + '/people/import'
const saved = async () => JSON.parse(await readFile(storage, 'utf8'))
const imports = state => state.audit.filter(entry => entry.action === 'people.import')
let server, browser
try {
  server = await createServer({ cacheDir: join(runtime, 'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 1366, height: 800 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(15000)
  const errors = [], requests = [], leaks = []
  page.on('pageerror', error => errors.push(error.message))
  let dropSave = false
  await page.route('**/*', async route => {
    const request = route.request()
    if (new URL(request.url()).origin !== base) return route.abort()
    if (/ONLY_LOCAL/.test(request.url() + (request.postData() ?? ''))) leaks.push(request.method())
    if (request.url() === base + '/api/chms/command') {
      const body = request.postDataJSON()
      if (body.action === 'people.import') {
        requests.push(body)
        if (dropSave && !body.payload.reviewOnly) {
          // The office lost the response, but the server already committed.
          dropSave = false
          const response = await route.fetch()
          if (response.status() !== 200) return route.fulfill({ response })
          return route.abort('connectionfailed')
        }
      }
    }
    return route.continue()
  })
  const button = name => page.getByRole('button', { name, exact: true })
  const heading = name => page.getByRole('heading', { name, exact: true })
  const field = name => page.getByRole('combobox', { name, exact: true })
  const role = field('ChMS role preview')
  const entry = name => page.getByRole('article', { name, exact: true })
  const action = (row, name) => row.getByRole('button', { name, exact: true })
  const approve = page.getByRole('checkbox', { name: /I reviewed these people and their new households/ })
  const latest = () => requests.at(-1).payload
  const press = key => page.keyboard.press(key)
  const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const fit = async () => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Directory import overflowed the phone viewport')
  }
  async function keepDraft(trigger) {
    const dialog = page.waitForEvent('dialog').then(async prompt => {
      const message = prompt.message()
      await prompt.dismiss()
      assert.match(message,/import|pasted text/i)
    })
    await Promise.all([dialog, trigger()])
    assert.equal(page.url(),path)
  }
  await page.goto(path)
  await button('Choose a file').waitFor()
  const before = await saved()
  const known = before.collections.households.find(home => home.id === 'h009')
  assert.ok(known)
  const csv = [
    'Given,Surname,Mail,Phone,Household,householdId,staffNotes',
    'Alexis,Alder001,,ONLY_LOCAL_PHONE,' + known.name + ',h009,ONLY_LOCAL_NOTE',
    'Elena,Harbor,invalid,ONLY_LOCAL_PHONE,' + known.name + ',h009,ONLY_LOCAL_NOTE',
    'Grace,Harbor,grace.harbor@example.invalid,ONLY_LOCAL_PHONE,' + known.name + ',h009,ONLY_LOCAL_NOTE',
  ].join('\n')
  await button('Paste CSV instead').press('Enter')
  const paste = page.getByRole('textbox', { name: 'CSV with header row', exact: true })
  await page.locator('textarea:focus').waitFor()
  assert.equal(await paste.getAttribute('autocomplete'),'off')
  await paste.fill(csv)
  await keepDraft(() => role.selectOption('parishioner'))
  assert.equal(await role.inputValue(),'administrator')
  await keepDraft(() => button('Choose a file instead').press('Enter'))
  assert.equal(await paste.inputValue(),csv)
  await button('Match columns').press('Enter')
  await heading('Match your columns').waitFor()
  assert.equal(await field('First name').inputValue(),'Given')
  assert.equal(await field('Last name').inputValue(),'Surname')
  await field('Phone').selectOption('')
  await keepDraft(() => page.locator('#primary-sidebar a[href="/parish"]').click())
  assert.equal(await field('Phone').inputValue(),'')
  assert.equal(requests.length,0)

  await button('Review 3 people').press('Enter')
  const duplicate = entry('Entry 1, Alexis Alder001')
  const invalid = entry('Entry 2, Elena Harbor')
  await duplicate.getByText('Possible duplicate').waitFor()
  assert.match(await duplicate.innerText(), /p001.*Same name/i)
  assert.match(await invalid.innerText(), /valid email/i)
  assert.equal(await approve.count(),0)
  assert.deepEqual(latest().rows[0],{firstName:'Alexis',lastName:'Alder001',householdName:known.name})
  assert.equal(latest().reviewOnly,true)
  await button('Show flagged (2)').click()
  assert.equal(await page.getByRole('article').count(),2)
  await action(invalid,'Edit entry').press('Enter')
  const email = page.getByRole('textbox', { name:'Email', exact:true })
  await settle()
  await email.fill('discarded@example.invalid')
  await settle()
  await button('Cancel edit').press('Enter')
  await settle()
  await action(invalid,'Edit entry').press('Enter')
  await settle()
  assert.equal(await email.inputValue(),'invalid')
  await email.fill('')
  await settle()
  assert.ok(await email.evaluate(node => node === document.activeElement), 'Editing must leave focus in the current field')
  await page.keyboard.type('elena.harbor@example.invalid', {delay:15})
  assert.equal(await email.inputValue(),'elena.harbor@example.invalid')
  await button('Check changes').press('Enter')
  await button('Show all entries').click()
  await invalid.getByText('Ready', {exact:true}).waitFor()
  assert.equal(latest().rows[1].email,'elena.harbor@example.invalid')
  await action(duplicate,'Skip entry').click()
  await button('Check again').press('Enter')
  await heading('Review before adding').waitFor()
  assert.equal(await entry('Entry 3, Grace Harbor').count(),1)
  assert.equal(latest().rows.length,2)
  assert.deepEqual((await saved()).receipts,before.receipts)
  assert.equal(imports(await saved()).length,0)
  const add = button('Add 2 people')
  assert.ok(await add.isDisabled())
  await approve.press('Space')
  dropSave = true
  await add.press('Enter')
  await button('Retry this batch').waitFor()
  const committed = await saved()
  assert.equal(imports(committed).length,1)
  const attempt = requests.at(-1)
  assert.equal(attempt.payload.reviewOnly,false)
  assert.ok(await button('Back to columns').isDisabled())
  assert.ok(await approve.isDisabled())
  await button('Retry this batch').press('Enter')
  await heading('People added').waitFor()
  assert.deepEqual(requests.at(-1),attempt)
  const retried = await saved()
  assert.equal(retried.revision,committed.revision)
  assert.equal(retried.collections.people.length,before.collections.people.length+2)
  assert.equal(retried.collections.households.length,before.collections.households.length+2)
  assert.deepEqual(retried.collections.households.find(home => home.id === known.id),known)
  const added = retried.collections.people.slice(-2)
  assert.equal(new Set(added.map(person => person.householdId)).size,2)
  assert.ok(added.every(person => person.householdId !== known.id && !person.phone && !person.staffNotes && !person.directoryVisible))

  // Pick the correct worksheet via the visible keyboard-operated file picker.
  await page.setViewportSize({width:320,height:680})
  await button('Import another file').press('Enter')
  await button('Choose a file').waitFor()
  await fit()
  const workbook = new ExcelJS.Workbook()
  const old = workbook.addWorksheet('Archive')
  old.addRows([['firstName','lastName'],['ONLY_LOCAL_ARCHIVE','Archive']])
  const sheet = workbook.addWorksheet('Families')
  sheet.addRows([
    ['First name','Family','Family code','householdId','Unmatched note'],
    ['Daniel','Highland','ONLY_LOCAL_CODE','h009','ONLY_LOCAL_NOTE'],
    ['Mara','Highland','ONLY_LOCAL_CODE','h009','ONLY_LOCAL_NOTE'],
    ['Leah','Highland','','h009','ONLY_LOCAL_NOTE'],
  ])
  const hidden = workbook.addWorksheet('Hidden', {state:'hidden'})
  hidden.addRows([['firstName','lastName'],['ONLY_LOCAL_HIDDEN','Archive']])
  const input = {name:'ONLY_LOCAL_SOURCE.xlsx', mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer:Buffer.from(await workbook.xlsx.writeBuffer())}
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'),button('Choose a file').press('Enter')])
  await chooser.setFiles(input)
  const worksheet = field('Excel worksheet')
  await worksheet.waitFor()
  assert.equal(await worksheet.locator('option').count(),2)
  await worksheet.selectOption('1')
  await fit()
  assert.ok(await button('Review 3 people').isDisabled())
  await field('Last name').selectOption('First name')
  assert.equal(await field('Last name').getAttribute('aria-invalid'),'true')
  assert.ok(await button('Review 3 people').isDisabled())
  await field('Last name').selectOption('Family')
  await page.getByText('3 people · 3 new households', {exact:true}).waitFor()
  await field('Group new households by').selectOption('Family code')
  const shared = page.getByRole('list', {name:'People sharing a new household'})
  assert.match(await shared.innerText(),/Daniel Highland, Mara Highland/)
  assert.doesNotMatch(await shared.innerText(),/Leah/)
  await button('Review 3 people').press('Enter')
  await heading('Review before adding').waitFor()
  await fit()
  assert.deepEqual(latest().rows.map(row => row.group),['home-1','home-1',undefined])
  await approve.check()
  await button('Add 3 people').click()
  await heading('People added').waitFor()
  await heading('3 people · 2 new households').waitFor()
  await fit()
  const after = await saved()
  const [first,second,third] = after.collections.people.slice(-3)
  assert.equal(first.householdId,second.householdId)
  assert.notEqual(first.householdId,third.householdId)
  assert.ok(!before.collections.households.some(home => home.id === first.householdId || home.id === third.householdId))
  assert.deepEqual(after.collections.households.find(home => home.id === first.householdId).memberIds,[first.id,second.id])
  assert.equal(imports(after).length,2)
  for (const request of requests) {
    assert.equal(request.payload.version,2)
    assert.deepEqual(Object.keys(request.payload).sort(),['reviewOnly','rows','version'])
    for (const person of request.payload.rows) assert.ok(Object.keys(person).every(key => ['firstName','lastName','householdName','email','group'].includes(key)))
  }
  assert.deepEqual(leaks,[])
  for (const file of [storage,storage+'.backup']) {
    const raw = await readFile(file,'utf8')
    assert.doesNotMatch(raw,/ONLY_LOCAL|discarded@example/)
    assert.doesNotMatch(JSON.stringify(JSON.parse(raw).receipts),/Harbor|Highland|normalized/)
  }

  // Another office worker registers the same person after our review. A
  // rejected command must permit a fresh check, never an unconfirmed retry.
  await button('Import another file').click()
  await button('Paste CSV instead').click()
  await paste.fill('Given,Surname\nMarta,Seacrest')
  await button('Match columns').click()
  await button('Review 1 person').click()
  await approve.check()
  const competing = await page.request.post(base + '/api/chms/command', {
    headers: { 'x-om-demo-role':'secretary' },
    data: { action:'people.createFamily', commandId:'another-office-registration',
      payload:{firstName:'Marta',lastName:'Seacrest',householdName:'Seacrest household'} },
  })
  assert.equal(competing.status(),200)
  const rejected = page.waitForResponse(response =>
    response.url() === base + '/api/chms/command' && response.request().postDataJSON()?.action === 'people.import')
  await button('Add 1 person').click()
  assert.equal((await rejected).status(),409)
  await button('Check again').waitFor()
  assert.equal(await button('Retry this batch').count(),0)
  assert.equal(await approve.count(),0)
  await button('Check again').click()
  await entry('Entry 1, Marta Seacrest').getByText('Possible duplicate').waitFor()
  assert.equal(await approve.count(),0)
  assert.equal((await saved()).collections.people.filter(row => row.lastName === 'Seacrest').length,1)

  const leave = page.waitForEvent('dialog').then(dialog => dialog.accept())
  await Promise.all([leave,role.selectOption('secretary')])
  await page.locator('.parish-home').waitFor()
  await page.goto(path)
  await button('Choose a file').waitFor()
  assert.equal(await button('Compare profiles').count(),0)
  await role.selectOption('parishioner')
  await page.getByRole('navigation',{name:'My parish',exact:true}).waitFor()
  await page.goto(path)
  await page.getByText('This workspace requires parish staff permissions.').waitFor()
  assert.equal(await button('Choose a file').count(),0)
  assert.equal(await button('Import & merge').count(),0)
  for (const reviewOnly of [true,false]) {
    const denied = await page.request.post(base + '/api/chms/command', {
      headers:{'x-om-demo-role':'parishioner'},
      data:{action:'people.import',commandId:'member-'+reviewOnly,payload:{...latest(),reviewOnly}},
    })
    assert.equal(denied.status(),403)
  }
  assert.equal(imports(await saved()).length,2)
  assert.deepEqual(errors,[])
  console.log('PASS local CSV and workbook import, private mapping, scoped access, review, grouped families and stable save retry')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
