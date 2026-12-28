// Exercise real production chunks against a fresh local Vite preview.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { chromium } from 'playwright'
import { preview } from 'vite'

const tmp = await mkdtemp(join(tmpdir(), 'journey-compiled-routes-'))
process.env.OM_CHMS_STORAGE_PATH = join(tmp, 'store.json')
let server, browser
try {
  server = await preview({root:process.cwd(), configFile:resolve('vite.config.ts'), preview:{host:'127.0.0.1', port:0, strictPort:true, open:false}})
  const base = 'http://127.0.0.1:' + server.httpServer.address().port
  const executablePath = process.env.CHMS_CHROMIUM_PATH
  browser = await chromium.launch({headless:true, ...(executablePath ? {executablePath} : {channel:process.env.CHMS_TEST_BROWSER || 'chrome'})})
  for (const role of ['administrator','parishioner']) {
    const page = await browser.newPage({viewport:role === 'administrator' ? {width:1366,height:940} : {width:390,height:844}})
    const errors = []
    await page.addInitScript(role => sessionStorage.setItem('omj-chms-demo-role',role),role)
    page.on('pageerror',error => errors.push(error.message))
    const assets = new Map()
    page.on('response',res => {
      if (/\.(?:js|css)$/.test(res.url()) && res.ok()) assets.set(res.url(),res.body())
    })
    await page.goto(base + '/parish')
    await page.getByRole('heading',{name:role === 'administrator' ? 'Good morning, Mira' : 'Welcome, Peter'}).waitFor()
    await page.waitForLoadState('networkidle')
    assert.ok(![...assets.keys()].some(url => /(?:exceljs|MemberGiving|MemberFamily|StewardshipPage|CommunicationsPage|PeoplePage)-/i.test(url)))
    const stats = {}
    for (const suffix of ['.js','.css']) {
      const entries = [...assets.entries()].filter(([url]) => url.endsWith(suffix))
      const buffers = await Promise.all(entries.map(([,body]) => body))
      stats[suffix] = {files:buffers.length, bytes:buffers.reduce((count,b) => count + b.length,0), gzip:buffers.reduce((count,b) => count + gzipSync(b).length,0)}
    }
    console.log('Cold home resources', role, JSON.stringify(stats))
    if (role === 'administrator') {
      await page.getByRole('button',{name:'Prepare for Sunday'}).click()
      await page.locator('.parish-sunday h1').waitFor()
      await page.goBack()
      await page.getByRole('button',{name:'Welcome a family'}).click()
      await page.getByLabel(/^First name/).first().waitFor()
    } else {
      const menu = page.getByRole('navigation',{name:'My parish',exact:true})
      await menu.getByRole('link',{name:'Family',exact:true}).click()
      await page.getByRole('button',{name:'Request a correction'}).waitFor()
      await page.reload()
      await page.getByRole('button',{name:'Privacy settings'}).waitFor()
      await menu.getByRole('link',{name:'Events',exact:true}).click()
      await page.getByRole('heading',{name:'My plans'}).waitFor()
      await menu.getByRole('link',{name:'Giving',exact:true}).click()
      await page.getByRole('button',{name:'View statement'}).waitFor()
    }
    assert.deepEqual(errors,[])
    await page.close()
  }

  // Simulate a stale tab requesting an unavailable asset after an update.
  const interrupted = await browser.newPage()
  await interrupted.goto(base + '/parish')
  // Both the module preload and the import can request the same asset.
  // Keep it missing until the user reloads, even when Chromium retries it.
  const missing = '**/assets/Sunday-*.js'
  await interrupted.route(missing, route => route.abort('failed'))
  await interrupted.getByRole('button',{name:'Prepare for Sunday'}).click()
  const reload = interrupted.getByRole('button',{name:'Reload this page'})
  await reload.waitFor()
  await interrupted.unroute(missing)
  await reload.click()
  await interrupted.locator('.parish-sunday h1').waitFor()
  const accounts = await browser.newPage()
  const products = '**/assets/ProductsApp-*.js'
  await accounts.route(products, route => route.abort('failed'))
  await accounts.goto(base + '/my-products')
  const retry = accounts.getByRole('button', {name:'Reload this page'})
  await retry.waitFor()
  await accounts.unroute(products)
  await retry.click()
  await accounts.getByRole('heading', {name: 'My products', exact:true}).waitFor()
  assert.equal(await accounts.getByRole('link', {name:/Continue to Journey/}).getAttribute('href'),
    'https://apps.orthodoxplatform.com/my-products')
  assert.equal(await accounts.getByRole('button', {name:/Connect parish account/}).count(), 0)
  console.log('PASS Compiled office and member navigation, deep links, deferred sections and recovery after a failed asset request')
} finally {
  await browser?.close()
  await server?.close()
  await rm(tmp,{recursive:true,force:true})
}
