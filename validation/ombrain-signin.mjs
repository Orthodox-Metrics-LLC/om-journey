// Browser-only round trip with an isolated loopback proxy. No external host,
// real certificate, Keycloak realm, OMAI account or database is contacted.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { createParishSignIn } from '../server/mariadb/parish-signin.cjs'
import { createJourneyLookup } from '../server/mariadb/journey-access.cjs'
import { createParishOperator } from '../server/mariadb/operator.cjs'

// Trust a fresh loopback certificate only in this temporary Linux browser
// profile. The application and the browser both retain certificate checks.
const home = mkdtempSync(join(tmpdir(),'journey-login-'))
process.once('exit',() => rmSync(home,{recursive:true,force:true}))
const store = join(home,'.pki','nssdb')
const key = join(home,'key.pem'), cert = join(home,'cert.pem')
mkdirSync(store,{recursive:true})
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost',
  '-addext','subjectAltName=DNS:localhost,IP:127.0.0.1','-keyout',key,'-out',cert],{stdio:'ignore'})
execFileSync('certutil',['-N','--empty-password','-d','sql:'+store])
execFileSync('certutil',['-A','-d','sql:'+store,'-t','C,,','-n','Journey fixture','-i',cert])

const realm = 'https://login.example.invalid/realms/'
const env = {JOURNEY_AUTH_MODE:'omai',OMJ_KEYCLOAK_ENABLED:'true',
  OMJ_KEYCLOAK_ISSUER:realm+'orthodoxmetrics',OMJ_KEYCLOAK_CLIENT_ID:'journey',OMJ_KEYCLOAK_CLIENT_SECRET:'a'.repeat(32),
  OMAI_SERVICE_ISSUER:realm+'omai',OMAI_SERVICE_CLIENT_ID:'service',OMAI_SERVICE_CLIENT_SECRET:'b'.repeat(32),
  OMAI_COMMERCE_ORIGIN:'https://authority.example.invalid'}
let allowed = true, browser, account = 34, delayRead, delaySession
const writes = []
const request = async (url,options) => {
  if (url.endsWith('/token')) return Response.json({access_token:options.body.get('grant_type') === 'authorization_code'
    ? 'fixture-person-'+account : 'fixture-service',token_type:'Bearer',expires_in:300})
  if (url.endsWith('/journey-identity')) {
    const userId = Number(options.headers.Authorization.split('-').at(-1))
    return Response.json({userId,expires:Math.floor(Date.now()/1000)+300})
  }
  if (url.endsWith('/parishes/46/products/om-journey?userId='+account)) return Response.json({allowed})
  throw Error('Unexpected authority')
}
const membershipFor = async userId => ({userId,churchId:46,active:true,environment:'development',capabilities:['vendors.create'],
  settings:{organizationName:'Fixture parish',currency:'CAD',fiscalYearStart:'2026-07-01',revision:1}})
const pool = {async getConnection() {
  return {async execute(sql) {
    if (sql.startsWith('SELECT DATABASE')) return [[{target:'om_church_46_dev',host:'om-devdb',fk:1,
      ck:1,uq:1,ac:1,tx:0,modes:'STRICT_TRANS_TABLES'}]]
    if (sql.startsWith('SELECT schema_version')) return [[{schema_version:1}]]
    throw Error('Unexpected parish query')
  },release(){},destroy(){}}
}}
const site = await preview({configFile:'parish/vite.config.mjs',preview:{host:'127.0.0.1',port:0,
    https:{key:readFileSync(key),cert:readFileSync(cert)}},
  plugins:[{name:'signin-fixture',configurePreviewServer(app) {
    app.middlewares.use((req,res,next) => {
      if (req.url.startsWith('/login?')) {
        const params = new URL(req.url,origin).searchParams
        assert.equal(params.get('redirect_uri'),origin+'/api/om-journey/v1/auth/callback')
        assert.equal(params.get('code_challenge_method'),'S256')
        res.writeHead(303,{Location:origin+'/api/om-journey/v1/auth/callback?'+new URLSearchParams({
          state:params.get('state'),code:'simulated',iss:env.OMJ_KEYCLOAK_ISSUER})})
        res.end()
        return
      }
      if (!req.url.startsWith('/api/')) return next()
      // Simulate a cross-site provider using localhost instead of 127.0.0.1.
      if (req.url === '/api/om-journey/v1/auth/start') {
        const setHeader = res.setHeader.bind(res)
        res.setHeader = (key,value) => {
          if (key === 'Location') {
            const url = new URL(value)
            assert.equal(url.origin+url.pathname,env.OMJ_KEYCLOAK_ISSUER+'/protocol/openid-connect/auth')
            value = origin.replace('127.0.0.1','localhost')+'/login'+url.search
          }
          return setHeader(key,value)
        }
      }
      if (/[/](support|confirm|plan)$/.test(req.url)) writes.push(req.url)
      if (req.url.endsWith('/session') && delaySession) {
        const hold = delaySession
        delaySession = undefined
        hold.entered.resolve()
        void hold.release.promise.then(() => handler(req,res))
        return
      }
      void handler(req,res)
    })
  }}]})
