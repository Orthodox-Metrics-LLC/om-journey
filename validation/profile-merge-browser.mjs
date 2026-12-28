// Exercise the real desk and API in an isolated parish. All profiles and
// network interruptions are local to this run.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-profile-merge-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'parish.json')
let server, browser
try {
  const port = Number(process.env.OM_PROFILE_MERGE_TEST_PORT || 5320)
  const origin = 'http://127.0.0.1:' + port
  server = await createServer({ cacheDir: join(runtime, 'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const context = await browser.newContext({ viewport: { width: 1300, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' })
  await context.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, route => route.abort())
  const page = await context.newPage(), office = await context.newPage()
  const errors = [], checks = [], attempts = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    if (request.url().endsWith('/api/chms/merge-review')) checks.push({ role:request.headers()['x-om-demo-role'], ...request.postDataJSON() })
    if (request.url().endsWith('/api/chms/command') && request.postDataJSON().action === 'people.merge') attempts.push(request.postDataJSON())
  })
  await office.goto(origin + '/api/chms/health')
  const write = (action, payload) => office.evaluate(async ({ action, payload }) => {
    const response = await fetch('/api/chms/command', { method:'POST', headers: {
      'Content-Type':'application/json', 'X-OM-Demo-Role':'secretary', 'X-OM-Tenant':'1',
    }, body:JSON.stringify({ action, payload, commandId: crypto.randomUUID() }) })
    const data = await response.json()
    if (!response.ok) throw new Error(data.error)
    return data.result.record.id
  }, { action, payload })
  const profile = { householdId:'h009', firstName:'Eleni', lastName:'Example', birthDate:'1980-05-20' }
  const duplicate = await write('people.addPerson', { ...profile, email:'review.duplicate@example.invalid', tags:['Choir'] })
  const retained = await write('people.addPerson', { ...profile, email:'review.retained@example.invalid', emailConsent:true })

  const desk = page.locator('.bulk-desk')
  const button = name => page.getByRole('button', { name, exact:true })
  const reason = desk.getByRole('textbox', { name:'Approval reason' })
  const approve = desk.getByRole('checkbox', { name:/I verified this is one person/ })
  const refresh = button('Refresh comparison')
  const submit = desk.getByRole('button', { name:/^Merge into / })
  const reviewPath = '**/api/chms/merge-review'
  async function response(promise) {
    let timer
    try {
      const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('No reply from the local merge API')), 30_000) })
      return await Promise.race([promise, timeout])
    } finally { clearTimeout(timer) }
  }
  const go = async role => {
    await page.evaluate(role => sessionStorage.setItem('omj-chms-demo-role', role), role)
    await page.goto(origin + '/people/import')
  }
  const compare = async () => {
    await button('Compare profiles').click()
    await desk.getByRole('heading', { name:'Compare profiles' }).waitFor()
    assert.equal(await desk.getByRole('searchbox').count(), 2)
  }
  const select = async (label, id) => {
    const input = page.getByRole('searchbox', { name:label, exact:true })
    const finder = desk.locator('.bulk-finder').filter({ has:input })
    await input.fill(id)
    await finder.getByRole('button', { name:new RegExp('\\b' + id + '\\b') }).click()
    await button('Change ' + label.toLowerCase()).waitFor()
  }
  const from = id => select('Duplicate profile', id)
  const to = id => select('Profile to keep', id)
  const authorize = async () => {
    await reason.fill('Checked both entries with the fictional family.')
    await approve.check()
    assert.ok(await submit.isEnabled())
  }
  const dialog = async (control, accept) => {
    const answer = page.waitForEvent('dialog').then(async prompt => {
      const question = prompt.message()
      if (accept) await prompt.accept()
      else await prompt.dismiss()
      return question
    })
    await control.click()
    assert.match(await answer, /Discard your merge review/)
  }
  const fits = async () => {
    assert.equal(new URL(page.url()).pathname, '/people/import')
    assert.equal(new URL(page.url()).search, '')
    const overflow = await desk.evaluate(root => [document.documentElement, root, ...root.querySelectorAll('.bulk-diff dd, .bulk-picked')]
      .filter(node => node.scrollWidth > node.clientWidth + 2).map(node => node.className || node.nodeName))
    assert.deepEqual(overflow, [], 'Comparison must fit a narrow phone')
  }

  await page.goto(origin + '/api/chms/health')
  await go('parishioner')
  await page.getByText('This workspace requires parish staff permissions.').waitFor()
  assert.equal(await desk.count(), 0)
  await go('secretary')
  await desk.getByRole('heading', { name:'Import people' }).waitFor()
  assert.equal(await button('Compare profiles').count(), 0)
  assert.equal(checks.length, 0)

  await go('administrator')
  await compare()
  await from('p129')
  await to('p172')
  await desk.getByText(/priest to reconcile/).waitFor()
  assert.doesNotMatch(await desk.innerText(), /FICTIONAL-OMR|St\. George|St\. Nicholas|Plot 9/)
  assert.equal(await approve.count(), 0)
  await button('Back to import').click()
  await compare()
  await from('p249')
  await to('p009')
  await desk.getByText(/related to each other/).waitFor()
  await button('Swap profiles').click()
  await desk.getByText(/belongs to a parish account/).waitFor()
  assert.equal(await submit.count(), 0)
  assert.ok(checks.length >= 3 && checks.every(check => check.role === 'administrator'))

  // Interrupt a real comparison. No controls until a fresh, matching reply.
  await button('Back to import').click()
  await compare()
  await from(duplicate)
  await desk.getByText(/Possible matches/).waitFor()
  await page.route(reviewPath, route => route.abort('failed'), { times:1 })
  await to(retained)
  await refresh.waitFor()
  assert.equal(await submit.count(), 0)
  await page.route(reviewPath, async route => {
    const original = await route.fetch()
    const partial = await original.json()
    delete partial.addedTags
    await route.fulfill({ json:partial })
  }, { times:1 })
  await refresh.click()
  await desk.getByText(/The comparison changed/).waitFor()
  assert.equal(await approve.count(), 0)
  await refresh.click()
  await reason.waitFor()
  assert.ok(await approve.isDisabled())
  assert.match(await desk.innerText(), /Tags to carry over · Choir/)
  await authorize()
  await reason.fill('Rechecked both entries')
  assert.ok(!await approve.isChecked() && await submit.isDisabled())
  await approve.check()
  await dialog(button('Swap profiles'), false)
  assert.ok(await approve.isChecked())
  await dialog(button('Swap profiles'), true)
  await reason.waitFor()
  assert.equal(await reason.inputValue(), '')
  assert.ok(!await approve.isChecked() && await submit.isDisabled())
  assert.equal(await submit.innerText(), 'Merge into ' + duplicate)
  await authorize()
  await dialog(button('Change duplicate profile'), true)
  assert.equal(await submit.count(), 0)
  await from(retained)
  await reason.waitFor()
  assert.equal(await reason.inputValue(), '')
  assert.ok(!await approve.isChecked() && await submit.isDisabled())

  // A late verdict for a safe pair must not replace a newer refusal.
  const held = Promise.withResolvers(), release = Promise.withResolvers(), delivered = Promise.withResolvers()
  await page.route(reviewPath, async route => {
    const response = await route.fetch()
    held.resolve(await response.json())
    await release.promise
    try { await route.fulfill({ response }) } finally { delivered.resolve() }
  }, { times:1 })
  await button('Swap profiles').click()
  try {
    assert.equal((await response(held.promise)).allowed, true)
    await button('Change duplicate profile').click()
    await from('p249')
    await desk.getByText(/For a child/).waitFor()
  } finally { release.resolve() }
  await response(delivered.promise)
  assert.equal(await submit.count(), 0)
  assert.equal(attempts.length, 0)

  await go('priest')
  await compare()
  await page.setViewportSize({ width:320, height:740 })
  await from(duplicate)
  await to(retained)
  await reason.waitFor()
  assert.deepEqual(checks.at(-1), { role:'priest', sourceId:duplicate, targetId:retained })
  await fits()
  await button('Switch to dark mode').click()
  await button('Switch to light mode').waitFor()
  await page.setViewportSize({ width:375, height:740 })
  await fits()

  // A change made from the second tab invalidates the existing approval.
  await authorize()
  await write('people.savePerson', { id:retained, firstName:'Helena' })
  const refused = page.waitForResponse(res => res.url().endsWith('/api/chms/command') && res.status() === 409)
  await submit.click()
  await refused
  await refresh.waitFor()
  assert.equal(await submit.count(), 0)
  assert.equal(await approve.count(), 0)
  await refresh.click()
  await desk.getByText('Helena Example', { exact:true }).waitFor()
  await reason.waitFor()
  assert.ok(!await approve.isChecked() && await submit.isDisabled())
  await fits()

  // The server commits but its response never reaches the browser. A retry
  // must use the original key and cannot create a second merge or approval.
  await authorize()
  const lost = Promise.withResolvers()
  await page.route('**/api/chms/command', async route => {
    const response = await route.fetch()
    lost.resolve(response.status())
    await route.abort('failed')
  }, { times:1 })
  await submit.click()
  assert.equal(await response(lost.promise), 200)
  await button('Retry merge').waitFor()
  assert.equal(await refresh.count(), 0)
  assert.equal(await submit.count(), 0)
  assert.ok(await reason.isDisabled() && await button('Swap profiles').isDisabled())
  await button('Retry merge').click()
  await desk.getByRole('heading', { name:'Profiles merged' }).waitFor()
  assert.equal(attempts.length, 3)
  assert.notEqual(attempts[0].commandId, attempts[1].commandId)
  assert.deepEqual(attempts[1], attempts[2])
  assert.ok(attempts[1].payload.expectedRevision > attempts[0].payload.expectedRevision)
  await desk.getByRole('link', { name:'Open Helena Example' }).click()
  await page.waitForURL(origin + '/people/' + retained)
  await page.locator('.family-profile h1').waitFor()
  const result = await office.evaluate(async ids => {
    const { state } = await (await fetch('/api/chms/state', { headers:{ 'X-OM-Demo-Role':'administrator' } })).json()
    const person = state.collections.people.find(row => row.id === ids.retained)
    return { removed:!state.collections.people.some(row => row.id === ids.duplicate),
      email:person.email, consent:person.emailConsent, tags:person.tags,
      approvals:state.audit.filter(row => row.action === 'people.merge').map(row => row.recordIds) }
  }, { duplicate, retained })
  assert.deepEqual(result, { removed:true, email:'review.retained@example.invalid', consent:true, tags:['Choir'], approvals:[[duplicate,retained]] })
  assert.deepEqual(errors, [])
  console.log('PASS role-scoped profile merge, protected identities, changed choices, stale and interrupted reviews, phone layouts and retrying one approval')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime, { recursive:true, force:true })
}
