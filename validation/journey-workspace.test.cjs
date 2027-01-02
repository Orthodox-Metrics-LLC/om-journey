'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { randomUUID } = require('node:crypto');
const { createStaffLookup, createMembershipFor, settingsFor } = require('../server/mariadb/parish-access.cjs');
const { openWorkspace, createStaffHandler } = require('../server/mariadb/parish-runtime.cjs');
const { createParishOperator } = require('../server/mariadb/operator.cjs');

const origin = 'https://om-devapps.om.internal';
const cookie = 'om_admin_session='+'a'.repeat(64);
const settings = {organizationName:'Sample',currency:'CAD',fiscalYearStart:'2026-07-01',revision:1};
const member = {ok:true,userId:34,environment:'development',active:true,churchId:46,
  capabilities:['vendors.create','membership.admin'],settings};

test('staff readiness uses the private local route, core schema only and the boot release stamp', async t => {
  const valid = {db_name:'om_church_46_dev',host:'om-devdb',schema_version:1};
  let result = valid, releases = 0, connections = 0, offline = false;
  const statements = [];
  const pool = {async getConnection() {
    connections++;
    if (offline) throw Error('private login error');
    return {
      async execute(sql) {
        statements.push(sql);
        if (result instanceof Error) throw result;
        return [result ? [result] : []];
      },
      release() {releases++},
    };
  }};
  const operator = createParishOperator({pool,origin,lookup:()=>{throw Error('No session');}});
  const previous = process.env.OM_JOURNEY_RELEASE_SHA;
  function handler(revision) {
    if (revision === undefined) delete process.env.OM_JOURNEY_RELEASE_SHA;
    else process.env.OM_JOURNEY_RELEASE_SHA = revision;
    try { return createStaffHandler(pool,operator); }
    finally {
      if (previous === undefined) delete process.env.OM_JOURNEY_RELEASE_SHA;
      else process.env.OM_JOURNEY_RELEASE_SHA = previous;
    }
  }
  const revision = 'a1'.repeat(20);
  let handle = handler(revision);
  const server = createServer((req,res)=>handle(req,res));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const site = 'http://127.0.0.1:'+server.address().port;
  const get = (options={})=>fetch(site+'/healthz',options);
  const successful = await get();
  assert.equal(successful.status,200);
  assert.equal(successful.headers.get('cache-control'),'no-store');
  assert.deepEqual(await successful.json(),{ok:true,app:'om-journey',environment:'development',database:true,revision});
  assert.deepEqual(statements,['SELECT DATABASE() AS db_name, @@hostname AS host, schema_version FROM journey_parish WHERE church_id=46']);
  assert.equal(releases,1);
  for (const headers of [{origin},{cookie},{authorization:'Bearer x'},{forwarded:'for=test'},
      {'x-forwarded-for':'127.0.0.1'},{'x-real-ip':'127.0.0.1'},{'x-forwarded-proto':'https'}])
    assert.equal((await get({headers})).status,404);
  assert.equal((await get({method:'POST'})).status,404);
  assert.equal((await fetch(site+'/healthz?check')).status,404);
  assert.equal((await fetch(site+'/api/journey/operator/session')).status,403);
  for (const [remoteAddress, host] of [['192.168.1.204','127.0.0.1:5196'],['127.0.0.1','om-devapps.om.internal']]) {
    let status;
    await handle({url:'/healthz',method:'GET',socket:{remoteAddress,localPort:5196},headers:{host}},
      {writeHead(code){status=code},end(){}});
    assert.equal(status,404);
  }
  assert.equal(connections,1);
  result={...valid,host:'om-devdb.om.internal'};
  for(const invalid of [undefined,'',revision.slice(0,7),revision.toUpperCase(),revision+'0',revision+'\n']) {
    handle = handler(invalid);
    assert.equal((await (await get()).json()).revision,null);
  }
  handle = handler(revision);
  for (result of [null,{...valid,db_name:'om_church_296_dev'},{...valid,host:'other'},
      {...valid,schema_version:2}, Error('private SQL error')]) {
    const response = await get();
    assert.equal(response.status,503);
    assert.deepEqual(await response.json(),{ok:false});
  }
  assert.equal(releases,connections);
  offline=true;
  const failure = await get();
  assert.equal(failure.status,503);
  assert.deepEqual(await failure.json(),{ok:false});
  handle = operator;
  assert.equal((await get()).status,404);
});

