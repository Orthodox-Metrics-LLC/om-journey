// All changes are confined to a temporary fictional parish. A second
// operator moves a person between selection and the first submit.
import assert from 'node:assert/strict'
import { mkdtemp,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-intake-scope-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'state.json')
const port = Number(process.env.CHMS_INTAKE_SCOPE_TEST_PORT || 5376)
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
  await page.addInitScript(() => sessionStorage.setItem('omj-chms-demo-role','secretary'))
  const errors = []
  page.on('pageerror',reason => errors.push(reason.message))
  const field = label => page.getByLabel(new RegExp('^'+label))
  const button = name => page.getByRole('button',{name,exact:true})
  const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  const count = async () => {
    const response = await page.request.get(base+'/api/chms/state',{headers:{'X-OM-Demo-Role':'administrator'}})
    return (await response.json()).state.collections.submissions.length
  }
  const move = async (id,householdId) => {
    const response = await page.request.post(base+'/api/chms/command',{headers:{'X-OM-Demo-Role':'administrator'},
      data:{action:'people.savePerson',commandId:'move-'+id,payload:{id,householdId,reason:'Fictional move'}}})
    assert.equal(response.status(),200)
  }
  const attempt = async (action,status,expected) => {
    const response = page.waitForResponse(r => r.url().endsWith('/api/chms/command'))
    await button(action).click()
    const sent = await response
    const data = await sent.json()
    assert.equal(sent.status(),status,data.error)
    assert.equal(sent.request().postDataJSON().payload.expectedHouseholdId,expected)
    if (status === 200) assert.equal(data.result.record.householdId,expected)
  }
  const change = async (field,value,accept) => {
    let warning = ''
    page.once('dialog',async dialog => {
      warning = dialog.message()
      await (accept ? dialog.accept() : dialog.dismiss())
    })
    await field.selectOption(value)
    assert.match(warning,/clear these answers|Discard your unsaved/)
  }

  await page.goto(base+'/forms/new')
  const initial = await count()
  await page.getByLabel('Form',{exact:true}).selectOption('form-office-inquiry')
  const office = field('Request concerns')
  await office.selectOption('p249')
  await field('Your question').fill('Question from the first household')
  await move('p249','h010')
  await attempt('Submit request',409,'h009')
  await page.getByText(/household or eligibility changed/).waitFor()
  assert.equal(await office.inputValue(),'')
  assert.ok(await button('Submit request').isDisabled())
  assert.equal(await count(),initial)
  await fits()
  await change(office,'p249',false)
  assert.equal(await office.inputValue(),'')
  assert.equal(await field('Your question').inputValue(),'Question from the first household')
  await change(office,'p249',true)
  assert.equal(await field('Your question').inputValue(),'')
  await field('Your question').fill('New question for this household')
  await attempt('Submit request',200,'h010')
  await page.waitForURL(/\/forms\/sub/)

  await page.goto(base+'/my-parish/requests/forms')
  await button('Switch to dark mode').click()
  const form = field('Parish form')
  const family = field('Family applicant')
  await form.selectOption('form-sunday-school')
  await family.selectOption('p243')
  await field('Sunday school ministry').selectOption('m005')
  await field('Class level').selectOption('Elementary')
  await field('School year').fill('2026–2027')
  await field('Emergency contact').fill('Fictional contact for the original family')
  await field('I am the parent').selectOption('true')
  await move('p243','h009')
  await attempt('Submit form for parish review',409,'h003')
  await page.getByText(/applicant is no longer available/).waitFor()
  assert.equal(await family.inputValue(),'')
  assert.equal(await family.locator('option[value="p243"]').count(),0)
  assert.equal(await count(),initial+1)
  await change(family,'p003',true)
  assert.equal(await field('Emergency contact').inputValue(),'')
  await fits()

  await form.selectOption('form-baptism-wedding')
  const sponsor = field('Sponsor in your family')
  assert.equal(await sponsor.locator('option[value="p009"]').count(),0)
  await sponsor.selectOption('p123')
  await field('Preparation').first().selectOption('Baptism')
  await field('Preferred date').fill('2026-11-20')
  await field('Preparation information').fill('Keep this part of the family draft')
  await move('p123','h009')
  await attempt('Submit form for parish review',409,'h003')
  await page.getByText(/clear this answer/).waitFor()
  assert.equal(await sponsor.locator('option:checked').innerText(),'Person no longer available')
  assert.equal(await field('Preparation information').inputValue(),'Keep this part of the family draft')
  assert.equal(await count(),initial+1)
  await sponsor.selectOption('')
  await attempt('Submit form for parish review',200,'h003')
  await page.locator('.mr-receipt').waitFor()
  await fits()
  assert.deepEqual(errors,[])
  console.log('PASS Household moves during staff questions, personal school forms and family sponsor selection')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
