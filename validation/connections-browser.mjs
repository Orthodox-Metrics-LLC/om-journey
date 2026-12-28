// Connected services should disclose work, never mirror private source records.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const runtime = await mkdtemp(join(tmpdir(), 'journey-services-'))
process.env.OM_CHMS_STORAGE_PATH = join(runtime, 'state.json')
let server, browser
try {
  const port = Number(process.env.OM_CONNECTIONS_TEST_PORT || 5265)
  const origin = 'http://127.0.0.1:' + port
  server = await createServer({ cacheDir: join(runtime, 'vite'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } })
  await server.listen()
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' }) })
  const page = await browser.newPage({ viewport: { width: 1360, height: 920 }, reducedMotion: 'reduce' })
  const errors = [], reads = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', req => {
    if (/\/api\/chms\/(actions|remembrance)$/.test(req.url())) reads.push([req.url().split('/').at(-1), req.headers()['x-om-demo-role']])
  })
  const workspace = page.locator('.cs-page')
  const rolePicker = page.getByLabel('ChMS role preview')
  const button = name => workspace.getByRole('button', { name, exact: true })
  const link = path => workspace.locator('a[href="' + path + '"]')
  const fit = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  const open = async (role, changeRole = true) => {
    if (changeRole) {
      const ready = page.waitForResponse(res => res.url().endsWith('/api/chms/state') && res.request().headers()['x-om-demo-role'] === role)
      await rolePicker.selectOption(role)
      await ready
    }
    await page.goto(origin + '/connections')
    await workspace.getByRole('heading', { name: 'Connected services', exact: true }).waitFor()
    assert.equal(await rolePicker.inputValue(), role)
    assert.doesNotMatch(await workspace.textContent(), /FICTIONAL-OMR|Fictional departed|Peter Iris|wr-demo-|example.invalid|St\. George|Grave B|\$/)
    if (role !== 'administrator') assert.equal(await workspace.locator('summary').count(), 0)
    await fit()
  }
  const back = async () => {
    await page.goBack()
    await workspace.waitFor()
  }
  const follow = async path => {
    await link(path).click()
    await page.waitForURL(origin + path)
    await page.locator('main h1:visible').first().waitFor()
    assert.doesNotMatch(await page.locator('main').innerText(), /no access|workspace is not available|section couldn’t open|access denied|not authorized/i)
    await back()
  }
  await open('administrator', false)
  assert.deepEqual(reads, [])
  assert.equal(await link('/orthodox/references').count(), 0)
  await button('Review next memorial').click()
  await page.getByRole('region', { name: 'Request detail wr-demo-001' }).waitFor()
  await back()
  assert.deepEqual(reads, [])
  await page.setViewportSize({ width: 320, height: 740 })
  await page.route('**/api/chms/actions', route => route.fulfill({ status: 503, json: {} }))
  await workspace.locator('summary').press('Enter')
  await button('Try again').waitFor()
  await page.unroute('**/api/chms/actions')
  await button('Try again').click()
  const search = workspace.getByLabel('Find an action, domain or permission')
  await search.fill('orthodox')
  await workspace.getByText('orthodox.connectMemorial', { exact: true }).waitFor()
  assert.doesNotMatch(await workspace.innerText(), /orthodox\.linkReference/)
  await fit()
  await page.emulateMedia({ media: 'print' })
  assert.ok(!await search.isVisible())
  assert.ok(!await workspace.getByText('Review next memorial', { exact: true }).isVisible())
  await page.emulateMedia({ media: 'screen' })
  await follow('/overview')
  const catalogReads = reads.length
  assert.ok(catalogReads >= 2 && reads.every(([path, role]) => path === 'actions' && role === 'administrator'))
  await page.getByRole('button', { name: 'Switch to dark mode' }).click()
  await open('priest')
  assert.equal(await link('/orthodox/references').count(), 1)
  await button('Review next request').click()
  await page.getByRole('region', { name: 'Request detail wr-demo-007' }).waitFor()
  await back()
  await open('secretary')
  assert.equal(await link('/remembrance').count(), 1)
  assert.equal(await link('/orthodox/references').count(), 0)
  await open('parishioner')
  assert.doesNotMatch(await workspace.innerText(), /Cemetery|catalog|Operations overview|Review next/)
  await follow('/my-parish/requests/service')
  await follow('/orthodox/references')
  await page.route('**/api/chms/state', async route => {
    const response = await route.fetch()
    if (response.status() === 304) return route.fulfill({ response })
    const json = await response.json()
    json.state.collections.sacramentalReferences = []
    await route.fulfill({ response, json })
  })
  await open('parishioner', false)
  assert.equal(await link('/orthodox/references').count(), 0)
  assert.equal(await workspace.locator('.cs-workflows a[href="/my-parish/family"]').count(), 1)
  await page.unroute('**/api/chms/state')
  for (const [role, path] of Object.entries({
    operations: '/facilities', maintenance: '/maintenance', ministry_leader: '/ministries',
    council: '/orthodox/council', treasurer: '/stewardship/deposits',
  })) {
    await open(role)
    assert.doesNotMatch(await workspace.innerText(), /OM Records|Cemetery|Review next/)
    await follow(path)
  }
  const submit = async (role,action,payload) => {
    const res = await page.request.post(origin+'/api/chms/command',{
      headers:{'X-OM-Demo-Role':role},
      data:{action:'orthodox.'+action,payload,commandId:'connected-services-'+action},
    })
    const {result,error} = await res.json()
    assert.equal(res.status(),200,error)
    return result.record
  }
  const row = await submit('parishioner','submitRequest',{
    personId:'p009',type:'certificate',requestedDate:'2027-03-15',notes:'Private certificate inquiry',
  })
  const asked = await submit('secretary','reviewRequest',{
    id:row.id,expectedHistoryLength:row.history.length,decision:'request_information',
    notes:'Fictional office reason',question:'Which family member is applying?',
  })
  await open('parishioner')
  assert.doesNotMatch(await workspace.innerText(),/Private certificate|Which family|office reason/)
  await workspace.getByRole('link',{name:'Reply to the parish'}).click()
  await page.waitForURL(origin+'/my-parish/requests/family/'+row.id)
  await page.getByText('Which family member is applying?',{exact:true}).waitFor()
  await submit('parishioner','replyRequest',{
    id:row.id,questionId:asked.correspondence.at(-1).id,message:'Private family answer',
  })
  for (const role of ['secretary','priest']) {
    await open(role)
    assert.doesNotMatch(await workspace.innerText(),/Private family answer|Private certificate|office reason/)
    await workspace.getByText(/Family replied/).waitFor()
    await button('Review next request').click()
    await page.waitForURL(origin+'/orthodox/'+row.id)
    await page.getByText('Private family answer',{exact:true}).waitFor()
  }
  assert.equal(reads.length, catalogReads, 'the workspace does not fetch private records or load the catalog without opening it')
  assert.deepEqual(errors, [])
  console.log('PASS Connected services, all nine roles, private projections, task handoffs, catalog retry and narrow layout')
} finally {
  await browser?.close()
  await server?.close()
  await rm(runtime, { recursive: true, force: true })
}
