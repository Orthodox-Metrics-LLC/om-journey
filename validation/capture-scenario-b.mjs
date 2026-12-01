// Test harness only. Import this into a local, isolated Scenario B run.
// It performs NO app actions; call capture AFTER the real action has committed.
import {mkdir, mkdtemp, writeFile} from 'node:fs/promises';
import {resolve, join} from 'node:path';
import {createHash} from 'node:crypto';

const phases = ['before','completed','attached','posted','retried'];
const requiredId = {attached:'invoiceId',posted:'expenseId',retried:'retryExpenseId'};
const tables = ['oj_tenants','oj_facilities','oj_assets','oj_vendors','oj_financial_categories','oj_maintenance_tasks','oj_transactions','oj_documents'];
const insist = (ok, why) => {if (!ok) throw Error(why);};
const writeOnce = (file, body) => writeFile(file, body, {flag:'wx',mode:0o600});

export async function createScenarioBCapture({outputRoot, buildIdentity, expectedOrigin, storage = {database:'om-journey-demo-v1',store:'state',key:'current'}}) {
  const url = new URL(expectedOrigin);
  insist(['http:','https:'].includes(url.protocol) && (['127.0.0.1','localhost','[::1]'].includes(url.hostname) || url.hostname.endsWith('.test')),'Use only an isolated local test origin and fresh browser profile.');
  insist(typeof buildIdentity === 'string' && buildIdentity.trim(),'Supply the actual build commit or source archive digest being exercised.');
  insist(['database','store','key'].every(k=>typeof storage[k]==='string' && storage[k].trim()),'Provide the exact storage contract for this version.');
  await mkdir(outputRoot,{recursive:true});
  const directory = await mkdtemp(join(resolve(outputRoot),'scenario-b-'));
  const paths = {}, ids = {}, receipts = [];
  let gen, ctx, done = false;
  const origin = url.origin;

  async function capture(page, phase, result = {}) {
    insist(!done && phase === phases[receipts.length], 'Expected next phase: '+(phases[receipts.length] || 'none'));
    insist(new URL(page.url()).origin===origin, 'Capture page is not the specified isolated test origin.');
    if (!ctx) ctx = page.context();
    insist(page.context()===ctx, 'Capture all five phases in one disposable browser context.');
    const idKey = requiredId[phase];
    if (idKey) insist(typeof result[idKey] === 'string' && result[idKey].trim(), 'Supply '+idKey+' from the actual successful command/receipt, not an inferred row number.');

    const captured = await page.evaluate(async ({storage,tables,origin}) => {
      if (location.origin!==origin) throw Error('Origin changed during capture.');
      const available = await indexedDB.databases();
      if (!available.some(x=>x.name===storage.database)) throw Error('Expected demo DB not present. Check storage mode, completion of bootstrap and revision schema; no database will be created.');
      const db = await new Promise((yes,no) => {
        const req = indexedDB.open(storage.database);
        req.onupgradeneeded = () => req.transaction.abort(); // Never initialize or migrate a missing store.
        req.onerror = () => no(req.error);
        req.onblocked = () => no(Error('Cannot open existing demo DB: blocked.'));
        req.onsuccess = () => yes(req.result);
      });
      try {
        if (!db.objectStoreNames.contains(storage.store)) throw Error('Expected state store missing.');
        const s = await new Promise((yes,no) => {
          const tx=db.transaction(storage.store,'readonly'), req=tx.objectStore(storage.store).get(storage.key);
          tx.oncomplete=()=>yes(req.result); tx.onabort=()=>no(tx.error||Error('State read aborted.'));
        });
        if (!s?.records || !Array.isArray(s.authorization?.documentPolicies) || typeof s.generation!=='string' || !s.generation) throw Error('Unrecognized state layout: inspect this revision; do not write an empty or reduced substitute.');
        const tenant=s.records.oj_tenants;
        if (!Array.isArray(tenant) || tenant.length!==1 || tenant[0].tenant_id!=='1' || tenant[0].external_church_id!=='demo-st-mark') throw Error('Refusing to capture a non-fixture parish.');
        const records={};
        for (const table of tables) {
          const rows=s.records[table];
          if (!Array.isArray(rows) || rows.some(x=>x.tenant_id!=='1')) throw Error('Missing or out-of-parish records in '+table);
          records[table]=rows;
        }
        return {generation:s.generation, phaseState:{records,authorization:{documentPolicies:s.authorization.documentPolicies}}};
      } finally {db.close();}
    },{storage,tables,origin});
    if(gen===undefined) gen=captured.generation;
    insist(gen===captured.generation,'Demo reset or changed during the run. Start a new capture.');
    const name=phase+'.json', body=JSON.stringify(captured.phaseState);
    await writeOnce(join(directory,name),body);
    paths[phase]=name;
    if(idKey)ids[idKey]=result[idKey];
    receipts.push({phase,filename:name,sha256:createHash('sha256').update(body).digest('hex'),observedAt:new Date().toISOString()});
  }
  async function finish() {
    insist(!done && receipts.length===phases.length,'Run all five real phases once, in order; a partial run is not evidence of completion.');
    const path=join(directory,'evidence.json');
    await writeOnce(join(directory,'capture-info.json'),JSON.stringify({buildIdentity,origin,storage,resetGeneration:gen,receipts,status:'captured, pending independent verifier'},null,2)+'\n');
    await writeOnce(path,JSON.stringify({...paths,...ids},null,2)+'\n'); done=true;
    return path;
  }
  return {directory,capture,finish};
}
