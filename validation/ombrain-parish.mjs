// Compiled browser to a disposable MariaDB instance. The identity providers,
// speech transcript and model output are synthetic.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { build, preview } from 'vite'
import react from '@vitejs/plugin-react'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import planner from '../server/product-planner.cjs'

const require = createRequire(import.meta.url)
const { createJourneyLookup } = require(resolve('server/mariadb/journey-access.cjs'))
const { createParishOperator } = require(resolve('server/mariadb/operator.cjs'))
const { guideTurn } = require(resolve('server/product-guide.cjs'))
const { options, verifyStore } = require(resolve('server/mariadb/dev-store.cjs'))
const socketPath = process.env.JOURNEY_TEST_SOCKET
assert.ok(socketPath?.startsWith('/'))
const pool = require('mysql2/promise').createPool({socketPath, user:'root',database:'om_church_46_dev'})
const read = async sql => (await pool.execute(sql))[0]
const root = fileURLToPath(new URL('../',import.meta.url))
const outDir = await mkdtemp(resolve(tmpdir(),'parish-browser-'))
const origin = 'http://127.0.0.1:5197'
let server, browser, application, entitled = true
const turns = []
const model = createServer(async (req,res) => {
  let data = ''
  for await (const chunk of req) data += chunk
  const request = JSON.parse(data)
  const turn = JSON.parse(request.messages[1].content)
  turns.push({turn, cookie:req.headers.cookie})
  const fields = turn.draft ? { firstName:'Helen' } :
    {firstName:'Ellen',lastName:'Sample',householdName:'Sample household'}
  const content = JSON.stringify({kind:'draft',actionId:'people.createFamily',fields,message:'Check the details.'})
  res.writeHead(200,{'Content-Type':'application/json'})
  res.end(JSON.stringify({choices:[{message:{content}}]}))
})
try {
  assert.equal((await read("SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME='journey_disposable_fixture'")).length,1)
  await new Promise(resolve => model.listen(0,'127.0.0.1',resolve))
  process.env.OMBRAIN_OPERATOR_URL = 'http://127.0.0.1:'+model.address().port+'/v1/chat/completions'
  process.env.OMBRAIN_OPERATOR_MODEL = 'fixture'
  delete process.env.OMBRAIN_OPERATOR_TOKEN
  // The disposable administrator is strictly for test assertions. The HTTP
  // handler receives the same restricted table privileges as the pilot.
  const settings = options({user:'test_journey_operator',password:process.env.JOURNEY_TEST_DB_KEY,
    host:'om-devdb.om.internal',ca:await readFile(process.env.JOURNEY_TEST_CA,'utf8')})
  application = require('mysql2/promise').createPool({...settings,socketPath})
  await verifyStore(application)
  process.env.OMBRAIN_GUIDES_URL = 'https://guides.example.invalid'
  process.env.OMBRAIN_GUIDES_TOKEN = 'fixture-guide'
  const guidance = []
  const guideProvider = async (_url, options) => {
    const {allowed,input} = JSON.parse(options.body)
    guidance.push({allowed,input})
    const lesson = {id:'register-family',goal:'How to register a family'}
    return Response.json({product:'journey',revision:1,lessons:[lesson],
      ...(input.action === 'open' && {step:{lesson:lesson.id,goal:lesson.goal,index:0,count:2,
        instruction:'Review the household name.',check:'Look for the family form.'}})})
  }
  const handler = createParishOperator({pool:application,origin,bindSession:true,planTurn:planner.planTurn,
    guideTurn:(product,allowed,input)=>guideTurn(product,allowed,input,process.env,guideProvider),
    lookup:createJourneyLookup({
      origin:'https://access.example.invalid',
      getSession:async req => req.headers.cookie === 'pilot=fixture' ? {userId:5,accessToken:'session-test'} : null,
      getServiceToken:async ()=>'service-test',
      membershipFor:async (userId,churchId)=>({
        userId,churchId,active:true,environment:'development',
        settings:{organizationName:'Fixture parish',fiscalYearStart:'2027-07-01',currency:'CAD',revision:1},
        capabilities:['people.manage','vendors.create','facilities.create','assets.create','facilities.read'],
      }),
      request:async (url,params) => {
        if (url.endsWith('/journey-identity') && params.headers.Authorization === 'Bearer session-test') {
          return Response.json({userId:5,expires:Math.floor(Date.now()/1000)+120})
        }
        const match = url.endsWith('/parishes/46/products/om-journey?userId=5') &&
          params.headers.Authorization === 'Bearer service-test'
        return Response.json({allowed:match && entitled})
      }
    })
  })
  const config = {root,configFile:false,publicDir:false,build:{outDir,emptyOutDir:true,
    rollupOptions:{input:resolve(root,'validation/ombrain-parish.html')}}}
  await build({...config,plugins:[react()]})
  server = await preview({...config,preview:{host:'127.0.0.1',port:5197,strictPort:true},
    plugins:[{name:'isolated-parish-api',configurePreviewServer(app) {
      app.middlewares.use((req,res,next) => {
        if (req.url.startsWith('/api/journey/operator/')) void handler(req,res)
        else next()
      })
    }}]})
  browser = await chromium.launch()
  const page = await browser.newPage()
  page.setDefaultTimeout(10000)
  await page.context().addCookies([{name:'pilot',value:'fixture',url:origin,httpOnly:true,sameSite:'Strict'}])
  const errors = []
  page.on('pageerror',error=>errors.push(error.message))
  await page.addInitScript(() => {
    window.SpeechRecognition = class {
      start() { queueMicrotask(() => this.onresult?.({results:[[{transcript:'Change Ellen to Helen'}]]})) }
      abort() {}
    }
  })
  await page.goto(origin+'/validation/ombrain-parish.html')
  const button = name => page.getByRole('button',{name,exact:true})
  await page.getByRole('heading',{name:'Fixture parish'}).waitFor()
  const panel = page.getByRole('region',{name:'OMBrain conversation'})
  await panel.waitFor()
  await panel.getByRole('menuitem',{name:'Add an asset'}).click()
  await panel.getByLabel('Acquisition value (CAD)').waitFor()
  await button('Discard').click()
  assert.equal(await panel.getByRole('menuitem').count(),5)
  await panel.getByLabel('Ask OMBrain').fill('Create Sample household for Ellen Sample')
  await button('Send').click()
  const first = panel.locator('input[name=firstName]')
  assert.equal(await first.inputValue(),'Ellen')
  await button('Guide me').click()
  const guide = page.getByRole('dialog',{name:'OM Journey guide'})
  await guide.getByRole('button',{name:'How to register a family'}).click()
  await guide.getByText('Review the household name.').waitFor()
  await guide.getByRole('button',{name:'Minimize'}).click()
  await guide.waitFor({state:'hidden'})
  assert.deepEqual(guidance.map(g=>g.input),[{action:'start'},{action:'open',lesson:'register-family',revision:1}])
  assert.ok(guidance.every(g=>g.allowed.includes('register-family')))
  assert.equal(await first.inputValue(),'Ellen')
  await button('Use microphone').click()
  await page.waitForFunction(()=>document.querySelector('input[name=firstName]')?.value==='Helen')
  assert.equal(turns.length,2)
  assert.ok(turns.every(item=>!item.cookie))
  assert.doesNotMatch(JSON.stringify(turns),/O'Brien|Test Hall|pilot=fixture|session-test|service-test/)
  const saved = () => read("SELECT p.first_name, a.origin, m.changed_by FROM journey_people p JOIN journey_audit a ON p.id=a.entity_id JOIN journey_membership_history m ON p.id=m.person_id WHERE p.last_name='Sample'")
  assert.deepEqual(await saved(),[])
  await button('Save family').click()
  await panel.locator('.omo-receipt').waitFor()
  assert.deepEqual(await saved(),[{first_name:'Helen',origin:'ombrain',changed_by:5}])
  await page.reload()
  await panel.getByRole('menuitem',{name:'Add a person to a household'}).click()
  await panel.locator('option').filter({hasText:'Sample household'}).waitFor({state:'attached'})
  await button('Discard').click()
  await panel.getByRole('menuitem',{name:'Add a vendor'}).click()
  await panel.locator('input[name=name]').fill('Denied vendor')
  entitled = false
  await button('Save vendor').click()
  await page.getByRole('heading',{name:'Parish access required'}).waitFor()
  await panel.waitFor({state:'hidden'})
  assert.deepEqual(await read("SELECT id FROM journey_vendors WHERE name='Denied vendor'"),[])
  assert.deepEqual(errors,[])
  console.log('PASS typed request, spoken correction, deliberate save, MariaDB readback, reload and access revocation')
} finally {
  await browser?.close()
  await server?.close()
  model.close()
  await application?.end()
  await pool.end()
  await rm(outDir,{recursive:true,force:true})
}
