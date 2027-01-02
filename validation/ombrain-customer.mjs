// Run after building the signed-in parish entry. All identities, grants, data
// and OM Admin responses here are synthetic. No product destination is visited.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { createParishOperator } from '../server/mariadb/operator.cjs'
import { createCustomerClient } from '../server/mariadb/customer.cjs'

const fixtureUser = {userId:34, churchId:46, verified:true, entitled:true, environment:'development',
  capabilities:['vendors.create'],
  settings:{organizationName:'Fixture parish',currency:'CAD',fiscalYearStart:'2026-07-01',revision:1}}
const env = {OM_JOURNEY_PRODUCT_TOKEN:'customer-test'.padEnd(40,'0'),
  OM_RECORDS_CUSTOMER_ORIGIN:'https://records.example.invalid',OM_CEMETERY_CUSTOMER_ORIGIN:'https://cemetery.example.invalid'}
const pool = {async getConnection() {
  return {async execute(sql) {
    if (sql.startsWith('SELECT DATABASE')) return [[{target:'om_church_46_dev',host:'om-devdb',fk:1,
      ck:1,uq:1,ac:1,tx:0,modes:'STRICT_TRANS_TABLES'}]]
    if (sql.startsWith('SELECT schema_version')) return [[{schema_version:1}]]
    throw Error('Unexpected parish query')
  },release(){},destroy(){}}
}}

let handle, browser
const site = await preview({configFile:'parish/vite.config.mjs', preview:{host:'127.0.0.1',port:0},
  plugins:[{name:'customer-fixture', configurePreviewServer(app) {
    app.middlewares.use((req,res,next) => {
      if (req.url.startsWith('/api/journey/operator/')) void handle(req,res)
      else next()
    })
  }}]})
const origin = 'http://127.0.0.1:'+site.httpServer.address().port
try {
  browser = await chromium.launch({executablePath:process.env.JOURNEY_CHROMIUM || undefined})
  for (const [width, colorScheme] of [[390,'light'],[1280,'dark']]) {
    let active = true, denied = false, status = 'waiting', products = ['om-journey','om-records']
    const sent = [], errors = []
    const previous = Array.from({length:19}, (_,i) => ({
      id:'SUP-'+(49-i),title:'Prior question '+i,status:'closed',messages:[{from:'staff',body:'Done.'}],
    }))
    const request = async (url,options) => {
      const data = JSON.parse(options.body)
      if (denied) return Response.json({ok:false},{status:403})
      if (url.endsWith('/workspace')) return Response.json({ok:true,customer:'OM-15',products,
        tickets:sent.length ? [{id:'SUP-50',title:sent[0].title,status,
          messages:[{from:'customer',body:sent[0].message},{from:'staff',body:'We received your question.'},
            ...(sent.length > 2 ? [{from:'customer',body:sent[2].message}] : [])]},...previous] : previous})
      sent.push(data)
      if (sent.length === 1) throw Error('Receipt lost after commit')
      return Response.json({ok:true,ticket:'SUP-50',replayed:sent.length === 2})
    }
    handle = createParishOperator({origin,pool,bindSession:true,lookup:async () => active ? fixtureUser : null,
      customer:createCustomerClient({env,request})})
    const page = await browser.newPage({viewport:{width,height:850},colorScheme})
    page.setDefaultTimeout(6000)
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(origin+'/om-journey/')
    const area = page.getByRole('region',{name:'Products and support'})
    const button = name => area.getByRole('button',{name,exact:true})
    const operator = page.getByRole('region',{name:'OMBrain conversation'})
    await operator.getByText('Getting started with your parish').click()
    await operator.getByText(/Start with the business name/).waitFor()
    assert.doesNotMatch(await operator.textContent(),/Register a new family|Add an asset/)
    await operator.getByRole('menuitem',{name:'Add a vendor'}).click()
    await operator.locator('input[name=name]').fill('Private vendor')
    await button('Products and support').click()
    await area.getByText('Customer OM-15').waitFor()
    assert.equal(await area.getByRole('link',{name:'OM Cemetery'}).count(),0)
    assert.equal(await area.getByRole('link',{name:'OM Records'}).getAttribute('href'),env.OM_RECORDS_CUSTOMER_ORIGIN+'/portal/records?church=46')
    await button('New request').click()
    assert.equal(await area.getByText(/Prior question/).count(),0)
    assert.equal(await area.getByLabel('Subject').evaluate(el => el === document.activeElement),true)
    await area.getByLabel('Subject').fill('How do we get started?')
    await area.getByLabel('Message').fill('Help with setup, please.')
    assert.equal(sent.length,0)
    await button('Send request').click()
    await area.getByText(/Delivery is unconfirmed/).waitFor()
    assert.equal(await area.getByLabel('Message').isEditable(),false)
    await button('Retry delivery').click()
    await area.getByText('SUP-50 was already received.').waitFor()
    await area.getByText('We received your question.').waitFor()
    assert.deepEqual(sent[1], sent[0])
    assert.doesNotMatch(JSON.stringify(sent),/Private vendor/)
    assert.equal(await area.getByText(/Prior question/).count(),19)
    await button('Reply').click()
    assert.equal(await area.getByText(/Prior question/).count(),0)
    assert.equal(await area.getByLabel('Message').evaluate(el => el === document.activeElement),true)
    await area.getByLabel('Message').fill('Thank you.')
    await button('Send reply').click()
    await area.locator('.pc-thread').getByText('Thank you.').waitFor()
    assert.equal(sent[2].ticket,'SUP-50')
    assert.notEqual(sent[2].request_id,sent[0].request_id)
    assert.equal(sent.length,3)
    assert.equal(await operator.locator('input[name=name]').inputValue(),'Private vendor')
    assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth),true)
    assert.doesNotMatch(await page.content(),new RegExp(env.OM_JOURNEY_PRODUCT_TOKEN))
    status = 'resolved'
    products = ['om-journey','om-cemetery']
    await button('Refresh').click()
    await area.getByText('Resolved').waitFor()
    assert.equal(await button('Reply').count(),0)
    assert.equal(await area.getByRole('link',{name:'OM Records'}).count(),0)
    assert.equal(await area.getByRole('link',{name:'OM Cemetery'}).getAttribute('href'),
      env.OM_CEMETERY_CUSTOMER_ORIGIN+'/apps/cemetery/?churchId=46#/map')
    denied = true
    await button('Refresh').click()
    await area.getByRole('alert').waitFor()
    assert.doesNotMatch(await area.textContent(),/SUP-50|Thank you/)
    assert.equal(await operator.locator('input[name=name]').inputValue(),'Private vendor')
    active = false
    await button('Refresh').click()
    await page.getByRole('heading',{name:'Parish access required'}).waitFor()
    assert.equal(await area.count(),0)
    assert.deepEqual(errors,[])
    await page.close()
    console.log('PASS',width,colorScheme,'launch permissions, ambiguous retry, reply, resolution, access revocation and draft separation')
  }
} finally {
  await browser?.close()
  await site.close()
}
