// Independent verification of actual downloaded CSV bytes. Run: node verify-scenario-c.mjs cases.json [--seed-october]
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {createHash} from 'node:crypto';

export const header=['Transaction ID','Date','Direction','Category','Description','Facility','Vendor','Reference','Amount','Currency','Status'];
const ok=(v,m)=>{if(!v)throw Error(m)};
const same=(a,b,msg)=>ok(isDeepStrictEqual(a,b),msg);
const id=s=>typeof s==='string'&&/^(?:0|[1-9]\d*)$/.test(s);
const formula=s=>/^[\s\u0000-\u001f\u007f\uFEFF]*[=+@\-＝＋＠－]/u.test(s)||/^[ \p{Zs}\uFEFF]*[\t\r\n]/u.test(s);
const safe=s=>formula(s)?"'"+s:s;
const money=s=>{ok(typeof s==='string'&&/^\d+(?:\.\d{1,2})?$/.test(s),'Invalid positive decimal money representation: '+s);let [units,frac='']=s.split('.');return BigInt(units)*100n+BigInt(frac.padEnd(2,'0'));};
const decimal=n=>(n<0n?'-':'')+String((n<0n?-n:n)/100n)+'.'+String((n<0n?-n:n)%100n).padStart(2,'0');
const iso=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().startsWith(s+'T');
const lookup=(rows,tenant,label)=>{const map=new Map();for(const r of rows.filter(x=>x.tenant_id===tenant)){ok(id(r.id)&&!map.has(r.id)&&typeof r.name==='string','Bad '+label+' lookup');map.set(r.id,r.name)}return k=>{if(k===null||k===undefined)return '';ok(map.has(k),'Missing '+label+' '+k);return map.get(k)}};
const commonQuery=(raw={})=>{ok(raw&&typeof raw==='object'&&!Array.isArray(raw),'Invalid filters');const q={status:raw.status??'posted'};
 ok(['posted','void','all'].includes(q.status),'Unknown status filter');
 for(const [k,v] of Object.entries(raw)){ok(['status','direction','categoryId','facilityId','vendorId','search'].includes(k),'Unsupported filter '+k);if(k==='status')continue;
   if(v===null||v==='')continue;ok(typeof v==='string','Bad '+k);
   if(k==='direction')ok(['income','expense'].includes(v),'Bad direction');else if(k!=='search')ok(id(v),'Bad '+k);
   if(k==='search'){if(v.trim())q[k]=v.trim().toLowerCase()}else q[k]=v;
 } return q};
