'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {createServer} = require('node:http');
const {randomUUID} = require('node:crypto');
const {options, verifyStore} = require('../server/mariadb/dev-store.cjs');
const {createParishCommands} = require('../server/mariadb/commands.cjs');
const {createStaffHandler} = require('../server/mariadb/parish-runtime.cjs');

test('only a dedicated connection with encrypted transport and parish table grants passes', async t => {
  const socketPath = process.env.JOURNEY_TEST_SOCKET;
  assert.ok(socketPath?.startsWith('/') && process.env.JOURNEY_TEST_CA);
  const mysql = require('mysql2/promise');
  const root = await mysql.createConnection({socketPath,user:'root',database:'om_church_46_dev'});
  t.after(()=>root.end());
  const [fixture] = await root.query("SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME='journey_disposable_fixture'");
  assert.equal(fixture.length,1);
  const user = 'test_journey_operator';
  const password = process.env.JOURNEY_TEST_DB_KEY || randomUUID();
  const settings = {user,password,host:'om-devdb.om.internal',ca:fs.readFileSync(process.env.JOURNEY_TEST_CA,'utf8')};
  assert.throws(()=>options({...settings,user:'root'}),/invalid_configuration/);
  assert.throws(()=>options({...settings,host:'omdb'}),/invalid_configuration/);
  const opts = options({...settings,database:'other',socketPath:'/no/socket',multipleStatements:true});
  assert.equal(opts.database,'om_church_46_dev');
  assert.equal(opts.socketPath,undefined);
  assert.equal(opts.multipleStatements,false);
  assert.equal(opts.ssl.verifyIdentity,true);
  await root.query("CREATE USER 'test_journey_operator'@'localhost' IDENTIFIED BY ? REQUIRE SSL",[password]);
  await root.query("GRANT SELECT ON om_church_46_dev.journey_parish TO 'test_journey_operator'@'localhost'");
  const connect = () => mysql.createPool({...opts,socketPath,connectionLimit:1});
  const limited = connect();
  try { await assert.rejects(verifyStore(limited),/account_incomplete/); }
  finally { await limited.end(); }
  for (const table of ['people','households','facilities','command_receipts'])
    await root.query("GRANT SELECT,INSERT ON om_church_46_dev.journey_" + table + " TO 'test_journey_operator'@'localhost'");
  for (const table of ['membership_history','audit','vendors','assets'])
    await root.query("GRANT INSERT ON om_church_46_dev.journey_" + table + " TO 'test_journey_operator'@'localhost'");
  const pool = connect();
  t.after(()=>pool.end());
  await verifyStore(pool);
  const server = createServer(createStaffHandler(pool,()=>assert.fail('Unexpected operator request')));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const health = await fetch('http://127.0.0.1:'+server.address().port+'/healthz');
  assert.equal(health.status,200);
  assert.equal((await health.json()).database,true);
  await assert.rejects(pool.query('SELECT id FROM baptism_records'), {code:'ER_TABLEACCESS_DENIED_ERROR'});
  await assert.rejects(pool.query('SELECT id FROM journey_vendors'), {code:'ER_TABLEACCESS_DENIED_ERROR'});
  const execute = createParishCommands({pool, authorize:async()=>({userId:5,churchId:46,
    environment:'development',allowed:true,verified:true,entitled:true})});
  const save = (action,values) => execute(null,{action,values,operationId:randomUUID()},'ombrain');
  const family = await save('people.createFamily',{firstName:'Access',lastName:'Fixture',householdName:'Access test',status:'visitor'});
  const [[person]] = await root.execute('SELECT household_id FROM journey_people WHERE id=?',[family.id]);
  await save('people.addPerson',{firstName:'Grant',lastName:'Fixture',householdId:person.household_id,status:'visitor'});
  const facility = await save('facilities.create',{name:'Fixture Room',facility_type:'hall'});
  await save('assets.create',{name:'Fixture Table',quantity:'1',category:'Fixtures',condition:'good',status:'active',unit:'each',facility_id:facility.id});
  await save('vendors.create',{name:'Fixture Supplier'});
  await root.query("GRANT SELECT ON om_church_46_dev.baptism_records TO 'test_journey_operator'@'localhost'");
  await assert.rejects(verifyStore(pool),/account_too_broad/);
  await root.query("REVOKE SELECT ON om_church_46_dev.baptism_records FROM 'test_journey_operator'@'localhost'");
  await verifyStore(pool);
});
