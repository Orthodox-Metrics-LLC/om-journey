// Two views of one disposable fictional parish. No real profiles or notifications.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-corrections-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'state.json')
const port = Number(process.env.CHMS_CORRECTION_TEST_PORT || 5374)
const base = 'http://127.0.0.1:' + port
let server,browser
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const errors = []
  const open = async (path,role,width) => {
    const page = await browser.newPage({viewport:{width,height:770},reducedMotion:'reduce'})
    page.setDefaultTimeout(16000)
    page.on('pageerror',error => errors.push(error.message))
    await page.addInitScript(({role,width}) => {
      sessionStorage.setItem('omj-chms-demo-role',role)
      if (width === 320) localStorage.setItem('omj-theme','dark')
    },{role,width})
    await page.goto(base+path)
    return page
  }
  const button = (page,name) => page.getByRole('button',{name,exact:true})
  const fits = async page => {
    await page.evaluate(() => document.fonts.ready)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),page.url())
  }
  const focused = async (page,target) => {
    await target.waitFor()
    await target.and(page.locator(':focus')).waitFor({timeout:5000})
    assert.ok(await target.evaluate(el => {
      const rect = el.getBoundingClientRect()
      return rect.top >= 0 && rect.bottom <= innerHeight
    }))
  }
  const click = async (page,action,trigger,status=200) => {
    const response = page.waitForResponse(r => r.url().endsWith('/api/chms/command') && r.request().postDataJSON().action === action)
    await trigger.click()
    const result = await response
    const data = await result.json()
    assert.equal(result.status(),status,data.error)
    return data.result?.record
  }
  const family = await open('/my-parish/family','parishioner',320)
  let sequence = 0
  const save = async (action,payload,role = 'secretary') => {
    const response = await family.request.post(base+'/api/chms/command',{headers:{'X-OM-Demo-Role':role},
      data:{action,payload,commandId:'local-correction-'+(++sequence)}})
    const data = await response.json()
    assert.equal(response.status(),200,data.error)
    return data.result.record
  }
  await family.getByRole('button',{name:/Irene Iris009.*Child/}).click()
  await button(family,'Request a correction').click()
  const dialog = family.getByRole('dialog')
  await dialog.locator('summary').filter({hasText:'Parish names'}).click()
  await dialog.getByLabel('Baptismal name').fill('Juliana')
  const note = 'Fictional private spelling request'
  await dialog.getByLabel(/Why is a correction needed/).fill(note)
  await button(dialog,'Review changes').click()
  await fits(family)
  const sent = await click(family,'people.requestCorrection',button(dialog,'Submit correction for review'))
  await family.getByText(/Correction sent/).last().waitFor()
  const other = await save('people.requestCorrection',{personId:'p249',changes:{address:'Household address example'},reason:'A different request'},'parishioner')
  const office = await open('/parish','secretary',1366)
  const list = '/people/corrections'
  const task = office.locator('a[href="'+list+'/'+sent.id+'"]')
  await office.locator('.parish-attention').waitFor()
  if (!await task.count()) await office.getByRole('button',{name:/View all .* requests/}).click()
  assert.doesNotMatch(await task.innerText(),/Juliana|Irene|Fictional private/)
  await task.click()
  const desk = office.locator('.pc-review')
  const heading = desk.getByRole('heading',{name:/Review changes for Irene/})
  await focused(office,heading)
  assert.match(await desk.innerText(),/Fictional private spelling request/)
  assert.match(await desk.innerText(),/Peter Iris009 will see your response/)
  assert.doesNotMatch(await desk.innerText(),/A different request/)
  assert.equal(await desk.locator('.pc-compare dd').last().innerText(),'Juliana')
  const field = name => desk.getByLabel(new RegExp('^'+name))
  const commit = button(office,'Commit review decision')
  await field('Review decision').selectOption('approve')
  const reply = 'Name confirmed by the fictional office'
  await field('Review reason').fill(reply)
  await fits(office)
  await click(office,'people.reviewCorrection',commit)
  await focused(office,desk.getByRole('heading',{name:/Changes approved/}))

  await family.goto(base+'/my-parish')
  const signal = family.locator('.member-updates a[href="/my-parish/family/corrections/'+sent.id+'"]')
  await signal.waitFor()
  assert.doesNotMatch(await signal.innerText(),/Juliana|Irene|Name confirmed|approved|rejected|Fictional private/i)
  await signal.click()
  const history = family.getByRole('region',{name:'Family correction requests'})
  await focused(family,history.getByRole('heading',{name:'Profile correction'}))
  assert.match(await history.innerText(),/Name confirmed by the fictional office/)
  assert.doesNotMatch(await history.innerText(),/A different request/)
  await fits(family)
  await click(family,'people.readCorrection',button(history,'Mark update read'))
  await focused(family,history.getByText('Update marked as read.'))
  await family.goto(base+'/my-parish')
  await family.getByRole('heading',{name:/Welcome, Peter/}).first().waitFor()
  assert.equal(await signal.count(),0)

  // A different member of staff changes the actual value during review.
  await office.setViewportSize({width:320,height:740})
  await desk.getByRole('link',{name:/All corrections/}).click()
  await button(office,other.id).click()
  await focused(office,heading)
  await field('Review decision').selectOption('approve')
  await field('Review reason').fill('Keep this review draft')
  await save('people.savePerson',{id:'p249',address:'Current fictional address'},'administrator')
  await click(office,'people.reviewCorrection',commit,409)
  await button(office,'Review current details').waitFor()
  assert.equal(await field('Review reason').inputValue(),'Keep this review draft')
  await button(office,'Review current details').click()
  assert.equal(await field('Review decision').locator('option[value="approve"]').count(),0)
  assert.match(await desk.innerText(),/Current fictional address/)
  await field('Review decision').selectOption('reject')
  await field('Review reason').fill('Please send a current address.')
  await fits(office)
  await click(office,'people.reviewCorrection',commit)
  await focused(office,desk.getByRole('heading',{name:/Changes declined/}))
  await family.goto(base+'/my-parish/requests')
  await family.locator('a[href="/my-parish/family/corrections/'+other.id+'"]').click()
  await history.getByText('Please send a current address.').waitFor()

  // A protected correction disappears on return. Staff retain a neutral
  // closure action, never its former family note or a usable approval.
  const last = await save('people.requestCorrection',{personId:'p249',changes:{firstName:'Old draft'},reason:'Keep this confidential'},'parishioner')
  await office.goto(base+list+'/'+last.id)
  await focused(office,heading)
  await save('people.savePerson',{id:'p249',householdId:'h010'},'administrator')
  for (const page of [family,office]) await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await family.getByText('This correction is unavailable.').waitFor()
  await desk.getByText('Household access changed').waitFor()
  assert.doesNotMatch(await family.locator('.member-family').innerText(),/Irene|Juliana|Fictional private|current address/i)
  assert.doesNotMatch(await desk.innerText(),/Irene|Old draft|Keep this confidential|p249|h009/)
  await click(office,'people.reviewCorrection',button(desk,'Close without changes'))
  await desk.getByText('Correction closed',{exact:true}).waitFor()
  await family.goto(base+list+'/'+last.id)
  await family.getByText(/requires parish staff permissions/).waitFor()
  assert.equal(await family.locator('.pc-review').count(),0)
  // The older profile entry still works. If the office edits that
  // profile while a form is open, the original draft cannot overwrite it.
  await family.goto(base+'/people/p009')
  await button(family,'Correction').click()
  const phone = family.getByLabel(/^Phone$/)
  await phone.fill('202-555-0150')
  await family.getByLabel(/^Why is a correction needed/).fill('Updated phone')
  await save('people.savePerson',{id:'p009',phone:'202-555-0151'})
  const send = button(family,'Submit correction request')
  await click(family,'people.requestCorrection',send,409)
  await button(family,'Review updated profile').click()
  assert.equal(await phone.inputValue(),'202-555-0150')
  const sentProfile = await click(family,'people.requestCorrection',send)
  await office.goto(base+list)
  await button(office,sentProfile.id).click()
  await field('Review decision').selectOption('approve')
  await field('Review reason').fill('Confirmed the new phone.')
  assert.match(await desk.innerText(),/202-555-0151[\s\S]*202-555-0150/)
  const writes = []
  office.on('request',r => { if (r.url().endsWith('/api/chms/command')) writes.push(r.postDataJSON()) })
  await office.route('**/api/chms/command',async route => {
    const result = await route.fetch()
    assert.equal(result.status(),200)
    await route.abort('failed')
  },{times:1})
  await commit.click()
  await desk.getByText(/couldn’t confirm your decision/).waitFor()
  await click(office,'people.reviewCorrection',button(office,'Retry review'))
  assert.equal(writes.length,2)
  assert.deepEqual(writes[0],writes[1])
  await focused(office,desk.getByRole('heading',{name:/Changes approved/}))

  await family.goto(base+'/my-parish/family')
  await button(family,'Request a correction').click()
  await dialog.getByLabel('Phone',{exact:true}).fill('202-555-0179')
  await dialog.getByLabel(/Why is a correction needed/).fill('The phone needs checking.')
  await button(dialog,'Review changes').click()
  await save('people.savePerson',{id:'p009',phone:'202-555-0101'})
  await click(family,'people.requestCorrection',button(dialog,'Submit correction for review'),409)
  await button(dialog,'Review latest details').click()
  assert.equal(await dialog.getByLabel('Phone',{exact:true}).inputValue(),'202-555-0179')
  await button(dialog,'Review changes').click()
  assert.match(await dialog.innerText(),/202-555-0101[\s\S]*202-555-0179/)
  await fits(family)
  assert.deepEqual(errors,[])
  console.log('Profile corrections passed with named family and office views, private response links, stale decisions, changed households and phone focus.')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
