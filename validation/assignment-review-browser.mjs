// Separate views of one disposable fictional parish. No calls beyond this server.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-assignment-review-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'fictional.json')
const port = Number(process.env.CHMS_ASSIGNMENT_REVIEW_PORT || 5456)
const base = 'http://127.0.0.1:' + port
const duty = '/ministries/m001/assignments/as001'
let browser, server
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const errors = []
  const open = async (role,path,width) => {
    const page = await browser.newPage({ viewport:{width,height:812}, reducedMotion:'reduce' })
    page.setDefaultTimeout(20000)
    page.on('pageerror',error => errors.push(error.message))
    await page.addInitScript(value => sessionStorage.setItem('omj-chms-demo-role',value),role)
    await page.route('**/*',route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort())
    await page.goto(base + path)
    await page.getByLabel('ChMS role preview').waitFor()
    return page
  }
  const button = (area,name) => area.getByRole('button',{name,exact:true})
  const checkConfirmation = async (page,trigger,question,submit='Save response',cancel='Cancel') => {
    const opener = button(page,trigger)
    const group = page.getByRole('group',{name:question})
    const focused = node => node.and(page.locator(':focus')).waitFor()
    await opener.press('Enter')
    await focused(group)
    const label = await group.getAttribute('aria-labelledby')
    assert.ok(label)
    for (const action of [submit,cancel]) {
      await page.keyboard.press('Tab')
      const control = button(group,action)
      await focused(control)
      assert.equal(await control.getAttribute('aria-describedby'),label)
    }
    await page.keyboard.press('Enter')
    await focused(opener)
    await page.keyboard.press('Enter')
    await focused(group)
    await page.keyboard.press('Escape')
    await focused(opener)
    assert.equal(await group.count(),0)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  const save = async (page,target,version,status,match) => {
    const response = page.waitForResponse(r => r.url() === base + '/api/chms/command' && r.request().postDataJSON().action === 'ministries.respond')
    await target.click()
    const reply = await response
    const sent = reply.request().postDataJSON().payload
    assert.equal(sent.expectedResponseVersion,version)
    assert.equal(sent.expectedStatus,status)
    const data = await reply.json()
    if (typeof match === 'string') {
      assert.equal(reply.status(),200,data.error)
      assert.equal(data.result.record.status,match)
      assert.equal(data.result.record.responseVersion,version+1)
      return data.result.record
    }
    assert.equal(reply.status(),409)
    assert.match(data.error,match)
    await page.getByText(data.error,{exact:true}).waitFor()
    await button(page,'Review latest assignment').waitFor()
    assert.equal(await button(page,'Save response').count(),0)
    assert.equal(await button(page,'Assign replacement').count(),0)
    assert.equal(await page.getByRole('dialog').count(),0)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  const refresh = async page => {
    const next = page.waitForResponse(r => r.url() === base + '/api/chms/state')
    await button(page,'Review latest assignment').click()
    const data = await (await next).json()
    await button(page,'Review latest assignment').waitFor({state:'hidden'})
    return data.state.collections.assignments
  }

  // The leader's confirmation was open when Peter declined from his phone.
  const leader = await open('ministry_leader',duty,1320)
  await checkConfirmation(leader,'Record acceptance',/Confirm this assignment for Peter Iris009/)
  await checkConfirmation(leader,'Record decline',/Record a decline for Peter Iris009/)
  await button(leader,'Record acceptance').click()
  const home = await open('parishioner','/parish',320)
  const personal = ['I can’t make it',/Your ministry leader will see that you need cover/, 'Decline invitation','Go back']
  await checkConfirmation(home,...personal)
  await button(home,'I can’t make it').click()
  const member = await open('parishioner',duty,320)
  await checkConfirmation(member,'I can’t serve',/Record a decline for Peter Iris009/)
  await member.keyboard.press('Tab')
  assert.equal(await button(member,'Request a substitute').evaluate(node => node === document.activeElement),true)
  await member.setViewportSize({width:375,height:812})
  await member.goto(base+'/my-parish/serve')
  await checkConfirmation(member,...personal)
  await button(member,'I can’t make it').click()
  await save(member,button(member,'Decline invitation'),0,'pending','declined')
  await save(leader,button(leader,'Save response'),0,'pending',/invitation was declined/)
  assert.equal((await refresh(leader)).find(row => row.id === 'as001').status,'declined')
  await leader.getByText('Find cover',{exact:true}).waitFor()

  // A fresh decision after speaking to the volunteer is allowed. An old
  // invitation on another device cannot reverse it.
  await button(leader,'Record acceptance').click()
  await save(leader,button(leader,'Save response'),1,'declined','accepted')
  await save(home,button(home,'Decline invitation'),0,'pending',/invitation was accepted/)
  await refresh(home)
  await home.getByText('Your next service',{exact:true}).waitFor()

  // A cancellation in the second action area must also review the new request.
  await button(leader,'Cancel assignment').click()
  await member.goto(base + duty)
  await save(member,button(member,'Request a substitute'),2,'accepted','substitute_requested')
  await save(leader,button(leader.getByRole('dialog'),'Cancel assignment'),2,'accepted',/substitute was requested/)
  await refresh(leader)
  await leader.getByLabel(/Replacement volunteer/).selectOption('p001')

  // An earlier cover selection is invalid even when a newer request brings the
  // duty back to the same status. Do not disclose replacement details to Peter.
  const office = await open('administrator',duty,375)
  await save(office,button(office,'Keep original assignment'),3,'substitute_requested','accepted')
  await member.reload()
  await save(member,button(member,'Request a substitute'),4,'accepted','substitute_requested')
  await save(leader,button(leader,'Assign replacement'),3,'substitute_requested',/substitute was requested/)
  const latest = await refresh(leader)
  assert.ok(!latest.some(row => row.replacesAssignmentId === 'as001'))
  assert.equal(await leader.getByLabel(/Replacement volunteer/).inputValue(),'')
  await leader.getByLabel(/Replacement volunteer/).selectOption('p001')
  const original = await save(leader,button(leader,'Assign replacement'),5,'substitute_requested','substituted')
  assert.ok(original.replacementAssignmentId)
  await member.reload()
  await member.getByText('Duty reassigned',{exact:true}).waitFor()
  assert.equal(await member.getByRole('link',{name:/Open replacement/}).count(),0)
  assert.deepEqual(errors,[])
  console.log('PASS Keyboard confirmation and return, concurrent volunteer reply, intentional change, cancellation and fresh cover review after a repeated request.')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
