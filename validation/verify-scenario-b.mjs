/**
 * Independent after-the-fact verifier of Scenario B's eight business collections.
 * node verify-scenario-b.mjs evidence.json [--expect-seed-finance]
 * evidence = {before, completed, attached, posted, retried, invoiceId, expenseId, retryExpenseId?}
 * Each phase is a repository snapshot (.records), the raw eight-array object,
 * or a JSON file path relative to evidence.json. Use deep captures from the
 * actual app, including pre-action data. Exclude unrelated activity during this test.
 * The returned command IDs are strings, not guesses based on current record counts.
 */
import {readFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {isDeepStrictEqual as equal} from 'node:util';
import {fileURLToPath} from 'node:url';

const tables=['oj_tenants','oj_facilities','oj_assets','oj_vendors','oj_financial_categories','oj_maintenance_tasks','oj_transactions','oj_documents'];
const phases=['before','completed','attached','posted','retried'];
const requireThat=(test,msg)=>{if(!test) throw Error(msg)};
const money=s=>{
  requireThat(typeof s==='string' && /^\d+(\.\d{1,2})?$/.test(s),'Invalid decimal money string');
  const [i,d='']=s.split('.');return BigInt(i)*100n+BigInt(d.padEnd(2,'0'));
};
const usd=c=>{const v=c<0n?-c:c;return (c<0n?'-':'')+String(v/100n)+'.'+String(v%100n).padStart(2,'0')};
const without=(o,keys)=>Object.fromEntries(Object.entries(o).filter(([k])=>!keys.includes(k)));
function fields(row,expected,label) {
  requireThat(row,label+' is missing');
  for(const [k,v] of Object.entries(expected)) requireThat(equal(row[k],v),label+'.'+k+' should be '+JSON.stringify(v));
}
function indexes(src,label){
  const records=src?.records??src, db={};
  for(const t of tables){
    requireThat(Array.isArray(records?.[t]),label+': missing array '+t);
    db[t]=new Map();
    for(const row of records[t]){
      const id=t==='oj_tenants'?row.tenant_id:row.id;
      requireThat(typeof id==='string'&&id.length>0&&row.tenant_id==='1',label+': invalid ID or foreign-tenant row in '+t);
      requireThat(!db[t].has(id), label+': duplicate ID '+t+'/'+id);db[t].set(id,row);
    }
  }
  return db;
}
function sameExcept(before,after,except,label){
  for(const t of tables){
    const skip=except[t]??[];
    const unchanged=m=>new Map([...m].filter(([id])=>!skip.includes(id)));
    requireThat(equal(unchanged(before[t]),unchanged(after[t])),label+': unexpected change to '+t+' outside the expected records');
  }
}
function monthly(db,month){
  let income=0n,expenses=0n,posted=0;
  for(const row of db.oj_transactions.values()){
    if(row.status!=='posted'||!row.transaction_date.startsWith(month+'-')) continue;
    requireThat(row.currency==='USD','Unexpected currency in '+month);
    const cents=money(row.amount);requireThat(cents>0n,'Non-positive posted amount');
    if(row.direction==='income') income+=cents;else if(row.direction==='expense')expenses+=cents;else throw Error('Invalid transaction direction');
    posted++;
  }
  return {income,expenses,net:income-expenses,posted};
}
const display=v=>({income:usd(v.income),expenses:usd(v.expenses),net:usd(v.net),postedRows:v.posted});
export function verify(e,fixture,{expectSeedFinance=false}={}) {
  requireThat(e&&typeof e==='object','Expected an evidence object');
  requireThat(fixture?.displayFilename==='November HVAC service invoice.pdf'&&Number.isSafeInteger(fixture?.sizeBytes)&&fixture.sizeBytes>0&&/^[a-f0-9]{64}$/.test(fixture.sha256),'Missing/invalid November fixture manifest');
  for(const id of ['invoiceId','expenseId'])requireThat(typeof e[id]==='string'&&e[id].length>0,id+' must be a returned string ID');
  const {invoiceId,expenseId}=e;
  const [base,done,attached,posted,retried]=phases.map(k=>indexes(e[k],k));
  const d=(db,id)=>db.oj_documents.get(id), tx=(db,id)=>db.oj_transactions.get(id), task=(db,id)=>db.oj_maintenance_tasks.get(id);
  fields(base.oj_tenants.get('1'),{currency:'USD',timezone:'America/New_York',status:'active'},'demo parish');
  fields(task(base,'501'),{status:'in_progress',completed_at:null,due_date:'2026-11-04',assigned_to_principal:'9002',asset_id:'206',facility_id:'102',vendor_id:'301'},'November task');
  fields(task(base,'509'),{status:'completed',asset_id:'206',facility_id:'102',vendor_id:'301'},'October task');
  fields(d(base,'706'),{transaction_id:'617',task_id:'509'},'October evidence');
  fields(tx(base,'617'),{status:'posted',transaction_date:'2026-10-22',direction:'expense',category_id:'407',reference_number:'GS-HVAC-1022'},'October expense');
  requireThat(money(tx(base,'617').amount)===65000n,'Incorrect historical October HVAC amount');
  fields(base.oj_assets.get('206'),{inventory_code:'HVAC-001',facility_id:'102'},'HVAC asset');
  fields(base.oj_facilities.get('102'),{name:'Parish Hall'},'facility');
  fields(base.oj_vendors.get('301'),{name:'Garden State HVAC',status:'active'},'vendor');
  fields(base.oj_financial_categories.get('407'),{name:'Maintenance',direction:'expense',is_active:true},'expense category');
  requireThat(!d(base,invoiceId)&&!tx(base,expenseId),'Returned IDs were already present before this run');
  sameExcept(base,done,{oj_maintenance_tasks:['501']},'Completion');
  const completedTask=task(done,'501');fields(completedTask,{status:'completed'},'Completed task');
  requireThat(Date.parse(completedTask.completed_at)===Date.parse('2026-11-04T15:00:00Z'),'Task completion must use the fixed demo clock');
  const workFields=['status','completed_at','description','updated_at'];
  requireThat(equal(without(task(base,'501'),workFields),without(completedTask,workFields)),'Completion modified protected task fields');
  sameExcept(done,attached,{oj_documents:[invoiceId]},'Invoice attachment');
  const doc=d(attached,invoiceId);
  fields(doc,{title:'November HVAC service invoice',category:'Receipt',original_filename:fixture.displayFilename,mime_type:'application/pdf',size_bytes:fixture.sizeBytes,sha256:fixture.sha256,asset_id:'206',facility_id:'102',vendor_id:'301',task_id:'501',transaction_id:null,deleted_at:null,uploaded_by_principal:'demo:treasurer'},'Attached invoice');
  requireThat(typeof doc.storage_key==='string'&&doc.storage_key.trim()&&!Array.from(base.oj_documents.values()).some(x=>x.storage_key===doc.storage_key),'Invoice bytes require a fresh storage key');
  sameExcept(attached,posted,{oj_documents:[invoiceId],oj_transactions:[expenseId]},'Confirmed posting');
  const linked=d(posted,invoiceId);fields(linked,{transaction_id:expenseId},'Posted invoice');
  const linkFields=['transaction_id','updated_at'];
  requireThat(equal(without(doc,linkFields),without(linked,linkFields)),'Posting rewrote invoice metadata, context or bytes identity');
  const expense=tx(posted,expenseId);
  fields(expense,{direction:'expense',transaction_date:'2026-11-04',category_id:'407',facility_id:'102',vendor_id:'301',currency:'USD',status:'posted',recorded_by_principal:'demo:treasurer'},'New expense');
  requireThat(money(expense.amount)===65000n,'New expense must be exactly USD 650.00');
  requireThat(!('task_id' in expense)&&!('asset_id' in expense),'Task and asset joins must use document evidence; no invented transaction fields');
  const checkedAudiencePhases=[];
  for(const stage of ['attached','posted','retried']){
    const policies=e[stage]?.authorization?.documentPolicies;
    if(policies===undefined) continue;
    requireThat(Array.isArray(policies),stage+': invalid document policy list');
    const matches=policies.filter(p=>p.document_id===invoiceId&&p.tenant_id==='1');
    requireThat(matches.length===1,stage+': missing or duplicate invoice audience');
    fields(matches[0],{audience:'finance',sha256:fixture.sha256},stage+' invoice classification');
    requireThat(typeof matches[0].source_version==='string'&&matches[0].source_version.trim(),stage+': missing classification version');
    checkedAudiencePhases.push(stage);
  }
  sameExcept(posted,retried,{},'Retry');
  if(e.retryExpenseId!==undefined)requireThat(e.retryExpenseId===expenseId,'Retry returned a different expense ID');
  const oldOct=monthly(base,'2026-10'), oct=monthly(retried,'2026-10'), start=monthly(base,'2026-11'), end=monthly(retried,'2026-11');
  requireThat(equal(oldOct,oct),'October totals changed');
  requireThat(end.income===start.income&&end.expenses-start.expenses===65000n&&end.net-start.net===-65000n&&end.posted===start.posted+1,'Unexpected November delta');
  if(expectSeedFinance){
    requireThat(equal(display(oldOct),{income:'32410.00',expenses:'18735.00',net:'13675.00',postedRows:18}),'Baseline October differs from the clean finance seed');
    requireThat(equal(display(start),{income:'3200.00',expenses:'200.00',net:'3000.00',postedRows:2}),'Baseline November differs from the clean finance seed');
  }
  return {result:'PASS',invoiceId,expenseId,checkedAudiencePhases,retryReturnedId:e.retryExpenseId===undefined?'UNVERIFIED (value not provided)':'matches original',october:display(oct),novemberBefore:display(start),novemberAfter:display(end),scope:'Phase-boundary business records and stored metadata only. Audience metadata checked only for listed phases. Separately test actual audience enforcement, actual file/download digest, recorded payment confirmation, browser permissions, true concurrent commands, rollback and hosted behavior.'};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const [input,...options]=process.argv.slice(2);
  requireThat(input&&options.every(v=>v==='--expect-seed-finance'),'Usage: node verify-scenario-b.mjs evidence.json [--expect-seed-finance]');
  const read=async f=>JSON.parse(await readFile(f,'utf8'));
  const e=await read(input),fixture=await read(new URL('../fixtures/fixture.json',import.meta.url));
  for(const k of phases)if(typeof e[k]==='string')e[k]=await read(resolve(dirname(resolve(input)),e[k]));
  console.log(JSON.stringify(verify(e,fixture,{expectSeedFinance:options.includes('--expect-seed-finance')}),null,2));
 }catch(error){console.error('Scenario B: FAIL — '+error.message);process.exitCode=1;}
}