test('staff authority forwards one session to the fixed HTTPS endpoint and filters settings and grants', async()=>{
  const calls = [];
  let response = {...member,settings:{...settings,extra:'private'}};
  const lookup = createStaffLookup({origin,request:async(url,opts)=>{
    calls.push([url,opts]); return Response.json(response);
  }});
  const req = {headers:{cookie:'demo=viewer; '+cookie+'; analytics=ignore',authorization:'Bearer ignore'}};
  const subject = await lookup(req);
  assert.deepEqual(subject.capabilities,['vendors.create']);
  assert.deepEqual(subject.settings,settings);
  assert.equal(calls[0][0],origin+'/api/admin/journey/session');
  assert.deepEqual(calls[0][1].headers,{Accept:'application/json',Cookie:cookie});
  assert.equal(calls[0][1].redirect,'error');
  for (const c of ['',cookie+'; '+cookie,'om_admin_session=123','pilot=demo'])
    assert.equal(await lookup({headers:{cookie:c}}),null);
  assert.equal(calls.length,1);
  for (const bad of [{active:false},{userId:'34'},{environment:'production'},{ok:false},{churchId:296},
      {settings:null},{settings:{...settings,fiscalYearStart:'2025-02-29'}},{capabilities:['facilities.read']}]) {
    response = {...member,...bad};
    assert.equal(await lookup(req),null);
  }
  assert.equal(await createStaffLookup({origin,request:async()=>{throw Error('offline')}})(req),null);
  assert.equal(settingsFor({...settings,currency:'ZZZ'}),null);
  for(const host of ['http://192.168.1.204','https://om-prod01.om.internal',origin+'/foo'])
    assert.throws(()=>createStaffLookup({origin:host}));
  await assert.rejects(openWorkspace({appOrigin:origin,mode:'om-admin-staff',access:{}}),/exactly one/);
  await assert.rejects(openWorkspace({appOrigin:origin,mode:'omai'}),/Missing OMAI/);
});

test('parish membership requires module plus category grants and never infers access from user role', async()=>{
  let rows = [], released = 0;
  const lookup = createMembershipFor({getConnection:async()=>({
    async execute(sql,args) {
      assert.equal(args[0],34);
      assert.match(sql,/p.user_id=\? AND p.church_id=46/);
      assert.match(sql,/v.module_version=2/);
      assert.match(sql,/JOIN om_admin_dev.om_journey_46_ready r ON r.church_id=p.church_id AND r.user_id=p.user_id/);
      return [rows.map(([module_key,key])=>({...settings,module_key,permission_key:'OM Journey/'+key}))];
    },
    release() {released++},
  })});
  assert.equal(await lookup(34,296),null);
  assert.equal(await lookup('34',46),null);
  assert.equal(released,0);
  rows = [['membership','Membership/Create'],['vendors','Assets/Create'],['facilities','Facilities/View']];
  assert.equal(await lookup(34,46),null);
  rows.push(['membership','Membership/View'],['assets','Assets/Create']);
  assert.deepEqual((await lookup(34,46)).capabilities,['people.manage','facilities.read','assets.create']);
  rows=[];
  assert.equal(await lookup(34,46),null);
  assert.equal(released,3);
});

test('guide permissions follow the bound parish session and are rechecked after each read', async t=>{
  for (const key of ['OMBRAIN_GUIDES_URL','OMBRAIN_GUIDES_TOKEN']) {
    const before = process.env[key];
    t.after(()=>{ if (before === undefined) delete process.env[key]; else process.env[key] = before; });
    delete process.env[key];
  }
  let grant = member, onRead = () => {}, writes = 0;
  const calls = [];
  const response = {product:'journey',revision:1,lessons:[{id:'add-vendor',goal:'Add a vendor'}]};
  const lookup = createStaffLookup({origin,request:async()=>Response.json(grant)});
  const unexpected = () => { writes++; throw Error('Unexpected planner or database request'); };
  const options = {origin,lookup,pool:{getConnection:unexpected},planTurn:unexpected,
    async guideTurn(...args) { calls.push(args); onRead(); return response; }};
  let handle = createParishOperator({...options,bindSession:true});
  const server = createServer((req,res)=>handle(req,res));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const post = (op, body, view = '', changes = {}) => fetch(
    'http://127.0.0.1:'+server.address().port+'/api/journey/operator/'+op,{
      method:'POST',headers:{origin,cookie,'Content-Type':'application/json','X-OM-Operator':'1',
        'X-Journey-View':view,...changes},body:JSON.stringify(body)});
  const session = async () => (await post('session',{})).json();
  const input = {action:'start'};
  const before = await session();
  assert.equal(before.guideEnabled,false);
  process.env.OMBRAIN_GUIDES_URL = 'https://guides.example.invalid';
  assert.equal((await session()).guideEnabled,false);
  assert.equal((await post('guide',input,before.view)).status,403);
  process.env.OMBRAIN_GUIDES_TOKEN = 'fixture-only';
  const {view,guideEnabled} = await session();
  assert.equal(guideEnabled,true);
  for (const headers of [{cookie:''},{origin:'https://other.invalid'},{'X-Journey-View':''},
      {'X-OM-Operator':'0'},{'Sec-Fetch-Site':'cross-site'}])
    assert.equal((await post('guide',input,view,headers)).status,403);
  grant = {...member,userId:35};
  assert.equal((await post('guide',input,view)).status,403);
  assert.equal(calls.length,0);
  grant = member;
  const result = await post('guide',input,view);
  assert.deepEqual(await result.json(),response);
  assert.equal(result.headers.get('cache-control'),'private, no-store');
  assert.deepEqual(calls,[['journey',['check-access','add-vendor'],input]]);
  grant = {...member,capabilities:['people.manage','facilities.create','assets.create','facilities.read']};
  assert.equal((await post('guide',input,view)).status,403);
  const changed = await session();
  onRead = () => { grant = member; };
  const denied = await post('guide',input,changed.view);
  assert.equal(denied.status,403);
  assert.deepEqual(await denied.json(),{error:'access_unavailable'});
  assert.deepEqual(calls[1],['journey',['check-access','register-family','add-person','add-facility','add-asset'],input]);
  for (const [status,expected] of [[400,400],[403,403],[503,503],[500,503]]) {
    onRead = () => { throw Object.assign(Error('private diagnostics'),{status}); };
    const failure = await post('guide',input,view);
    assert.equal(failure.status,expected);
    assert.doesNotMatch(await failure.text(),/private diagnostics/);
  }
  // Exercise the installed adapter's input checks. Neither case can go upstream.
  handle = createParishOperator({...options,bindSession:true,guideTurn:undefined});
  const bound = await session();
  for (const extra of [{userId:34},{allowed:['add-person']},{draft:{name:'Fixture'}}])
    assert.equal((await post('guide',{...input,...extra},bound.view)).status,400);
  assert.equal((await post('guide',{action:'open',lesson:'register-family'},bound.view)).status,403);
  handle = createParishOperator(options);
  assert.equal((await post('guide',input,view)).status,403);
  assert.equal(calls.length,6);
  assert.equal(writes,0);
});

