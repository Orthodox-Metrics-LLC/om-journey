// One disposable parish. No real addresses, delivery or accounts.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-preferences-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'state.json')
const port = Number(process.env.CHMS_PREFERENCE_TEST_PORT || 5361)
const base = 'http://127.0.0.1:' + port
let server, browser
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const errors = [], writes = []
  const open = async (path,role = 'parishioner',width = 320) => {
    const page = await browser.newPage({viewport:{width,height:850},reducedMotion:'reduce'})
    page.setDefaultTimeout(18000)
    page.on('pageerror',error => errors.push(error.message))
    page.on('request',request => {
      if (request.url().endsWith('/api/chms/command') && request.postDataJSON().action === 'people.preferences') writes.push(request.postDataJSON())
    })
    await page.addInitScript(({role,width}) => {
      sessionStorage.setItem('omj-chms-demo-role',role)
      if (width < 400) localStorage.setItem('omj-theme','dark')
    },{role,width})
    await page.goto(base + path)
    return page
  }
  const button = (tab,name) => tab.getByRole('button',{name,exact:true})
  const field = (tab,name) => tab.getByLabel(name,{exact:true})
  const fits = async tab => {
    await tab.evaluate(() => document.fonts.ready)
    assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1 &&
      [...document.querySelectorAll('.preference-review, .mf-editor')].every(node => node.scrollWidth <= node.clientWidth + 1)))
  }
  const save = async (tab,label,status = 200,action = 'people.preferences') => {
    const response = tab.waitForResponse(res => res.url().endsWith('/api/chms/command') && res.request().postDataJSON().action === action)
    await button(tab,label).click()
    const result = await response
    const data = await result.json()
    assert.equal(result.status(),status,data.error)
    if (status === 200) return data.state.collections.people.find(person => person.id === 'p009')
  }
  const review = async tab => {
    await tab.locator('.preference-review h3').waitFor()
    await fits(tab)
    return tab.locator('.preference-review').innerText()
  }
  const messages = await open('/communications/preferences')
  const family = await open('/my-parish/family','parishioner',1120)
  let sequence = 0
  const office = async fields => {
    const result = await family.request.post(base+'/api/chms/command',{
      headers:{'X-OM-Demo-Role':'secretary'},data:{commandId:'office-pref-'+ ++sequence,
        action:'people.savePerson',payload:{id:'p009',...fields}},
    })
    assert.equal(result.status(),200,(await result.json()).error)
  }
  // One tab edits SMS. The other withdraws directory and email sharing.
  const sms = field(messages,'Consent to parish SMS')
  await sms.selectOption('true')
  await button(family,'Privacy settings').click()
  const dialog = family.getByRole('dialog',{name:'Privacy settings'})
  const check = name => dialog.getByRole('checkbox',{name})
  await check(/Parish directory/).uncheck()
  await check(/Parish email/).uncheck()
  await save(family,'Save privacy preferences')
  await save(messages,'Save communication consent',409)
  const changes = await review(messages)
  assert.match(changes,/Your edit turns it on/)
  assert.doesNotMatch(changes,/directory/i)
  assert.equal(await button(messages,'Save communication consent').count(),0)
  await button(messages,'Review my edits').click()
  assert.equal(await sms.inputValue(),'true')
  assert.equal(await field(messages,'Consent to parish email/newsletters').inputValue(),'false')
  assert.equal(writes.length,2)
  const result = await save(messages,'Save communication consent')
  assert.deepEqual([result.directoryVisible,result.emailConsent,result.smsConsent],[false,false,true])
  assert.ok(!('directoryVisible' in writes.at(-1).payload))
  await messages.close()

  // The profile submit must stop if staff replace the reviewed address.
  const profile = await open('/people/p009')
  await button(profile,'Preferences').click()
  const email = field(profile,'Consent to parish email')
  await email.selectOption('true')
  profile.once('dialog',prompt => prompt.dismiss())
  await button(profile,'Details').click()
  assert.equal(await email.inputValue(),'true')
  const latest = 'updated.contact@example.invalid'
  await office({email:latest})
  await save(profile,'Save preferences',409)
  const contacts = await review(profile)
  assert.match(contacts,/Updated contact/)
  assert.ok(contacts.includes(latest))
  assert.doesNotMatch(contacts,/fictional\.person9@/)
  await button(profile,'Review my edits').click()
  assert.equal(await email.inputValue(),'true')
  assert.ok((await profile.locator('.preference-form').innerText()).includes(latest))
  assert.equal((await save(profile,'Save preferences')).emailConsent,true)
  await profile.close()

  // Retry a failed refresh without applying stale values. A dropped write
  // response should reuse the receipt rather than create a second update.
  await family.setViewportSize({width:320,height:700})
  await family.reload()
  await button(family,'Privacy settings').click()
  await check(/Parish directory/).check()
  await office({directoryContactVisible:false})
  await family.route('**/api/chms/state',route => route.fulfill({status:503,json:{error:'Check failed'}}),{times:1})
  await save(family,'Save privacy preferences',409)
  await button(family,'Check again').click()
  assert.match(await review(family),/Name only visible/)
  await button(family,'Review my edits').click()
  assert.equal(await check(/Parish directory/).isChecked(),true)
  await family.route('**/api/chms/command',async route => {
    const response = await route.fetch()
    assert.equal(response.status(),200)
    await route.abort('failed')
  },{times:1})
  await button(family,'Save privacy preferences').click()
  await dialog.getByText(/couldn’t confirm your changes/).waitFor()
  const confirmed = await save(family,'Save privacy preferences')
  assert.equal(confirmed.directoryVisible,true)
  assert.deepEqual(writes.at(-1),writes.at(-2))
  await dialog.waitFor({state:'hidden'})

  // The original household cannot retry a child's edit after a move.
  await family.getByRole('button',{name:/Irene Iris009.*Child/}).click()
  await button(family,'Privacy settings').click()
  await check(/Text messages/).check()
  await office({id:'p249',householdId:'h010'})
  await save(family,'Save privacy preferences',403)
  await dialog.waitFor({state:'hidden'})
  await family.getByText(/Privacy settings closed/).waitFor()
  assert.equal(await family.getByRole('button',{name:/Irene Iris009.*Child/}).count(),0)

  // The full staff editor also carries the original consent version.
  const staff = await open('/people/p009','secretary',1200)
  await button(staff,'Edit').click()
  await field(staff,'Staff registration notes').fill('Keep this fictional edit')
  await office({emailConsent:false})
  await family.close()
  await save(staff,'Save person profile',409,'people.savePerson')
  await button(staff,'Review updated profile').click()
  assert.equal(await field(staff,'Staff registration notes').inputValue(),'Keep this fictional edit')
  assert.equal(await field(staff,'Email consent').inputValue(),'false')
  const kept = await save(staff,'Save person profile',200,'people.savePerson')
  assert.equal(kept.emailConsent,false)
  assert.equal(kept.staffNotes,'Keep this fictional edit')
  assert.doesNotMatch(JSON.stringify(writes),/@|202-555|Peter|Iris009/)
  assert.deepEqual(errors,[])
  console.log('Preferences passed across Messages, People, My Parish and staff edits, including scope, conflicts and retries.')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
