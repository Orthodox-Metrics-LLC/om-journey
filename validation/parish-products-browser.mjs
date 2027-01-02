// Run after build. All documents, popups and assets come from dist or from
// the fictional messages below. There is no parish server or sign-in service.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const apps = 'https://apps.orthodoxplatform.com'
const home = apps + '/my-products'
const portal = 'https://orthodoxmetrics.com'
const access = portal + '/portal/journey-access'
const login = portal + '/api/auth/oidc/orthodoxmetrics/start?next=%2Fdashboard%2Fjourney-access'
const cemetery = apps + '/apps/cemetery/api/context?churchId=145'
const unrelated = 'https://unrelated.invalid/'
const dist = new URL('../dist/', import.meta.url)
const html = await readFile(new URL('index.html', dist), 'utf8')
const accountWindow = `<!doctype html><meta name="referrer" content="no-referrer"><title>Fictional sign-in window</title>
  <script>
    window.inbox = []
    addEventListener('message', event => {
      inbox.push({ origin: event.origin, fromOpener: event.source === window.opener, body: event.data })
      if (event.data?.type === 'om.products.request') window.recordIntent(event.data.intent)
    })
  </script>`
const parish = 'Fictional Harbor Parish'
const records = { key: 'om-records', actions: ['open', 'baptism'], counts: { baptism: 48, marriage: 6, funeral: 0 } }
const profile = {
  type: 'om.products.list', userId: 81, churchId: 145, parish, partial: false,
  products: [records, { key: 'om-cemetery', actions: ['open', 'map'] }],
}