test('anonymous, stale, revoked or cross-account requests never reach a parish save', async t=>{
  let grant = member;
  let inserts = 0,commits=0,rollbacks=0, revokeDuringSave = false;
  const lookup = createStaffLookup({origin,request:async()=>Response.json(grant)});
  const connection = {
    async execute(sql) {
      if (sql.startsWith('SELECT DATABASE')) return [[{target:'om_church_46_dev',host:'om-devdb',fk:1,
        ck:1,uq:1,ac:1,tx:0,modes:'STRICT_TRANS_TABLES'}]];
      if (sql.startsWith('SELECT schema_version')) return [[{schema_version:1}]];
      if (sql.startsWith('INSERT INTO journey_vendors')) {
        inserts++;
        if (revokeDuringSave) grant = {...member,active:false};
      }
      return [[]];
    },
    async beginTransaction(){},async commit(){commits++},async rollback(){rollbacks++},
    release(){},destroy(){}
  };
  const handler = createParishOperator({pool:{getConnection:async()=>connection},lookup,origin,bindSession:true});
  const server = createServer(handler);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const post = (op,body,view='',changes={})=>fetch('http://127.0.0.1:'+server.address().port+'/api/journey/operator/'+op,{
    method:'POST',headers:{origin,cookie,'Content-Type':'application/json','X-OM-Operator':'1','X-Journey-View':view,...changes},
    body:JSON.stringify(body)});
  assert.equal((await post('session',{},'',{cookie:'demo=34'})).status,403);
  assert.equal((await post('session',{userId:34})).status,403);
  assert.equal((await post('session',{},'',{origin:'https://other.invalid'})).status,403);
  const {view} = await (await post('session',{})).json();
  assert.ok(view);
  const ctx = await (await post('context',{userId:34},view)).json();
  assert.deepEqual(ctx.actions,['vendors.create']);
  assert.deepEqual(ctx.settings,settings);
  const command = {userId:34,operationId:randomUUID(),action:'vendors.create',values:{name:'Fixture'}};
  assert.equal((await post('confirm',command)).status,403);
  assert.equal((await post('confirm',{...command,userId:35},view)).status,403);
  assert.equal((await post('confirm',command,view,{cookie:cookie.replace(/a{64}/,'b'.repeat(64))})).status,403);
  grant = {...member,settings:{...settings,revision:2}};
  assert.equal((await post('confirm',command,view)).status,403);
  grant = {...member,capabilities:['assets.create']};
  assert.equal((await post('confirm',command,view)).status,403);
  assert.equal(inserts,0);
  grant=member;
  revokeDuringSave=true;
  assert.equal((await post('confirm',command,view)).status,403);
  assert.equal(rollbacks,1);
  assert.equal(commits,0);
  grant=member;
  revokeDuringSave=false;
  assert.equal((await post('confirm',command,view)).status,200);
  assert.equal(commits,1);
});

const { createCustomerClient } = require('../server/mariadb/customer.cjs');
const productToken = 'test-journey-'.padEnd(40,'0');
const customerEnv = {OM_JOURNEY_PRODUCT_TOKEN:productToken,
  OM_RECORDS_CUSTOMER_ORIGIN:'https://records.example.invalid', OM_CEMETERY_CUSTOMER_ORIGIN:'https://cemetery.example.invalid'};
const actor = {...member,verified:true,entitled:true};
const inbox = {ok:true,customer:'OM-15',products:['om-journey','om-records','om-cemetery'],
  tickets:[{id:'SUP-50',status:'waiting',title:'Account issue',messages:[
    {from:'customer',body:'Please check my access.'},{from:'staff',body:'Try again.'}]}]};

