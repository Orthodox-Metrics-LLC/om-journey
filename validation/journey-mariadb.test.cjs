'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createParishCommands } = require('../server/mariadb/commands.cjs');

test('standalone parish commands, disposable MariaDB only', async t => {
  const socketPath = process.env.JOURNEY_TEST_SOCKET;
  assert.ok(socketPath && socketPath.startsWith('/'), 'Requires the disposable workflow socket');
  const mysql = require('mysql2/promise');
  const pool = mysql.createPool({socketPath, user:'root', database:'om_church_46_dev', connectionLimit:4});
  t.after(() => pool.end());
  const read = async (sql, args=[]) => (await pool.execute(sql,args))[0];
  const count = async table => (await read('SELECT COUNT(*) AS n FROM ' + table))[0].n;
  assert.equal((await read("SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME='journey_disposable_fixture'")).length, 1);
  assert.equal(await count('journey_command_receipts'), 0);
  const session = Symbol('server session');
  const identity = { userId:5, churchId:46, environment:'development', verified:true, entitled:true, allowed:true };
  const allowed = new Set(['people.manage','facilities.create','assets.create','vendors.create']);
  const authorize = async (cookie, capability) => {
    assert.equal(cookie, session);
    assert.ok(allowed.has(capability));
    return identity;
  };
  const run = createParishCommands({pool, authorize});
  const command = (action, values) => ({action, values, operationId:randomUUID()});
  const family = command('people.createFamily',{householdName:"O'Brien", firstName:'Synthetic', lastName:"O'Brien", birthDate:'2000-02-29', status:'visitor'});
  let householdId;
  await t.test('two concurrent attempts commit one household and one history entry', async () => {
    const results = await Promise.all([run(session, family, 'ombrain'), run(session, family, 'ombrain')]);
    assert.equal(results[0].id, results[1].id);
    assert.deepEqual(results.map(r=>r.replayed).sort(), [false,true]);
    const [person] = await read('SELECT household_id, is_anchor, last_name, directory_visible FROM journey_people WHERE id=?',[results[0].id]);
    assert.equal(person.last_name,"O'Brien");
    assert.equal(person.is_anchor,1);
    assert.equal(person.directory_visible,0);
    householdId = person.household_id;
    assert.equal(await count('journey_households'),1);
    assert.equal(await count('journey_membership_history'),1);
    assert.equal(await count('journey_audit'),2);
    await assert.rejects(run(session,{...family,values:{...family.values,firstName:'Changed'}},'ombrain'),/different inputs/);
    await assert.rejects(run(session,{...family,operationId:randomUUID()},'application'),/Possible existing person/);
  });
  await t.test('existing household accepts a person with a distinct history and origin', async () => {
    const add = command('people.addPerson',{householdId,firstName:'Second',lastName:"O'Brien",status:'active'});
    const person = await run(session,add,'application');
    const [row] = await read('SELECT is_anchor, household_id FROM journey_people WHERE id=?',[person.id]);
    assert.equal(row.is_anchor,0);
    assert.equal(row.household_id,householdId);
    assert.equal(await count('journey_membership_history'),2);
    assert.equal((await read('SELECT origin FROM journey_audit WHERE entity_id=?',[person.id]))[0].origin,'application');
    await assert.rejects(run(session,command('people.addPerson',{...add.values,firstName:'Third',householdId:randomUUID()}),'application'),/unavailable/);
    await assert.rejects(run(session,command('people.addPerson',{...add.values,churchId:296}),'application'),/Unexpected field/);
  });
  await t.test('wrong tenant, invalid user, revoked access and changed actor cannot read receipts or save', async () => {
    const vendor = command('vendors.create',{name:'Rollback test'});
    for (const item of [{churchId:296},{userId:2147483648},{verified:false},{entitled:false},{environment:'production'}]) {
      const deny = createParishCommands({pool, authorize:async()=>({...identity,...item})});
      await assert.rejects(deny(session,vendor,'ombrain'),/access unavailable/);
    }
    for (const attempt of [vendor,family]) {
      for (const change of [{allowed:false},{userId:9}]) {
        let calls = 0;
        const revoke = createParishCommands({pool, authorize:async()=>++calls===1? identity:{...identity,...change}});
        await assert.rejects(revoke(session,attempt,'ombrain'),/access unavailable|Account changed/);
        assert.equal(calls,2);
      }
    }
    assert.equal(await count('journey_vendors'),0);
    assert.equal(await count('journey_command_receipts'),2);
    assert.equal(await count('journey_audit'),3);
  });
  await t.test('refuses a pooled session with work in progress and discards its transaction', async () => {
    const db = await pool.getConnection();
    await db.beginTransaction();
    await db.execute("INSERT INTO journey_vendors (church_id, id, name) VALUES(46, UUID(), 'Unrelated work')");
    const dirty = createParishCommands({ pool:{getConnection:async()=>db}, authorize });
    await assert.rejects(dirty(session,command('vendors.create',{name:'New work'}),'application'),/Unsafe database session/);
    assert.equal(await count('journey_vendors'),0);
  });
  await t.test('vendor, facility and linked asset with exact quantity and cents', async () => {
    await run(session,command('vendors.create',{name:"Synthetic D'Angelo",email:'synthetic@example.invalid'}),'application');
    const hall = await run(session,command('facilities.create',{name:'Test Hall',facility_type:'hall'}),'ombrain');
    const asset = {name:'Test asset', category:'Furniture', quantity:'1.2500', unit:'each', status:'active', condition:'good', facility_id:hall.id, value:'10.09'};
    await assert.rejects(run(session,command('assets.create',{...asset,facility_id:randomUUID()}),'ombrain'),/Facility is unavailable/);
    await assert.rejects(run(session,command('assets.create',{...asset,value:'1.001'}),'ombrain'),/Check asset value/);
    const saved = await run(session,command('assets.create',asset),'ombrain');
    const [row] = await read('SELECT quantity,acquisition_cents,facility_id FROM journey_assets WHERE id=?',[saved.id]);
    assert.equal(row.acquisition_cents,1009);
    assert.equal(row.quantity,'1.2500');
    assert.equal(row.facility_id,hall.id);
    assert.equal(await count('journey_vendors'),1);
    assert.equal(await count('journey_command_receipts'),5);
    assert.equal(await count('journey_audit'),6);
  });
  await t.test('authenticated HTTP context filters linked data and blocks spoofed or stale accounts', async () => {
    const {createServer} = require('node:http');
    const {createParishOperator} = require('../server/mariadb/operator.cjs');
    let handler;
    const server = createServer((req,res) => handler(req,res));
    await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
    t.after(() => server.close());
    const origin = 'http://127.0.0.1:' + server.address().port;
    let privileges = ['vendors.create'];
    const lookup = async req => req.headers.cookie === 'session=fixture' ? {...identity,capabilities:privileges} : null;
    handler = createParishOperator({pool,lookup,origin});
    const request = (part, values={}, overrides={}) => fetch(origin+'/api/journey/operator/'+part,{
      method:'POST',headers:{origin,'Content-Type':'application/json','X-OM-Operator':'1',cookie:'session=fixture',...overrides},
      body:JSON.stringify({userId:5,...values})
    });
    assert.equal((await request('context',{}, {cookie:'', 'X-Demo-Role':'admin'})).status,403);
    assert.equal((await request('context',{}, {origin:'https://example.invalid'})).status,403);
    assert.equal((await request('context',{userId:8})).status,403);
    assert.equal((await request('context',{churchId:46})).status,403);
    assert.deepEqual(await (await request('context')).json(),{userId:5,churchId:46,actions:['vendors.create'],households:[],facilities:[]});
    assert.equal((await request('confirm',family)).status,403);
    privileges = ['people.manage','assets.create'];
    const view = await (await request('context')).json();
    assert.equal(view.households[0].id, householdId);
    assert.deepEqual(view.facilities,[]);
    privileges.push('facilities.read');
    assert.equal((await (await request('context')).json()).facilities.length,1);
    assert.equal((await (await request('confirm',family)).json()).replayed,true);
    privileges = [];
    assert.equal((await request('confirm',family)).status,403);
    assert.equal(await count('journey_command_receipts'),5);
  });
});