export function parseCsv(bytes){
 let s=new TextDecoder('utf-8',{fatal:true}).decode(bytes),state='start',cell='',row=[],rows=[];
 const push=()=>{row.push(cell);cell='';state='start'};
 for(let i=0;i<s.length;i++){const ch=s[i];
  if(state==='quoted'){if(ch==='"'){if(s[i+1]==='"'){cell+='"';i++}else state='closed'}else cell+=ch;continue}
  if(ch===','){push();continue}
  if(ch==='\n'||ch==='\r'){if(ch==='\r'){ok(s[i+1]==='\n','Bare CR outside quotes');i++}push();rows.push(row);row=[];continue}
  if(ch==='"'){ok(state==='start','Unescaped quote');state='quoted';continue}
  ok(state!=='closed','Unexpected content after closing quote');cell+=ch;state='bare';
 }
 ok(state!=='quoted','Unterminated quoted field');if(row.length||state!=='start'){push();rows.push(row)}return rows;
}
function expectations(snapshot,c){
 const rec=snapshot?.records??snapshot, tenant=c.tenantId??'1', month=c.period,q=commonQuery(c.filters);
 ok(id(tenant)&&/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month),'Invalid tenant or period');
 const owner=rec.oj_tenants.find(t=>t.tenant_id===tenant);ok(owner&&owner.currency==='USD','Expected USD parish');
 const category=lookup(rec.oj_financial_categories,tenant,'category'),facility=lookup(rec.oj_facilities,tenant,'facility'),vendor=lookup(rec.oj_vendors,tenant,'vendor');
 const seen=new Set();
 const selected=rec.oj_transactions.filter(t=>t.tenant_id===tenant).filter(t=>{
   ok(id(t.id)&&!seen.has(t.id)&&iso(t.transaction_date),'Invalid transaction ID/date or duplicate');seen.add(t.id);
   return t.transaction_date.slice(0,7)===month&&(q.status==='all'||q.status===t.status)
    &&(!q.direction||q.direction===t.direction)&&(!q.categoryId||q.categoryId===t.category_id)
    &&(!q.facilityId||q.facilityId===t.facility_id)&&(!q.vendorId||q.vendorId===t.vendor_id)
    &&(!q.search||(t.description+' '+(t.reference_number??'')).toLowerCase().includes(q.search));
 }).sort((a,b)=>b.transaction_date.localeCompare(a.transaction_date)||(BigInt(a.id)>BigInt(b.id)?-1:BigInt(a.id)<BigInt(b.id)?1:0));
 let income=0n, expenses=0n;
 const rows=selected.map(t=>{
   const cents=money(t.amount);ok(cents>0n&&t.currency==='USD'&&['posted','void'].includes(t.status)&&['expense','income'].includes(t.direction),'Bad selected transaction '+t.id);
   if(t.status==='posted'){if(t.direction==='income')income+=cents;else expenses+=cents}
   return [t.id,t.transaction_date,t.direction,category(t.category_id),t.description,facility(t.facility_id),vendor(t.vendor_id),t.reference_number??'',decimal(cents),'USD',t.status];
 });
 return {rows,totals:{income:decimal(income),expenses:decimal(expenses),net:decimal(income-expenses)},q,month,owner};
}
const amountsValid=(s,want)=>{
 ok(typeof s==='string','Capture visible amount text as a string');
 const m=/^(-|−)?\s*\$?\s*((?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?)$/.exec(s.trim());
 return !!m&&decimal((m[1]?-1n:1n)*money(m[2].replaceAll(',','')))===want;
};
const norm=s=>s.replace(/\s+/gu,' ').trim();
const dateLabel=(s,isoDate)=>[isoDate,...['short','long'].map(month=>new Intl.DateTimeFormat('en-US',{year:'numeric',month,day:'numeric',timeZone:'UTC'}).format(new Date(isoDate+'T12:00Z')))].includes(norm(s));
function viewCheck(v,e,kind){
 ok(v&&typeof v==='object','Missing '+kind+' observation');const monthLabel=new Intl.DateTimeFormat('en-US',{year:'numeric',month:'long',timeZone:'UTC'}).format(new Date(e.month+'-01T12:00Z'));
 ok([e.month,monthLabel].includes(v.periodLabel),'Wrong visible period in '+kind);
 ok(v.filters&&typeof v.filters==='object','Capture visible filters for '+kind);same(commonQuery(v.filters),e.q,'Wrong visible filters in '+kind);
 if(kind==='print'){ok(v.parish===e.owner.name,'Wrong printed parish');ok(typeof v.asOfLabel==='string'&&dateLabel(v.asOfLabel,'2026-11-04'),'Wrong printed operational date');}
 for(const k of ['income','expenses','net'])ok(amountsValid(v.totals?.[k],e.totals[k]),'Wrong '+kind+' '+k);
 ok(Array.isArray(v.rows),'No observed rows in '+kind);
 same(v.rows.map(r=>r.id),e.rows.map(r=>r[0]),kind+' row IDs/count/order mismatch');
 const names=['id','date','direction','category','description','facility','vendor','reference','amount','currency','status'];
 const checked=new Set();
 v.rows.forEach((row,i)=>{for(const [k,value] of Object.entries(row)){
  ok(typeof value==='string'&&names.includes(k),'Unknown '+kind+' row cell '+k);checked.add(k);
  const want=e.rows[i][names.indexOf(k)];let good;
  if(k==='amount')good=amountsValid(value,want);
  else if(k==='date')good=dateLabel(value,want);
  else if(k==='direction'||k==='status')good=value.trim().toLowerCase()===want;
  else good=norm(value)===norm(want);
  ok(good,kind+' cell mismatch for transaction '+row.id+', '+k);
 }});
 return {idsAndTotals:'MATCH',observedRowFields:[...checked],scope:'DOM observation values, not native print dialog or visual result'};
}
function receiptCheck(r,snapshot,c,e,bytes){
 ok(r&&typeof r==='object','Missing captured app receipt');
 ok(r.filename===(c.downloadFilename??path.basename(c.csvFile))&&typeof r.filename==='string'&&r.filename.length>0,'Receipt filename mismatch');
 ok(r.period===e.month&&r.byteLength===bytes.length&&r.rowCount===e.rows.length,'Receipt period, byte length or row count mismatch');
 ok(r.filters&&typeof r.filters==='object','Missing receipt filters');same(commonQuery(r.filters),e.q,'Receipt filters mismatch');
 same(r.rowIds,e.rows.map(row=>row[0]),'Receipt row IDs/order mismatch');
 for(const [key,k] of [['income','incomeCents'],['expenses','expenseCents'],['net','netCents']]){
   const n=r.totalsCents?.[k],want=e.totals[key].replace('.','').replace(/^(-?)0+(?=\d)/,'$1');
   ok((Number.isSafeInteger(n)||typeof n==='string')&&String(n)===want,'Wrong receipt totalsCents.'+k);
 }
 ok((Number.isSafeInteger(r.domainRevision)&&r.domainRevision>=0)||(typeof r.domainRevision==='string'&&r.domainRevision.length>0),'Missing receipt domainRevision');
 if(snapshot?.revision!==undefined)same(r.domainRevision,snapshot.revision,'Receipt source revision mismatch');
 ok(typeof r.downloadInitiatedAt==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(r.downloadInitiatedAt)&&Number.isFinite(Date.parse(r.downloadInitiatedAt)),'Invalid recorded download time');
 return {fields:'MATCH',revisionComparedToSnapshot:snapshot?.revision!==undefined,scope:'Checks receipt fields; does not observe the user agent initiating or saving a file'};
}
export function verifyCase(snapshot,c,bytes,{report,print,receipt}={}){
 const e=expectations(snapshot,c), lines=parseCsv(bytes);
 same(lines.shift(),header,'Unexpected CSV header/schema');
 ok(lines.length===e.rows.length,'CSV row count mismatch: expected '+e.rows.length+' actual '+lines.length);
 lines.forEach((line,i)=>{
  const expected=e.rows[i].map((v,j)=>[3,4,5,6,7].includes(j)?safe(v):v);
  for(let j=0;j<header.length;j++)ok(line[j]===expected[j],'CSV mismatch on data row '+(i+1)+', '+header[j]+' (expected transaction '+e.rows[i][0]+')');
  ok(line.length===header.length,'Unexpected trailing cells');
 });
 return {id:c.id,period:e.month,filters:e.q,result:'PASS',rowIds:e.rows.map(r=>r[0]),rowCount:e.rows.length,totalsUSD:e.totals,csvBytes:bytes.length,csvSha256:createHash('sha256').update(bytes).digest('hex'),report:report?viewCheck(report,e,'report'):'NOT CAPTURED',print:print?viewCheck(print,e,'print'):'NOT CAPTURED',csvReceipt:receipt?receiptCheck(receipt,snapshot,c,e,bytes):'NOT CAPTURED'};
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 try{
  const [file,...flags]=process.argv.slice(2);ok(file&&flags.every(s=>s==='--seed-october'),'Usage: node verify-scenario-c.mjs cases.json [--seed-october]');
  const read=async f=>JSON.parse(await readFile(f,'utf8')), root=path.dirname(path.resolve(file)), spec=await read(file), resolve=f=>path.resolve(root,f);
  const cases=spec.cases;ok(Array.isArray(cases)&&cases.length>0,'No cases supplied');
  const snap=await read(resolve(spec.snapshot)), results=[], labels=new Set();
  for(const c of cases){ok(typeof c.id==='string'&&c.id.trim()&&!labels.has(c.id),'Missing/duplicate case ID');labels.add(c.id);
   const result=verifyCase(snap,c,await readFile(resolve(c.csvFile)),{report:c.reportViewFile?await read(resolve(c.reportViewFile)):null,print:c.printViewFile?await read(resolve(c.printViewFile)):null,receipt:c.receiptFile?await read(resolve(c.receiptFile)):null});results.push(result);
  }
  if(flags.includes('--seed-october')){
   const only=q=>results.find(r=>r.period==='2026-10'&&isDeepStrictEqual(r.filters,q));
   const all=only({status:'posted'}), maint=only({status:'posted',direction:'expense',categoryId:'407'});
   ok(all&&all.rowCount===18&&all.totalsUSD.income==='32410.00'&&all.totalsUSD.expenses==='18735.00'&&all.totalsUSD.net==='13675.00','Missing or incorrect clean October full result');
   ok(maint&&maint.rowCount===3&&maint.totalsUSD.income==='0.00'&&maint.totalsUSD.expenses==='6250.00'&&maint.totalsUSD.net==='-6250.00','Missing or incorrect clean October Maintenance result');
  }
  console.log(JSON.stringify({result:'PASS',scope:'Downloaded CSV byte content versus captured raw source records; DOM observations only where supplied. No claim of app execution, permissions, receipt atomicity, visual/native print or hosted behavior.',cases:results},null,2));
 }catch(e){console.error('Scenario C verification failed: '+e.message);process.exitCode=1}
}