test('Journey issues only authenticated, tenant-bound product calls and projects public support fields', async () => {
  const calls = [];
  const customer = createCustomerClient({env:customerEnv,request:async (url,options) => {
    calls.push({url,options});
    if (url.endsWith('/workspace')) return Response.json({...inbox,private:'secret',links:{'om-records':'https://untrusted.invalid'},
      tickets:[{...inbox.tickets[0],owner:'secret',notes:['secret']}]});
    return Response.json({ok:true,ticket:'SUP-50',replayed:calls.length>2,staff:'secret'});
  }});
  const result = await customer('workspace',actor,{});
  assert.deepEqual(result,{...inbox,links:{'om-records':'https://records.example.invalid/portal/records?church=46',
    'om-cemetery':'https://cemetery.example.invalid/apps/cemetery/?churchId=46#/map'}});
  const create = {request_id:randomUUID(),title:'Account issue',message:'Please check my access.'};
  const reply = {request_id:randomUUID(),ticket:'SUP-50',message:'Thanks.'};
  assert.deepEqual(await customer('support',actor,create),{ok:true,ticket:'SUP-50',replayed:false});
  assert.deepEqual(await customer('support',actor,reply),{ok:true,ticket:'SUP-50',replayed:true});
  for (const [index, {url,options}] of calls.entries()) {
    assert.equal(url,'https://om-devapps.om.internal/api/admin/products/'+(index ? 'support' : 'workspace'));
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    assert.equal(options.cache,'no-store');
    assert.equal(options.method,'POST');
    assert.deepEqual(options.headers,{Accept:'application/json','Content-Type':'application/json','X-OM-Product-Token':productToken});
    assert.deepEqual(JSON.parse(options.body),{product_key:'om-journey',user_id:34,church_id:46,...[{},create,reply][index]});
  }
  for (const origin of ['http://records.invalid','https://name@records.invalid','https://records.invalid/a','javascript:alert(1)']) {
    const call = createCustomerClient({env:{...customerEnv,OM_RECORDS_CUSTOMER_ORIGIN:origin},request:async () =>
      Response.json({...inbox,products:['om-journey','om-records']})});
    assert.deepEqual((await call('workspace',actor,{})).links,{});
  }
});

test('disabled customer client, invalid inputs and inactive identities cannot reach OM Admin', async () => {
  for (const env of [{},{OM_JOURNEY_PRODUCT_TOKEN:'short'},{...customerEnv,OM_JOURNEY_PRODUCT_TOKEN:'x'.repeat(32)+' '},
      {...customerEnv,OMBRAIN_GUIDES_TOKEN:productToken},{...customerEnv,OM_RECORDS_PRODUCT_TOKEN:productToken}])
    assert.equal(createCustomerClient({env}),null);
  let hits = 0;
  const call = createCustomerClient({env:customerEnv,request:async () => {hits++; throw Error();}});
  for (const patch of [{verified:false},{entitled:false},{churchId:296},{environment:'production'},{userId:0},{userId:'34'}])
    await assert.rejects(call('workspace',{...actor,...patch},{}),{status:403});
  const create = {request_id:randomUUID(),title:'My request',message:'Question'};
  for (const input of [null,{},[],{...create,ticket:'SUP-2'},{...create,request_id:'x'},
      {...create,message:' '},{...create,title:'x'.repeat(161)},{...create,message:'x'.repeat(2001)},
      {...create,church_id:296},{...create,user_id:35},{...create,product_key:'om-cemetery'},
      {...create,internal_only:false},{...create,context:{name:'private'}},
      {ticket:'SUP-0',request_id:randomUUID(),message:'Hello'}])
    await assert.rejects(call('support',actor,input),{status:400});
  await assert.rejects(call('workspace',actor,{userId:34}),{status:400});
  await assert.rejects(call('../other',actor,{}),{status:400});
  assert.equal(hits,0);
});

test('malformed or unavailable customer service cannot disclose provider data or claim a save', async () => {
  let response;
  const call = createCustomerClient({env:customerEnv,request:async () => {
    if (response instanceof Error) throw response;
    return response;
  }});
  const ticket = inbox.tickets[0];
  for (const change of [{ok:false},{products:['om-records']},{products:['om-journey','unknown']},
      {customer:'invalid'},{tickets:Array(21).fill(ticket)},{tickets:[ticket,ticket]},
      {tickets:[{...ticket,status:'bad'}]},{tickets:[{...ticket,messages:[{from:'staff',body:'secret',internal_only:true}]}]},
      {tickets:[{...ticket,messages:[{from:'internal',body:'secret'}]}]}]) {
    response = Response.json({...inbox,...change});
    await assert.rejects(call('workspace',actor,{}),{status:503});
  }
  for (const status of [400,403,409,500,502]) {
    response = new Response('private diagnostics',{status});
    await assert.rejects(call('workspace',actor,{}),{status:status>=500 ? 503 : status,message:'Customer service unavailable'});
  }
  for (response of [new Error('private'),new Response('<html>'),Response.redirect('https://untrusted.invalid'),
    Response.json({ok:true,replayed:false,ticket:'SUP-2'}),Response.json({ok:true,ticket:'SUP-1'})])
    await assert.rejects(call('support',actor,{ticket:'SUP-1',request_id:randomUUID(),message:'help'}),
      {status:503,message:'Customer service unavailable'});
});

