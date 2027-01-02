'use strict';
// Run only inside the separate Node container in journey-dev-tcp.sh.
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const fs = require('node:fs');
const {createServer} = require('node:http');
const {openParishOperator} = require('../server/mariadb/development.cjs');
const {createMembershipFor} = require('../server/mariadb/parish-access.cjs');
const {openDevelopmentStore,openMembershipReader} = require('../server/mariadb/dev-store.cjs');
const {createParishCommands, parishContext} = require('../server/mariadb/commands.cjs');

async function main() {
  assert.ok(fs.existsSync('/.dockerenv'));
  const reader = await openMembershipReader('/run/om-journey/parish-reader.json');
  try {
    const membership = createMembershipFor(reader);
    const member = await membership(7,46);
    if (process.argv[2] === '--deny-membership') {
      assert.equal(member,null);
      return;
    }
    assert.deepEqual(member.capabilities,['vendors.create']);
    assert.equal(member.settings.currency,'CAD');
    assert.deepEqual((await membership(9,46)).capabilities,['vendors.create']);
    for (const id of [8,10,11,12,13,14]) assert.equal(await membership(id,46),null);
    const conn = await reader.getConnection();
    try {
      const [[target]] = await conn.query('SELECT DATABASE() AS db_name');
      assert.equal(target.db_name,'om_church_46_dev');
      const [rows] = await conn.query('SELECT church_id,user_id FROM om_admin_dev.om_journey_46_ready ORDER BY user_id');
      assert.deepEqual(rows.map(row=>[row.church_id,row.user_id]),[[46,7],[46,9]]);
      await assert.rejects(conn.query('SELECT id FROM orthodoxmetrics_db_dev.users LIMIT 0'),err=>err.errno===1142);
      await assert.rejects(conn.query('SELECT id FROM orthodoxmetrics_db_dev.churches LIMIT 0'),err=>err.errno===1142);
      await assert.rejects(conn.query('SELECT id FROM journey_people LIMIT 0'),err=>err.errno===1142);
      await assert.rejects(conn.query('SELECT id FROM baptism_records LIMIT 0'),err=>err.errno===1142);
    } finally { await conn.release(); }
    console.log('PASS separate TLS reader, settings, module intersections and grant isolation');
  } finally { await reader.end(); }
  if (process.argv[2] === '--check-reader') return;
  const pool = await openDevelopmentStore(process.env.JOURNEY_DB_CREDENTIAL);
  const actor = {userId:7,churchId:46,allowed:true,verified:true,entitled:true,environment:'development',
    capabilities:['people.manage','assets.create','vendors.create','facilities.create','facilities.read']};
  try {
    const conn = await pool.getConnection();
    try {
      const [[row]] = await conn.query("SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='baptism_records'");
      assert.equal(row.n,0);
      await assert.rejects(conn.query('SELECT id FROM baptism_records LIMIT 0'),err=>err.errno===1142);
      await assert.rejects(conn.query('SELECT id FROM journey_audit LIMIT 0'),err=>err.errno===1142);
    } finally { await conn.release(); }
    const run = createParishCommands({pool,authorize:async()=>actor});
    const save = (action,values,operationId=randomUUID())=>run(null,{action,values,operationId},'ombrain');
    const id = randomUUID();
    const values = {firstName:'One',lastName:'Test',householdName:'Test household',status:'visitor'};
    const created = await save('people.createFamily',values,id);
    const replay = await save('people.createFamily',values,id);
    assert.equal(replay.id,created.id);
    assert.equal(replay.replayed,true);
    const view = await parishContext(pool,actor);
    assert.equal(view.households.length,1);
    await save('people.addPerson',{firstName:'Two',lastName:'Test',householdId:view.households[0].id,status:'visitor'});
    const hall = await save('facilities.create',{name:'Test room',facility_type:'hall'});
    await save('assets.create',{facility_id:hall.id,name:'Test asset',category:'Seating',condition:'good',status:'active',quantity:'1.25',unit:'unit',value:'1.25'});
    await save('vendors.create',{name:'Test supplier'});
    console.log('PASS isolated TCP and verified TLS, five saves, household readback, receipt replay, grant restrictions');
  } finally { await pool.end(); }
}
// Driver errors may contain connection details. Report only the failing code.
async function authorizedApi() {
  let allowed = true, api;
  const server = createServer((req,res)=>api.handle(req,res));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const appOrigin = 'http://127.0.0.1:' + server.address().port;
  try {
    api = await openParishOperator({credentialFile:process.env.JOURNEY_DB_CREDENTIAL, appOrigin, access:{
      origin:'https://authority.example.invalid',
      getSession: async req=>req.headers.cookie === 'session=synthetic' ? {userId:7,accessToken:'fake-user'} : null,
      getServiceToken:async()=>'fake-service',
      membershipFor:async(userId,churchId)=>({userId,churchId,environment:'development',active:true,capabilities:['vendors.create']}),
      request:async url=>Response.json(url.endsWith('/journey-identity') ?
        {userId:7,expires:Math.floor(Date.now()/1000)+300} : {allowed}),
    }});
    const post = async (op,data={})=>fetch(appOrigin + '/api/journey/operator/' + op,{method:'POST',
      headers:{origin:appOrigin,'Content-Type':'application/json','X-OM-Operator':'1',cookie:'session=synthetic'},
      body:JSON.stringify({userId:7,...data})});
    const context = await (await post('context')).json();
    assert.deepEqual(context.actions,['vendors.create']);
    const vendor = {action:'vendors.create',operationId:randomUUID(),values:{name:'Session vendor'}};
    assert.equal((await post('confirm',vendor)).status,200);
    assert.equal((await post('confirm',{...vendor,action:'people.createFamily'})).status,403);
    allowed = false;
    assert.equal((await post('confirm',vendor)).status,403);
    console.log('PASS scoped provider decision, authenticated save and access revocation with simulated OMAI');
  } finally {
    server.close();
    await api?.close();
  }
}
main().then(() => process.argv[2] ? undefined : authorizedApi()).catch(err => {
  console.error('TCP test failed',err.code || err.name,err.errno || '',err.stack?.split('\n').filter(l=>l.trim().startsWith('at ')&&l.includes('.cjs:')).slice(0,3));
  process.exitCode = 1;
});