const executablePath = process.env.CHMS_CHROMIUM_PATH
const browser = await chromium.launch({
  headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }),
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
})
try {
  const context = await browser.newContext({ viewport: { width: 320, height: 720 }, serviceWorkers: 'block', reducedMotion: 'reduce' })
  context.setDefaultTimeout(8000)
  const errors = [], visits = [], intents = []
  await context.exposeFunction('recordIntent', intent => { intents.push(intent) })
  await context.addCookies([{ name: 'cemFixture', value: 'present', domain: new URL(apps).hostname,
    path: '/apps/cemetery/api', secure: true, httpOnly: true, sameSite: 'Strict' }])
  context.on('page', tab => tab.on('pageerror', error => errors.push(error.message)))
  await context.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const headers = request.headers()
    if (url.href === login && request.method() === 'GET' && request.isNavigationRequest()) {
      assert.ok(!headers.authorization && !headers.referer && !headers['x-om-demo-role'])
      visits.push(login)
      return route.fulfill({ contentType: 'text/html', body:
        '<meta name="referrer" content="no-referrer"><script>location.replace(' + JSON.stringify(access) + ')</script>' })
    }
    if (request.method() === 'GET' && !url.search && !headers.authorization &&
        !headers['x-om-demo-role'] && !headers['x-om-tenant']) {
      if (url.href === home) return route.fulfill({ contentType: 'text/html', body: html })
      if (url.origin === apps && /^\/(?:assets\/[\w.-]+|favicon\.svg)$/.test(url.pathname)) {
        return route.fulfill({ path: fileURLToPath(new URL(url.pathname.slice(1), dist)) })
      }
      if ([access, unrelated].includes(url.href) && request.isNavigationRequest()) {
        if (headers.referer) errors.push('Referrer sent to the account window')
        visits.push(url.href)
        return route.fulfill({ contentType: 'text/html', body: accountWindow })
      }
    }
    errors.push('Unexpected request ' + request.method() + ' ' + url.origin + url.pathname)
    return route.abort()
  })
  const page = await context.newPage()
  await page.addInitScript(() => {
    sessionStorage.setItem('omj-chms-demo-role', 'treasurer')
    window.replies = 0
    addEventListener('message', event => { if (event.data?.type === 'om.products.list') window.replies++ })
  })
  const button = name => page.getByRole('button', { name })
  const connect = button(/Connect parish account/i)
  const baptism = button(/Baptisms/i)
  const map = button(/Cemetery map/i)
  const fits = async width => {
    await page.setViewportSize({ width, height: 780 })
    await page.evaluate(() => document.fonts.ready)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Overflow at ' + width)
  }
  const popup = async action => {
    const [tab] = await Promise.all([page.waitForEvent('popup'), action()])
    await tab.waitForURL(access)
    await tab.waitForFunction(() => Array.isArray(window.inbox))
    return tab
  }
  const send = (tab, data) => tab.evaluate(([message, target]) => window.opener.postMessage(message, target), [data, apps])
  const nonces = new Set()
  const request = async (tab, intent = { intent: 'list' }) => {
    if (intent.intent === 'list') await send(tab, { type: 'om.products.ready' })
    await tab.waitForFunction(() => window.inbox.length)
    const messages = await tab.evaluate(() => window.inbox)
    const { nonce } = messages[0].body
    assert.match(nonce, /^[a-f0-9-]{36}$/)
    assert.ok(!nonces.has(nonce), 'each connection gets a fresh nonce')
    nonces.add(nonce)
    assert.deepEqual(messages, [{ origin: apps, fromOpener: true, body: { type: 'om.products.request', nonce, ...intent } }])
    return nonce
  }
  const reject = async (tab, nonce) => {
    const count = await page.evaluate(() => window.replies)
    await send(tab, { ...profile, nonce })
    // Wait for an actual message delivery before asserting that it was ignored.
    await page.waitForFunction(before => window.replies > before, count, { polling: 25 })
    assert.equal(await page.getByText(parish, { exact: false }).count(), 0)
    assert.equal(await map.count(), 0)
  }
  await page.goto(home)
  await connect.waitFor()
  await fits(320)
  assert.equal(context.pages().length, 1)
  assert.deepEqual(visits, [])
  assert.deepEqual(errors, [])
  assert.equal(await page.getByLabel('ChMS role preview').count(), 0)
  assert.equal(await baptism.count(), 0)

  // Suppress one window, then use actual browser popups for every exchange.
  await page.evaluate(() => {
    const open = window.open
    window.open = () => { window.open = open; return null }
  })
  await connect.click()
  await page.getByText(/blocked|allow pop.?ups/i).first().waitFor()
  assert.deepEqual(visits, [])
  const closed = await popup(() => connect.click())
  await closed.close()
  await page.getByText(/account window closed/i).first().waitFor()
  const main = await popup(() => connect.click())
  const nonce = await request(main)
  const other = await popup(() => page.evaluate(url => { window.open(url, '_blank') }, access))
  await reject(other, nonce) // right origin, wrong window
  await other.close()
  await reject(main, '00000000-0000-4000-8000-000000000000')
  // A scripted navigation keeps the original opener and the same WindowProxy.
  const move = async url => {
    await main.evaluate(destination => window.location.replace(destination), url)
    await main.waitForURL(url)
  }
  await move(unrelated)
  await reject(main, nonce) // same WindowProxy, wrong origin
  await move(access)
  await send(main, { ...profile, nonce })
  await baptism.waitFor()
  await map.waitFor()
  await page.getByText(parish, { exact: false }).first().waitFor()
  assert.match(await baptism.innerText(), /48/)
  assert.equal(await page.getByRole('heading', { name: /Importer|Book App/i }).count(), 0)
  assert.equal(await button(/Marriages|Funerals|Import|Book App/i).count(), 0)
  await fits(320)
  await fits(1366)

  // Only allow a single context read after the portal is ready. The default
  // route above rejects any prefetch, duplicate or unexpected query field.
  const session = { registeredTenants: true, churchId: 145, user: { id: 81 } }
  const visitMap = async (response, permitted) => {
    const action = await popup(() => map.click())
    const before = intents.length
    let release
    const held = new Promise(resolve => { release = resolve })
    await page.route(cemetery, async route => route.fulfill(await held), { times: 1 })
    const [check] = await Promise.all([
      page.waitForRequest(cemetery), send(action, { type: 'om.products.ready' }),
    ])
    assert.equal(check.method(), 'GET')
    assert.equal(check.frame(), page.mainFrame())
    const headers = await check.allHeaders()
    assert.equal(headers.cookie, 'cemFixture=present')
    for (const key of ['referer', 'authorization', 'x-om-demo-role', 'x-om-tenant']) assert.equal(headers[key], undefined)
    assert.deepEqual(await action.evaluate(() => window.inbox), [], 'wait for the context response before requesting a launch')
    if (!permitted) {
      const closed = action.waitForEvent('close')
      release(response)
      await closed
      await page.getByRole('status').filter({ hasText: /different account or parish/i }).waitFor()
      assert.equal(intents.length, before, 'an account or parish mismatch must never launch Cemetery')
      return
    }
    release(response)
    const openNonce = await request(action, {
      intent: 'open', userId: profile.userId, churchId: profile.churchId, product: 'om-cemetery', action: 'map',
    })
    await send(action, { type: 'om.products.opening', nonce: openNonce })
    await page.getByText(/Opened in a new tab/i).first().waitFor()
    await action.close()
  }
  assert.deepEqual(errors, [], 'no Cemetery prefetch on sign-in')
  await visitMap({ json: session }, true)
  await visitMap({ status: 401, json: {} }, true)
  const refresh = await popup(() => button(/Refresh/i).click())
  const next = await request(refresh)
  await reject(refresh, nonce) // a replay from the first connection
  await send(refresh, { ...profile, products: [records], nonce: next })
  await map.waitFor({ state: 'detached' })
  await baptism.waitFor()
  assert.equal(page.url(), home)
  const stored = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, history.state]))
  for (const value of [parish, ...nonces]) assert.ok(!stored.includes(value))
  await page.reload()
  await connect.waitFor()
  assert.equal(await baptism.count(), 0)
  assert.deepEqual(visits, [login, access, login, access, access, unrelated, access, access, access, access])
  const afterReload = visits.length
  const existing = await popup(() => button(/Use an existing portal session/i).click())
  const existingNonce = await request(existing)
  await send(existing, { ...profile, nonce: existingNonce })
  await map.waitFor()
  assert.deepEqual(visits.slice(afterReload), [access], 'the existing session bypasses fresh sign-in')
  await visitMap({ json: { ...session, user: { id: 82 } } }, false)
  await visitMap({ json: { ...session, churchId: 146 } }, false)
  assert.deepEqual(visits.slice(afterReload), [access, access, access])
  assert.deepEqual(intents, ['list', 'open', 'open', 'list', 'list'])
  assert.deepEqual(errors, [])
  console.log('PASS Journey fresh and existing sessions, popup guards, product scope, refresh, Cemetery context and demo isolation')
} finally {
  await browser.close()
}