test('product support requires the signed view, fresh access before and after and no parish database or planner', async t => {
  let grant = member, hits = 0, change = () => {}, forbidden = 0;
  const lookup = createStaffLookup({origin,request:async () => Response.json(grant)});
  const customer = createCustomerClient({env:customerEnv,request:async url => {
    hits++; change();
    return url.endsWith('/workspace') ? Response.json(inbox) : Response.json({ok:true,ticket:'SUP-2',replayed:false});
  }});
  function unexpected() { forbidden++; throw Error('Unexpected'); }
  const options = {origin,lookup,pool:{getConnection:unexpected},planTurn:unexpected};
  const signed = createParishOperator({...options,bindSession:true,customer});
  const off = createParishOperator({...options,bindSession:true});
  const unbound = createParishOperator({...options,customer});
  let handler = off;
  const server = createServer((req,res)=>handler(req,res));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const send = (op, body, view='', headers={}) => fetch(
    'http://127.0.0.1:'+server.address().port+'/api/journey/operator/'+op,{
      method:'POST',headers:{origin,cookie,'Content-Type':'application/json','X-OM-Operator':'1','X-Journey-View':view,...headers},
      body:JSON.stringify(body)});
  const disabled = await (await send('session',{})).json();
  assert.equal(disabled.customerEnabled,false);
  assert.equal((await send('workspace',{},disabled.view)).status,403);
  handler = signed;
  const {view,customerEnabled} = await (await send('session',{})).json();
  assert.equal(customerEnabled,true);
  const create = {title:'Support request',message:'No access',request_id:randomUUID()};
  for (const headers of [{cookie:''},{origin:'https://other.invalid'},{'X-Journey-View':''},
      {'X-OM-Operator':'0'},{'Sec-Fetch-Site':'cross-site'}])
    assert.equal((await send('support',create,view,headers)).status,403);
  assert.equal((await send('support',{...create,church_id:296},view)).status,400);
  grant = {...member,userId:35};
  assert.equal((await send('workspace',{},view)).status,403);
  grant = member;
  handler = unbound;
  assert.equal((await send('support',create,view)).status,403);
  assert.equal(hits,0);
  handler = signed;
  const response = await send('workspace',{},view);
  assert.equal(response.headers.get('cache-control'),'private, no-store');
  assert.equal((await response.json()).tickets[0].id,'SUP-50');
  assert.deepEqual(await (await send('support',create,view)).json(),{ok:true,ticket:'SUP-2',replayed:false});
  change = () => { grant = {...member,active:false}; };
  const denied = await send('workspace',{},view);
  assert.equal(denied.status,403);
  assert.deepEqual(await denied.json(),{error:'access_unavailable'});
  assert.equal((await send('support',create,view)).status,403);
  assert.equal(hits,3);
  assert.equal(forbidden,0);
});

const { createHash } = require('node:crypto');
const { createJourneyLookup } = require('../server/mariadb/journey-access.cjs');
const { createParishSignIn } = require('../server/mariadb/parish-signin.cjs');
const { openParishListener } = require('../server/mariadb/parish-listener.cjs');
const realm = 'https://login.example.invalid/realms/';
const parishOrigin = 'https://journey.example.invalid';
const signInEnv = {JOURNEY_AUTH_MODE:'omai', OMJ_KEYCLOAK_ENABLED:'true', JOURNEY_ORIGIN:parishOrigin,
  OMJ_PUBLIC_ORIGIN:parishOrigin, OM_JOURNEY_CUSTOMER_ORIGIN:parishOrigin,
  JOURNEY_DB_CREDENTIAL:'writer', JOURNEY_READER_CREDENTIAL:'reader',
  OMJ_KEYCLOAK_ISSUER:realm+'orthodoxmetrics', OMJ_KEYCLOAK_CLIENT_ID:'journey',
  OMJ_KEYCLOAK_CLIENT_SECRET:'a'.repeat(32), OMAI_COMMERCE_ORIGIN:'https://authority.example.invalid',
  OMAI_SERVICE_ISSUER:realm+'omai', OMAI_SERVICE_CLIENT_ID:'service', OMAI_SERVICE_CLIENT_SECRET:'b'.repeat(32)};
const signInPath = '/api/om-journey/v1/auth/';

test('the parish listener requires explicit independent development authorities and uses the restricted reader',async () => {
  let opened = 0, closed = 0;
  function open(options) {
    opened++;
    assert.equal(options.mode,'omai');
    assert.equal(options.appOrigin,parishOrigin);
    assert.equal(options.customerOrigin,parishOrigin);
    assert.equal(options.readerFile,'reader');
    assert.equal(options.credentialFile,'writer');
    assert.equal(options.access.origin,signInEnv.OMAI_COMMERCE_ORIGIN);
    assert.equal(options.access.getSession({headers:{cookie,authorization:'Bearer browser'}}),null);
    return {close:() => {closed++}};
  }
  for (const change of [{JOURNEY_AUTH_MODE:'om-admin-staff'},{OMJ_KEYCLOAK_ENABLED:undefined},
      {OM_JOURNEY_CUSTOMER_ORIGIN:undefined},{OM_JOURNEY_CUSTOMER_ORIGIN:'https://other.invalid'},
      {JOURNEY_ORIGIN:'https://untrusted.invalid',OMJ_PUBLIC_ORIGIN:'https://untrusted.invalid'},
      {OMJ_PUBLIC_ORIGIN:'https://192.168.1.204'},{OMJ_KEYCLOAK_ISSUER:realm+'omai'},
      {OMAI_COMMERCE_ORIGIN:'http://authority.invalid'},{OMAI_COMMERCE_ORIGIN:'https://user@authority.invalid'},
      {OMJ_KEYCLOAK_ISSUER:realm+'orthodoxmetrics?redirect'},{OMAI_SERVICE_ISSUER:realm+'other'},
      {OMAI_SERVICE_ISSUER:'https://other.invalid/realms/omai'},{OMAI_SERVICE_CLIENT_ID:'journey'},
      {OMAI_SERVICE_CLIENT_SECRET:undefined},{OMJ_KEYCLOAK_CLIENT_SECRET:'b'.repeat(32)},
      {OM_JOURNEY_PRODUCT_TOKEN:'a'.repeat(32)}])
    await assert.rejects(openParishListener({env:{...signInEnv,...change},open}),/identity configuration/);
  for (const site of [origin,origin+':8443','https://192.168.1.204','http://journey.example.invalid',
      'https://user@journey.example.invalid',parishOrigin+'/',parishOrigin+'?state=1',parishOrigin+'#fragment']) {
    const env = {...signInEnv, JOURNEY_ORIGIN:site, OMJ_PUBLIC_ORIGIN:site, OM_JOURNEY_CUSTOMER_ORIGIN:site};
    await assert.rejects(openParishListener({env,open}),/identity configuration/);
  }
  const origins = {appOrigin:parishOrigin,customerOrigin:parishOrigin};
  await assert.rejects(openWorkspace({...origins,mode:'om-admin-staff'}),/development HTTPS origin/);
  await assert.rejects(openWorkspace({appOrigin:parishOrigin,mode:'omai'}),/development HTTPS origin/);
  await assert.rejects(openWorkspace({...origins,mode:'omai'}),/Missing OMAI/);
  assert.equal(opened,0);
  const listener = await openParishListener({env:signInEnv,open});
  await listener.close();
  assert.equal(opened,1);
  assert.equal(closed,1);
});

