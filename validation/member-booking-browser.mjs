// Separate parties for the same parish event, backed by a disposable demo.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(),'journey-member-booking-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime,'state.json')
const port = Number(process.env.CHMS_MEMBER_BOOKING_TEST_PORT || 5369)
const base = 'http://127.0.0.1:' + port
let server,browser
try {
  server = await createServer({cacheDir:join(runtime,'vite'),server:{host:'127.0.0.1',port,strictPort:true,hmr:false}})
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true,...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  const page = await browser.newPage({reducedMotion:'reduce',timezoneId:'America/Los_Angeles'})
  const errors = []
  page.on('pageerror',error => errors.push(error.message))
  await page.addInitScript(() => sessionStorage.setItem('omj-chms-demo-role','parishioner'))
  let sequence = 0
  async function submit(action,payload,role='parishioner') {
    const response = await page.request.post(base+'/api/chms/command',{headers:{'X-OM-Demo-Role':role},
      data:{action,payload,commandId:'member-booking-'+(++sequence)}})
    const {error} = await response.json()
    assert.equal(response.status(),200,error)
  }
  const book = (eventId,personId) => submit('events.register',{eventId,personId,participantIds:[personId],count:1})
  const button = (area,name) => area.getByRole('button',{name,exact:true})
  const school = page.locator('[data-plan="e014"]')
  const festival = page.locator('[data-plan="e002"]')
  const peter = school.getByRole('article',{name:/Peter/})
  const irene = school.getByRole('article',{name:/Irene/})
  const search = page.getByLabel('Search parish events')
  const review = page.locator('.member-booking-review')
  const receipt = page.locator('.member-booking-receipt')
  async function focused(target) {
    await target.waitFor()
    await page.waitForFunction(el => el === document.activeElement,await target.elementHandle(),{timeout:4000})
    assert.ok(await target.evaluate(el => {
      const {top,bottom} = el.getBoundingClientRect()
      return top >= 0 && bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth
    }),'Focus and page should fit the viewport')
  }
  async function begin(area,name='Cancel booking') {
    const trigger = button(area,name)
    await trigger.focus()
    await page.keyboard.press('Enter')
    await focused(button(area,'Go back'))
    assert.equal(await review.count(),1)
  }
  async function confirm(name='Yes, cancel booking') {
    await page.keyboard.press('Tab')
    await focused(button(review,name))
    await page.keyboard.press('Enter')
    await focused(receipt.getByRole('status'))
    await page.keyboard.press('Tab')
    await focused(button(receipt,'Done'))
    return receipt.innerText()
  }
  async function done(target) {
    await page.keyboard.press('Enter')
    await receipt.waitFor({state:'detached'})
    await focused(target)
  }
  for (const id of ['e025','e001','e013']) await book(id,'p009')
  for (const width of [320,1366]) {
    await book('e002','p009')
    await book('e014','p009')
    await book('e014','p249')
    await page.setViewportSize({width,height:width === 320 ? 700 : 800})
    await page.goto(base+'/my-parish/events')
    await button(page,width === 320 ? 'Switch to dark mode' : 'Switch to light mode').click()
    await page.evaluate(() => document.fonts.ready)
    await search.fill('Sunday school')
    await button(page,'Family bookings').click()
    await button(page,/^View my booking · Sunday school/).click()
    await focused(school.getByRole('link'))
    await begin(peter)
    assert.match(await review.innerText(),/Peter[\s\S]*Sunday school[\s\S]*12:00 PM/)
    assert.doesNotMatch(await review.innerText(),/Irene/)
    await page.keyboard.press('Enter')
    await focused(button(peter,'Cancel booking'))
    await begin(irene)
    await page.keyboard.press('Escape')
    await focused(button(irene,'Cancel booking'))
    await begin(peter)
    const first = await confirm()
    assert.match(first,/Booking cancelled[\s\S]*Peter[\s\S]*Sunday school[\s\S]*12:00 PM/)
    assert.doesNotMatch(first,/Irene/)
    assert.match(await irene.innerText(),/Confirmed/)
    assert.equal(await peter.count(),0)
    assert.equal(await school.locator('.member-booking-receipt').count(),1)
    await done(school.getByRole('link'))

    // Once the last party leaves, its plan group disappears. The receipt
    // remains between the preceding and following events, with a safe exit.
    await begin(irene)
    const last = await confirm()
    assert.match(last,/Irene[\s\S]*Sunday school/)
    assert.doesNotMatch(last,/Peter/)
    assert.equal(await school.count(),0)
    assert.deepEqual(await receipt.evaluate(el => [el.previousElementSibling.dataset.plan,el.nextElementSibling.dataset.plan]),['e001','e002'])
    assert.equal(await search.inputValue(),'Sunday school')
    assert.equal(await button(page,'All events').getAttribute('aria-pressed'),'true')
    assert.equal(page.url(),base+'/my-parish/events')
    await done(festival.getByRole('link'))

    await begin(festival,'Simulate fee payment')
    await page.keyboard.press('Escape')
    await focused(button(festival,'Simulate fee payment'))
    await begin(festival,'Simulate fee payment')
    assert.match(await review.innerText(),/\$15\.00[\s\S]*Peter[\s\S]*Parish festival/)
    const fee = await confirm('Confirm simulated payment')
    assert.match(fee,/Simulated payment recorded[\s\S]*Peter[\s\S]*Parish festival[\s\S]*No money moved/)
    await done(festival.getByRole('link'))
    await begin(festival)
    assert.match(await confirm(),/Simulated refund of \$15\.00 recorded/)
    await done(page.locator('[data-plan="e025"] a'))
  }
  await submit('events.register',{eventId:'e002',personId:'p009',householdId:'h009',participantIds:['p009','p249'],count:2})
  await submit('people.savePerson',{id:'p249',status:'inactive',reason:'Fictional change in eligibility'},'secretary')
  await page.reload()
  await begin(festival)
  for (const text of [await review.innerText(),await confirm()]) {
    assert.match(text,/Party of 2[\s\S]*Parish festival/)
    assert.doesNotMatch(text,/Peter|Irene|Iris009|p009|p249|h009/)
  }
  assert.deepEqual(errors,[])
  console.log('Member booking confirmations and receipt focus passed for separate parties, last cancellation, simulated fees and protected families at 320 and 1366px.')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime,{recursive:true,force:true})
}
