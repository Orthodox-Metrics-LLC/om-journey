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