async function parishFixture(t) {
  const state = {time:1900000000000, calls:[], deliveries:[], grant:member, allowed:true,
    identity:{userId:34,expires:1900000300}, token:{access_token:'person-token',token_type:'Bearer',expires_in:600}};
  const now = () => state.time;
  const request = async (url,options) => {
    state.calls.push({url,...options});
    if (url === realm+'orthodoxmetrics/protocol/openid-connect/token')
      return state.exchange ? state.exchange() : Response.json(state.token);
    if (url === realm+'omai/protocol/openid-connect/token')
      return Response.json({access_token:'service-token',token_type:'Bearer',expires_in:60},{status:state.machineStatus || 200});
    if (url === signInEnv.OMAI_COMMERCE_ORIGIN+'/api/omai/product-access/journey-identity')
      return Response.json(state.identity,{status:state.identityStatus || 200});
    if (url === signInEnv.OMAI_COMMERCE_ORIGIN+'/api/omai/product-access/parishes/46/products/om-journey?userId='+state.identity.userId) {
      if (state.delayCheck) await state.delayCheck();
      return Response.json({allowed:state.allowed});
    }
    throw Error('Untrusted outbound request');
  };
  const signin = createParishSignIn({env:signInEnv,now,request});
  const lookup = createJourneyLookup({...signin.access,now,request,
    membershipFor:(id,church) => id === state.grant?.userId && church === 46 ? state.grant : null});
  const handle = signin.wrap(createParishOperator({origin:parishOrigin, bindSession:true, lookup,
    pool:{getConnection(){ throw Error('Unexpected write'); }},
    customer:async (op,subject,body) => {
      state.deliveries.push({op,user:subject.userId,body});
      if (state.respond) return state.respond();
      return {op,id:subject.userId,church:subject.churchId};
    }}));
  const server = createServer((req,res) => {
    // Simulate the two virtual hosts on the same loopback HTTP test server.
    req.headers.host = new URL(state.staffHost ? origin : parishOrigin).host;
    return handle(req,res);
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(() => { server.close(); signin.close(); });
  const site = 'http://127.0.0.1:'+server.address().port;
  const post = (path,session='',headers={},body) => fetch(site+signInPath+path,
    {method:'POST',redirect:'manual',headers:{cookie:session,origin:parishOrigin,...headers},body});
  const start = async (session) => {
    const response = await post('start',session);
    assert.equal(response.status,303);
    assert.equal(response.headers.get('cache-control'),'private, no-store');
    assert.equal(response.headers.get('referrer-policy'),'no-referrer');
    const url = new URL(response.headers.get('location'));
    const login = response.headers.getSetCookie().find(c => c.startsWith('__Host-omj-login='));
    assert.match(login,/^__Host-omj-login=[\w-]{43}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=300$/);
    return {url,session:login.split(';')[0],params:new URLSearchParams({code:'issued-code',
      state:url.searchParams.get('state'),iss:signInEnv.OMJ_KEYCLOAK_ISSUER,session_state:'opaque'})};
  };
  const callback = ({session,params}) => fetch(site+signInPath+'callback?'+params,
    {redirect:'manual',headers:{cookie:session,authorization:'Bearer forged'}});
  const operator = (session,op='session',view='',body={}) => fetch(site+'/api/journey/operator/'+op,{
    method:'POST',headers:{origin:parishOrigin,cookie:session,'Content-Type':'application/json','X-OM-Operator':'1',
      'X-Journey-View':view,authorization:'Bearer forged','X-User-Id':'123'},body:JSON.stringify(body)});
  const login = async previous => {
    const response = await callback(await start(previous));
    const session = response.headers.getSetCookie().find(c => c.startsWith('__Host-omj-session=')).split(';')[0];
    const signed = await (await operator(session)).json();
    assert.equal(signed.userId,state.identity.userId);
    return {session,view:signed.view};
  };
  return {state,post,start,callback,operator,login};
}

test('parish PKCE binds the browser and user, keeps credentials on the server and enforces revocation', async t => {
  const {state,post,start,callback,operator} = await parishFixture(t);
  state.staffHost = true;
  assert.equal((await post('start')).status,403);
  assert.equal((await operator(cookie)).headers.get('x-journey-signin'),null);
  state.staffHost = false;
  const forged = await operator(cookie);
  assert.equal(forged.status,403);
  assert.equal(forged.headers.get('x-journey-signin'),'parish');
  for (const headers of [{origin},{origin:''},{origin:'https://other.invalid'},{'sec-fetch-site':'cross-site'}])
    assert.equal((await post('start','',headers)).status,403);
  assert.equal((await post('start','',{},'user_id=34')).status,403);
  const flow = await start();
  const {url} = flow;
  assert.equal(url.origin+url.pathname,realm+'orthodoxmetrics/protocol/openid-connect/auth');
  assert.equal(url.searchParams.get('response_type'),'code');
  assert.equal(url.searchParams.get('scope'),'openid');
  assert.equal(url.searchParams.get('code_challenge_method'),'S256');
  assert.equal(url.searchParams.get('redirect_uri'),parishOrigin+signInPath+'callback');
  assert.equal(url.searchParams.get('client_id'),'journey');
  assert.doesNotMatch(url.href,/secret|code_verifier|access_token/);
  for (const session of ['',cookie,(await start()).session,flow.session+'; '+flow.session])
    assert.equal((await callback({...flow,session})).headers.get('location'),'/om-journey/?signin=failed');
  assert.equal(state.calls.length,0);
  const result = await callback(flow);
  assert.equal(result.headers.get('location'),'/om-journey/');
  assert.equal(await result.text(),'');
  const line = result.headers.getSetCookie().find(c => c.startsWith('__Host-omj-session='));
  assert.match(line,/^__Host-omj-session=[\w-]{43}; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=300$/);
  const session = line.split(';')[0];
  assert.notEqual(session.split('=')[1],flow.session.split('=')[1]);
  assert.equal((await callback(flow)).headers.get('location'),'/om-journey/?signin=failed');
  assert.equal(state.calls.length,2);
  const exchange = state.calls[0].body;
  assert.equal(exchange.get('grant_type'),'authorization_code');
  assert.equal(exchange.get('code'),'issued-code');
  assert.equal(exchange.get('redirect_uri'),parishOrigin+signInPath+'callback');
  assert.equal(exchange.get('client_secret'),signInEnv.OMJ_KEYCLOAK_CLIENT_SECRET);
  assert.equal(createHash('sha256').update(exchange.get('code_verifier')).digest('base64url'),
    url.searchParams.get('code_challenge'));
  assert.equal((await operator(session+'; '+session)).status,403);
  const ok = await operator(session);
  assert.equal(ok.headers.get('x-journey-signin'),'parish-session');
  const subject = await ok.json();
  assert.equal(subject.userId,34);
  assert.equal(subject.churchId,46);
  assert.doesNotMatch(JSON.stringify(subject),/token|secret|Bearer/i);
  assert.deepEqual(Object.fromEntries(state.calls[3].body),{grant_type:'client_credentials',
    client_id:'service',client_secret:signInEnv.OMAI_SERVICE_CLIENT_SECRET});
  assert.deepEqual(await (await operator(session,'workspace',subject.view)).json(),{op:'workspace',id:34,church:46});
  for (const call of state.calls) {
    assert.equal(call.redirect,'error');
    assert.equal(call.credentials,'omit');
    assert.equal(call.cache,'no-store');
    assert.equal(call.headers.Cookie,undefined);
    if (call.method === 'GET') assert.equal(call.headers.Authorization,
      call.url.endsWith('journey-identity') ? 'Bearer person-token' : 'Bearer service-token');
  }
  state.allowed = false;
  assert.equal((await operator(session,'workspace',subject.view)).status,403);
  state.allowed = true;
  state.grant = {...member,churchId:296};
  assert.equal((await operator(session)).status,403);
  state.grant = {...member,capabilities:['admin']};
  assert.equal((await operator(session)).status,403);
  state.grant = member;
  state.identity.userId = 35;
  assert.equal((await operator(session)).status,403);
  state.identity.userId = 34;
  state.time += 65000;
  state.machineStatus = 403;
  assert.equal((await operator(session)).status,403);
  state.machineStatus = 200;
  assert.equal((await post('logout',session,{origin:'https://other.invalid'})).status,403);
  assert.equal((await operator(session)).status,200);
  assert.equal((await post('logout',session)).headers.get('location'),'/om-journey/');
  assert.equal((await operator(session)).status,403);
});

test('parish sign-in refuses stale or malformed callbacks, provider failures and expired server sessions',async t => {
  const {state,start,callback,operator} = await parishFixture(t);
  const fail = async flow => {
    const result = await callback(flow);
    assert.equal(result.headers.get('location'),'/om-journey/?signin=failed');
    assert.equal(result.headers.getSetCookie().some(c => c.startsWith('__Host-omj-session=')),false);
    assert.equal(await result.text(),'');
  };
  for (const [key,value] of [['state','wrong'],['code',''],['iss',realm+'omai'],['user_id','123'],['error','denied']]) {
    const flow = await start();
    flow.params.set(key,value);
    await fail(flow);
  }
  const duplicate = await start();
  duplicate.params.append('state',duplicate.params.get('state'));
  await fail(duplicate);
  const late = await start();
  state.time += 300000;
  await fail(late);
  assert.equal(state.calls.length,0);
  state.time -= 300000;
  for (const response of [Response.redirect('https://other.invalid'),Response.json({access_token:'bad'}),
      Response.json({...state.token,expires_in:0}),Response.json({...state.token,access_token:'bad\nheader'}),
      Response.json(state.token,{status:403}),Error('private provider details')]) {
    state.exchange = () => { if (response instanceof Error) throw response; return response; };
    const flow = await start();
    await fail(flow);
    await fail(flow);
  }
  state.exchange = null;
  state.identityStatus = 403;
  await fail(await start());
  state.identityStatus = 200;
  state.identity.expires = state.time/1000;
  await fail(await start());
  state.identity.expires += 30;
  const result = await callback(await start());
  const session = result.headers.getSetCookie().find(c => c.startsWith('__Host-omj-session=')).split(';')[0];
  assert.equal((await operator(session)).status,200);
  state.time += 30000;
  const calls = state.calls.length;
  assert.equal((await operator(session)).status,403);
  assert.equal(state.calls.length,calls);
});

test('a second callback or sign-out during the exchange cannot establish another parish session', async t => {
  const {state,start,post,callback} = await parishFixture(t);
  const entered = Promise.withResolvers(), delayed = Promise.withResolvers();
  state.exchange = () => { entered.resolve(); return delayed.promise; };
  const flow = await start();
  const first = callback(flow);
  await entered.promise;
  assert.equal((await callback(flow)).headers.get('location'),'/om-journey/?signin=failed');
  await post('logout',flow.session);
  delayed.resolve(Response.json(state.token));
  assert.equal((await first).headers.get('location'),'/om-journey/?signin=failed');
  assert.equal(state.calls.filter(c => c.method === 'POST').length,1);
});

test('old support and parish drafts cannot cross a replaced session, even for the same user',async t => {
  const {state,login,operator} = await parishFixture(t);
  const old = await login();
  const draft = {request_id:randomUUID(),title:'Old subject',message:'Previous account'};
  const vendor = {action:'vendors.create',operationId:randomUUID(),values:{name:'Previous supplier'}};
  let previous = old;
  for (const id of [34,35]) {
    state.identity.userId = id;
    state.grant = {...member,userId:id};
    const next = await login(previous.session);
    assert.notEqual(next.view,previous.view);
    assert.equal((await operator(previous.session)).status,403);
    for (const [op,body] of [['session',{}],['workspace',{}],['support',draft],
        ['context',{userId:id}],['confirm',{...vendor,userId:id}]]) {
      const stale = await operator(next.session,op,previous.view,body);
      assert.equal(stale.status,403);
      assert.deepEqual(await stale.json(),{error:'access_unavailable'});
    }
    assert.equal(state.deliveries.length,0);
    assert.equal((await operator(next.session,'session',next.view)).status,200);
    previous = next;
  }
  assert.equal((await operator(previous.session,'support',previous.view,{title:'New',message:'New request'})).status,200);
  assert.deepEqual(state.deliveries,[{op:'support',user:35,body:{title:'New',message:'New request'}}]);
});

test('a pending authority check cannot outlive sign-out, expiry or membership revocation', async t => {
  for (const loss of ['logout','expired','suspended']) {
    const {state,login,operator,post} = await parishFixture(t);
    const {session,view} = await login();
    const arrived = Promise.withResolvers(), gate = Promise.withResolvers();
    state.delayCheck = () => { arrived.resolve(); return gate.promise; };
    const sending = operator(session,'support',view,{title:'Test',message:'Sensitive draft'});
    await arrived.promise;
    if (loss === 'logout') await post('logout',session);
    if (loss === 'expired') state.time += 300001;
    if (loss === 'suspended') state.grant = null;
    gate.resolve();
    assert.equal((await sending).status,403);
    assert.equal(state.deliveries.length,0);
    if (loss === 'suspended') {
      state.grant = member;
      assert.equal((await operator(session)).status,200);
      assert.equal(state.deliveries.length,0);
    }
  }
});

test('late customer responses cannot expose history or preserve native actions after parish suspension',async t => {
  const {state,operator,login} = await parishFixture(t);
  const {session,view} = await login();
  for (const status of [200,403,503]) {
    const arrived = Promise.withResolvers(), gate = Promise.withResolvers();
    state.respond = async () => {
      arrived.resolve();
      await gate.promise;
      if (status !== 200) throw Object.assign(Error('Private failure'),{status});
      return inbox;
    };
    const history = operator(session,'workspace',view);
    await arrived.promise;
    state.grant = null;
    gate.resolve();
    const response = await history;
    assert.equal(response.status,403);
    assert.deepEqual(await response.json(),{error:'access_unavailable'});
    assert.equal((await operator(session,'context',view,{userId:34})).status,403);
    state.grant = member;
  }
  state.respond = () => { throw Object.assign(Error('Private failure'),{status:403}); };
  assert.deepEqual(await (await operator(session,'workspace',view)).json(),{error:'customer_denied'});
  assert.equal((await operator(session,'session',view)).status,200);
});