const origin = 'https://127.0.0.1:'+site.httpServer.address().port
Object.assign(env,{OMJ_PUBLIC_ORIGIN:origin,JOURNEY_ORIGIN:origin,OM_JOURNEY_CUSTOMER_ORIGIN:origin})
const signIn = createParishSignIn({env,request})
const lookup = createJourneyLookup({...signIn.access,request,membershipFor})
const pause = () => ({entered:Promise.withResolvers(),release:Promise.withResolvers()})
async function customer(op,subject) {
  assert.equal(op,'workspace')
  const hold = delayRead
  delayRead = undefined
  if (hold) {
    hold.entered.resolve()
    await hold.release.promise
  }
  return {ok:true,customer:'OM-72',products:['om-journey'],links:{},
    tickets:[{id:'SUP-'+subject.userId,title:hold ? 'Superseded history' : 'Request for '+subject.userId,
      status:'waiting',messages:[]}]}
}
const handler = signIn.wrap(createParishOperator({origin,lookup,pool,bindSession:true,customer}))
try {
  browser = await chromium.launch({env:{...process.env,HOME:home},executablePath:process.env.JOURNEY_CHROMIUM || undefined})
  const context = await browser.newContext({viewport:{width:390,height:850}})
  context.setDefaultTimeout(12000)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(origin+'/om-journey/')
  const login = page.getByRole('button',{name:'Sign in with OM Identity'})
  const logout = page.getByRole('button',{name:'Sign out of Journey'})
  await login.waitFor()
  const assets = await page.locator('script[src],link[rel="stylesheet"]').evaluateAll(nodes =>
    nodes.map(el => el.src || el.href))
  assert.ok(assets.length >= 2 && assets.every(url => url.startsWith(origin+'/om-journey/assets/')))
  assert.equal(await page.getByRole('link',{name:/staff sign-in/}).count(),0)
  await login.click()
  await page.getByRole('heading',{name:'Fixture parish'}).waitFor()
  await page.getByRole('menuitem',{name:'Add a vendor'}).waitFor()
  assert.equal(page.url(),origin+'/om-journey/')
  assert.deepEqual(await page.evaluate(() => [document.cookie,localStorage.length,sessionStorage.length]),['',0,0])
  assert.doesNotMatch(await page.content(),/fixture-person|fixture-service|client_secret/)
  assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth),true)
  const area = page.getByRole('region',{name:'Products and support'})
  const button = name => area.getByRole('button',{name,exact:true})
  const vendor = page.getByRole('menuitem',{name:'Add a vendor'})
  const supplier = page.locator('input[name=name]')
  const access = page.getByRole('heading',{name:'Parish access required'})
  const check = page.getByRole('button',{name:'Check access'})
  const openInbox = async userId => {
    await button('Products and support').click()
    await area.getByText('Request for '+userId).waitFor()
  }
  const draft = async () => {
    await button('New request').click()
    await area.getByLabel('Subject').fill('Private subject')
    await area.getByLabel('Message').fill('Previous user only')
  }

  // A closed panel must ignore its delayed read even after reopening.
  const stale = delayRead = pause()
  await button('Products and support').click()
  await stale.entered.promise
  await button('Products and support').click()
  await openInbox(34)
  stale.release.resolve()
  await vendor.click()
  await supplier.fill('Private vendor')
  await draft()
  const verifying = delaySession = pause()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await verifying.entered.promise
  await page.getByText('Checking your parish access…').waitFor()
  assert.equal(await supplier.isVisible(),false)
  assert.equal(await area.getByLabel('Message').isVisible(),false)
  verifying.release.resolve()
  await supplier.waitFor()
  assert.equal(await supplier.inputValue(),'Private vendor')
  assert.equal(await area.getByLabel('Message').inputValue(),'Previous user only')
  assert.doesNotMatch(await page.content(),/Superseded history/)

  // A second tab clears the previous view while an earlier read is pending.
  const other = await context.newPage()
  other.on('pageerror', error => errors.push(error.message))
  await other.goto(origin+'/om-journey/')
  const pending = delayRead = pause()
  await button('Refresh').click()
  await pending.entered.promise
  await other.getByRole('button',{name:'Sign out of Journey'}).click()
  await other.getByRole('button',{name:'Sign in with OM Identity'}).waitFor()
  await access.waitFor()
  assert.doesNotMatch(await page.content(),/Private vendor|Private subject|Previous user only/)
  account = 35
  await other.getByRole('button',{name:'Sign in with OM Identity'}).click()
  await other.getByRole('menuitem',{name:'Add a vendor'}).waitFor()
  await check.click()
  await vendor.waitFor()
  pending.release.resolve()
  await openInbox(35)
  assert.doesNotMatch(await page.content(),/Private vendor|Private subject|Previous user only|Superseded history|Request for 34/)
  assert.equal(await supplier.count(),0)
  await other.close()

  // A lost permission before clicking submit must block even the draft POST.
  await draft()
  allowed = false
  await button('Send request').click()
  await access.waitFor()
  assert.equal(await area.count(),0)
  allowed = true
  await check.click()
  await vendor.click()
  await supplier.fill('Old draft')
  allowed = false
  await page.getByRole('button',{name:'Save vendor'}).click()
  await access.waitFor()
  assert.deepEqual(writes,[])
  allowed = true
  await check.click()
  await vendor.waitFor()
  await openInbox(35)
  assert.doesNotMatch(await page.content(),/Old draft|Private subject|Previous user only/)
  allowed = false
  await page.reload()
  await page.getByText(/could not verify access to Church 46/).waitFor()
  assert.equal(await page.getByRole('menuitem').count(),0)
  await logout.click()
  await login.waitFor()
  assert.equal((await page.context().cookies()).filter(c => c.name.startsWith('__Host-omj-')).length,0)
  assert.deepEqual(errors,[])
  console.log('PASS mobile sign-in, stale reads, two-tab replacement, draft isolation, revocation, restoration and logout')
} finally {
  await browser?.close()
  await site.close()
  signIn.close()
}
