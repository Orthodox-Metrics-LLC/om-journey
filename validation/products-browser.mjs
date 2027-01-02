// Exercise both the LAN and canonical origins without reaching a live service.
// A separate document stands in for Journey's account page in both cases.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-products-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
const port = Number(process.env.OM_PRODUCTS_TEST_PORT || 5468)
const origin = 'http://127.0.0.1:' + port
const journey = 'https://apps.orthodoxplatform.com'
const target = journey + '/my-products'
let server, browser
try {
  server = await createServer({ cacheDir: join(runtime, 'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const context = await browser.newContext({ viewport: { width: 1366, height: 800 }, reducedMotion: 'reduce', serviceWorkers: 'block' })
  const requests = [], errors = []
  // Vite injects a development socket on the page origin even with HMR off.
  // Acknowledge it in the browser instead of connecting to the hosted origin.
  await context.routeWebSocket('**/*', socket => socket.send(JSON.stringify({ type: 'connected' })))
  await context.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === origin) return route.continue()
    if (url.origin === journey && !url.pathname.startsWith('/my-products') &&
        (!url.pathname.startsWith('/api/') || url.pathname.startsWith('/api/chms/'))) {
      // Serve the exact same demo assets and fictional API at the simulated
      // HTTPS origin. Never follow a redirect out of the local test server.
      const response = await route.fetch({
        url: origin + url.pathname + url.search, maxRedirects: 0,
        headers: { ...request.headers(), host: new URL(origin).host, origin },
      })
      return route.fulfill({ response })
    }
    requests.push(request)
    if (request.url() !== target || !request.isNavigationRequest()) return route.abort()
    return route.fulfill({ contentType: 'text/html', body: '<h1>Account stand-in</h1>' })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => errors.push(error.message))
  const role = page.getByLabel('ChMS role preview')
  const button = name => page.getByRole('button', { name, exact: true })
  const link = root => root.getByRole('link', { name: 'My products', exact: true })
  const nav = link(page.getByRole('navigation', { name: 'Main navigation' }))
  const result = link(page.getByRole('dialog'))
  const search = page.getByLabel('Search workspaces', { exact: true })
  const verify = async entry => {
    await entry.waitFor()
    assert.equal(await entry.getAttribute('href'), new URL(page.url()).origin === journey ? '/my-products' : target)
    assert.equal(await entry.getAttribute('referrerpolicy'), 'no-referrer')
    assert.match(await entry.innerText(), /Orthodox Metrics account/)
    assert.ok(await entry.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().height >= 44))
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  }
  const launch = async action => {
    const count = requests.length
    await action()
    await page.waitForURL(target)
    await page.getByRole('heading', { name: 'Account stand-in' }).waitFor()
    assert.equal(context.pages().length, 1)
    assert.equal(await page.evaluate(() => document.referrer), '')
    assert.equal(requests.length, count + 1)
    const request = requests.at(-1)
    assert.equal(request.url(), target)
    assert.equal(request.method(), 'GET')
    assert.equal(request.postData(), null)
    const headers = await request.allHeaders()
    for (const key of ['referer', 'authorization', 'x-om-demo-role', 'x-om-tenant', 'cookie']) assert.equal(headers[key], undefined)
  }

  await page.goto(origin + '/parish')
  await nav.waitFor()
  const roles = await role.locator('option').evaluateAll(options => options.map(option => option.value))
  assert.ok(roles.includes('parishioner') && roles.length >= 9)
  for (const value of roles) {
    if (await role.inputValue() !== value) {
      const loaded = page.waitForResponse(res => res.url() === origin + '/api/chms/state' && res.request().headers()['x-om-demo-role'] === value)
      await role.selectOption(value)
      await loaded
    }
    await verify(nav)
    await page.keyboard.press('Control+k')
    await search.fill('My products')
    await verify(result)
    await search.press('Escape')
  }
  assert.equal(requests.length, 0, 'switching roles and searching never contact the hosted account')

  await page.setViewportSize({ width: 320, height: 650 })
  await role.selectOption('parishioner')
  await page.locator('.member-area').waitFor()
  await button('Switch to dark mode').click()
  await button('Open navigation').click()
  await verify(nav)
  await launch(() => nav.click())

  await page.goto(origin + '/my-parish/family?draft=fictional#profile')
  await button('Search parish').click()
  await search.fill('prod')
  await search.press('Enter')
  assert.ok(await result.evaluate(el => document.activeElement === el), 'partial search should focus the account link first')
  await result.press('ArrowUp')
  assert.ok(await search.evaluate(el => document.activeElement === el))
  for (const query of ['Where are my products?', 'OM products', 'purchased apps', 'sign in']) {
    await search.fill(query)
    await verify(result)
  }
  await launch(() => search.press('Enter'))

  // Native links still invoke the editor's existing beforeunload protection.
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(origin + '/parish')
  await role.selectOption('administrator')
  await page.locator('.parish-home').waitFor()
  await page.goto(origin + '/overview')
  await verify(nav)
  await page.goto(origin + '/people/welcome')
  const name = page.getByLabel(/^First name/)
  await name.click()
  await name.fill('Fictional draft')
  const dismiss = page.waitForEvent('dialog').then(async dialog => {
    assert.equal(dialog.type(), 'beforeunload')
    await dialog.dismiss()
  })
  await nav.click({ noWaitAfter: true })
  await dismiss
  assert.equal(await name.inputValue(), 'Fictional draft')
  assert.equal(requests.length, 2)
  page.once('dialog', dialog => dialog.accept())
  await launch(() => nav.press('Enter'))

  await page.goto(journey + '/parish?draft=fictional#queue')
  await verify(nav)
  await role.selectOption('parishioner')
  await page.locator('.member-area').waitFor()
  await verify(nav)
  await page.keyboard.press('Control+k')
  await search.fill('My products')
  await verify(result)
  assert.equal(requests.length, 3, 'the role picker and search never request the account page')
  await launch(() => search.press('Enter'))
  await page.goto(journey + '/parish')
  await launch(() => nav.click())
  assert.deepEqual(errors, [])
  console.log('PASS My products on LAN and simulated hosted Journey, full same-tab navigation, all roles, keyboard, drafts and no demo data')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime, { recursive: true, force: true })
}
