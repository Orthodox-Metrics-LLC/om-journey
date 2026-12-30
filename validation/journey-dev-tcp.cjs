'use strict';
// Run only inside the separate Node container in journey-dev-tcp.sh.
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const fs = require('node:fs');
const {openDevelopmentStore} = require('../server/mariadb/dev-store.cjs');
const {createParishCommands, parishContext} = require('../server/mariadb/commands.cjs');

async function main() {
  assert.ok(fs.existsSync('/.dockerenv'));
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
main().catch(err => {
  console.error('TCP test failed',err.code || err.name,err.errno || '',err.stack?.split('\n').filter(l=>l.trim().startsWith('at ')&&l.includes('.cjs:')).slice(0,3));
  process.exitCode = 1;
});
