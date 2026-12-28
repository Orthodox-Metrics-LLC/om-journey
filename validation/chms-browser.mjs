import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { mkdir, readFile, writeFile, mkdtemp } from 'node:fs/promises'
import { once } from 'node:events'
import path from 'node:path'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs/dist/exceljs.min.js'
const root = process.cwd(), port = Number(process.env.CHMS_TEST_PORT || 5189), base = `http://127.0.0.1:${port}`
const artifacts = path.resolve(process.env.CHMS_TEST_ARTIFACTS || 'validation/browser-artifacts')
await mkdir(artifacts, { recursive: true }); await mkdir('validation/.tmp', { recursive: true })
const runtime = await mkdtemp(path.resolve('validation/.tmp/browser-'))
const storage = path.join(runtime, 'state.json')
let server, browser, page
const results = [], pageErrors = [], persisted = [], downloads = []
function start() {
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: root, env: { ...process.env, OM_CHMS_STORAGE_PATH: storage }, stdio: ['ignore', 'pipe', 'pipe'] })
  server.stdout.on('data', data => { void writeFile(path.join(runtime, 'server-last.txt'), data) }); server.stderr.on('data', data => console.error(String(data)))
}
async function readyServer() { for (let n=0; n<100; n++) { try { const response = await fetch(base+'/api/chms/health'); if (response.ok) return } catch {} if (server.exitCode !== null) throw new Error('Isolated Vite server exited'); await new Promise(resolve=>setTimeout(resolve,100)) } throw new Error('Isolated server did not become ready') }
async function stop() { if (server && server.exitCode === null) { server.kill(); await once(server,'exit') } }
async function readyPage() { await page.getByRole('combobox',{name:'ChMS role preview',exact:true}).waitFor(); await page.waitForFunction(()=>!document.querySelector('[aria-label="ChMS role preview"]')?.disabled) }
async function goto(route) { await page.goto(base+route); await readyPage(); await page.locator('.chms-route-loading').waitFor({state:'detached'}) }
async function role(value) { await readyPage(); const selector=page.getByRole('combobox',{name:'ChMS role preview',exact:true}); if(await selector.inputValue()===value)return; const pending=page.waitForResponse(response=>response.url().endsWith('/api/chms/state') && response.request().headers()['x-om-demo-role'] === value); await selector.selectOption(value); await pending; await readyPage() }
const button = (name, owner=page) => owner.getByRole('button',{name,exact:true})
const labelPattern = name => new RegExp('^'+name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?: \\*)?$')
const labeled = (name,owner=page) => owner.getByLabel(labelPattern(name))
const formFor = name => page.locator('form').filter({has:button(name)})
async function fields(form, values) { for (const [label,value] of Object.entries(values)) { const field=labeled(label,form); const tag = await field.evaluate(el=>el.tagName); if(tag==='SELECT') await field.selectOption(String(value)); else await field.fill(String(value)) } }
async function action(name, trigger, expected=200) { await readyPage(); const pending=page.waitForResponse(response=>response.url().endsWith('/api/chms/command') && response.request().postDataJSON()?.action===name); const [response]=await Promise.all([pending,trigger()]); const body=await response.json(); assert.equal(response.status(),expected,JSON.stringify(body)); await readyPage(); return body.result }
async function submit(label,name,values={}) { const form=formFor(label); await fields(form,values); return action(name,()=>button(label,form).click()) }
async function snapshot(selected='administrator') { const response=await fetch(base+'/api/chms/state',{headers:{'X-OM-Demo-Role':selected}}); assert.equal(response.status,200); return (await response.json()).state }
async function capture(name) { await page.waitForFunction(()=>document.getAnimations().every(animation=>animation.playState!=='running')); await page.screenshot({path:path.join(artifacts,name+'.png'),fullPage:false}) }
async function download(trigger,name) { const pending=page.waitForEvent('download'); const [file]=await Promise.all([pending,trigger()]); const filename=path.join(artifacts,name||file.suggestedFilename()); await file.saveAs(filename); downloads.push(path.basename(filename)); return filename }
async function workflow(name,fn) { try { const evidence=await fn(); results.push({name,pass:true,evidence}); console.log('PASS',name); await report() } catch(error) { results.push({name,pass:false,error:error.stack}); console.error('FAIL',name,error.message); await capture('failure-'+results.length).catch(()=>{}); await writeFile(path.join(artifacts,'failure-'+results.length+'.txt'),await page.locator('body').innerText().catch(()=>''),'utf8'); await report() } }
const localDate=event=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(event.start))
async function report() { const data={at:new Date().toISOString(),base,storage,results,pageErrors,downloads,passed:results.filter(r=>r.pass).length,failed:results.filter(r=>!r.pass).length,expectedChecks:15,complete:results.length===15}; await writeFile(path.join(artifacts,'browser-verification.json'),JSON.stringify(data,null,2)+'\n','utf8'); return data }
let newFamily, imported, newMinistry, festival, sundayGifts=[], memorial, correction, recordReference
try {
  start(); await readyServer(); browser=await chromium.launch({headless:true,...(process.env.CHMS_CHROMIUM_PATH ? { executablePath: process.env.CHMS_CHROMIUM_PATH } : { channel: process.env.CHMS_TEST_BROWSER || 'chrome' })}); const context=await browser.newContext({viewport:{width:1440,height:1000},timezoneId:'America/New_York'}); page=await context.newPage(); page.setDefaultTimeout(10000); page.on('pageerror',error=>pageErrors.push(error.message)); await goto('/parish'); await capture('desktop-parish-light')
  await workflow('01 Register a new family through persistent UI controls',async()=>{
    await goto('/people'); await button('Register a family').click();
    const registration = formFor('Register family')
    await fields(registration, {'Household name':'Browser Fictional household','First name':'Browser','Last name':'Newfamily','Email':'browser.family@example.invalid','Phone':'202-555-0199'})
    // Shared with the fictional p099. Confirm that this is a different person.
    await registration.getByRole('checkbox', { name: /I reviewed the matches/ }).check()
    const result = await action('people.createFamily', () => button('Register family', registration).click())
    newFamily=result.record.id; persisted.push(['people',newFamily]); const state=await snapshot(); assert.equal(state.collections.people.length,301); assert.ok(state.collections.households.find(h=>h.id===result.record.householdId));
    await button('Family').click(); const member=await submit('Add person to household','people.addPerson',{'First name':'Fictional','Last name':'Child','Birth date':'2016-01-02'}); persisted.push(['people',member.record.id]);
    const relation = formFor('Add relationship')
    await fields(relation, { 'Related person': member.record.id, 'Kind — from this person to related person': 'child' })
    // The command can be persisted while this large form is still rendering on slower CI hosts.
    page.setDefaultTimeout(30000)
    try {
      await action('people.addRelationship', () => button('Add relationship', relation).click())
      const linked = await snapshot()
      assert.ok(linked.collections.relationships.some(row => row.fromPersonId === newFamily && row.toPersonId === member.record.id && row.kind === 'child'))
    } finally { page.setDefaultTimeout(10000) }

    return {personId:newFamily,childId:member.record.id,householdId:result.record.householdId,noAccount:true}
  });
  await workflow('02 Real Excel import, duplicate review, approved merge and export',async()=>{
    await role('administrator'); await goto('/people/import'); const workbook=new ExcelJS.Workbook(), sheet=workbook.addWorksheet('Directory'); sheet.addRow(['firstName','lastName','email','householdName']); sheet.addRow(['BrowserExcel','Fictional','browser.excel@example.invalid','Browser Excel household']); const input=path.join(runtime,'directory.xlsx'); await writeFile(input,Buffer.from(await workbook.xlsx.writeBuffer()));
    await labeled('Read local CSV or Excel workbook').setInputFiles(input); await labeled('Excel worksheet').waitFor(); assert.equal(await labeled('Excel worksheet').inputValue(),'0');
    const reviewed=await action('people.import',()=>button('Review 1 person').click())
    assert.equal(reviewed.review[0].status,'ready')
    await page.getByRole('checkbox',{name:'I reviewed these people and their new households.',exact:true}).check()
    const committed=await action('people.import',()=>button('Add 1 person').click())
    imported=committed.ids[0]
    persisted.push(['people',imported])
    await button('Import another file').click()
    await labeled('Read local CSV or Excel workbook').setInputFiles(input)
    await labeled('Excel worksheet').waitFor()
    const duplicate=await action('people.import',()=>button('Review 1 person').click())
    assert.equal(duplicate.review[0].status,'duplicate')
    await button('Back to columns').click()
    page.once('dialog',dialog=>dialog.accept())
    await button('Choose another file').click()
    await button('Compare profiles').click()
    await labeled('Duplicate profile').fill(imported)
    await page.locator('.bulk-person').filter({hasText:imported}).click()
    await labeled('Profile to keep').fill(newFamily)
    await page.locator('.bulk-person').filter({hasText:newFamily}).click()
    await labeled('Approval reason').fill('Browser fictional duplicate reconciliation')
    await page.getByRole('checkbox',{name:/I verified this is one person/}).check()
    const merge=await action('people.merge',()=>button('Merge into '+newFamily).click())
    assert.equal(merge.record.id,newFamily)
    persisted.splice(persisted.findIndex(([collection,id])=>collection==='people'&&id===imported),1)
    await button('People').click()
    await page.locator('.family-exports summary').click()
    const file=await download(()=>button('Export filtered Excel').click(),'directory-export.xlsx'); const restored=new ExcelJS.Workbook(); await restored.xlsx.load(await readFile(file)); assert.equal(restored.worksheets[0].rowCount,303);
    return {workbook:'Real XLSX',review:'ready then duplicate',mergedInto:newFamily,exportRows:302}
  });
  await workflow('03 Create a ministry, approve a volunteer and assign service',async()=>{
    await role('administrator'); await goto('/ministries'); await button('Create ministry').click(); const created=await submit('Create ministry and leader roster','ministries.create',{'Ministry name':'Browser fictional outreach','Ministry leader':'p070','Description and purpose':'Fictional acceptance-test service team'}); newMinistry=created.record.id; persisted.push(['ministries',newMinistry]);
    const application=await submit('Submit application','ministries.apply',{'Applicant':'p071','Availability and service interests':'Sunday afternoons'}); const approved=await action('ministries.reviewApplication',()=>button('Approve').click()); assert.equal(approved.record.status,'approved');
    const state=await snapshot(), event=state.collections.events.find(e=>e.id==='e016'); const scheduled=await submit('Schedule assignments','ministries.assign',{'Active roster volunteer':'p071','Shared parish event':'e016','First assignment date':localDate(event),'Service role':'Browser outreach helper'}); persisted.push(['assignments',scheduled.record.id]);
    return {ministryId:newMinistry,applicationId:application.record.id,assignmentId:scheduled.record.id,eventId:'e016'}
  });
  await workflow('04 Schedule a five-ministry Divine Liturgy team',async()=>{
    await role('administrator'); const ids=[]; for(const [ministry,person] of [['m001','p002'],['m002','p007'],['m003','p012'],['m004','p017'],['m007','p032']]) {
      await goto('/ministries/'+ministry); const result=await submit('Schedule assignments','ministries.assign',{'Active roster volunteer':person,'Shared parish event':'e001','First assignment date':'2026-11-08','Service role':'Browser Liturgy team'}); ids.push(result.record.id); persisted.push(['assignments',result.record.id]);
    }
    const state=await snapshot(); assert.ok(ids.every(id=>state.collections.assignments.some(a=>a.id===id&&a.eventId==='e001'))); return {eventId:'e001',teamAssignments:ids}
  });
  await workflow('05 Organize a festival, reserve resources, register a family and simulate fees',async()=>{
    await role('administrator'); await goto('/events'); await button('Create event').click()
    const draft = formFor('Save event draft')
    await fields(draft, {'Event title':'Browser fictional parish festival','Start':'2026-11-28T10:00','End':'2026-11-28T14:00','Primary facility':'102','Vendor (optional)':'306','Maximum attendees':'40','Fee per attendee (USD, simulation)':'15.00','Event type':'community'})
    await draft.getByLabel('Folding chairs').check()
    await draft.getByLabel('Portable sound system').check()
    const event=await submit('Save event draft','events.create')
    assert.equal(event.record.start, '2026-11-28T15:00:00.000Z')
    assert.deepEqual(event.record.assetIds, ['202', '203'])
    festival=event.record.id; persisted.push(['events',festival]); await action('events.publish',()=>button('Publish locally').click())
    await goto('/ministries/m009'); const assignment=await submit('Schedule assignments','ministries.assign',{'Active roster volunteer':'p042','Shared parish event':festival,'First assignment date':'2026-11-28','Service role':'Browser festival service'}); persisted.push(['assignments',assignment.record.id])
    await role('parishioner'); await goto('/events/'+festival)
    await button('Register your family').click()
    await page.waitForURL(base+'/events/'+festival+'/register')
    const familyForm = formFor('Confirm registration')
    await familyForm.getByLabel('Primary attendee').selectOption('p009')
    assert.equal(await familyForm.locator('input[value="p129"]').count(), 0)
    await familyForm.locator('input[value="p249"]').check()
    const registration=await submit('Confirm registration','events.register')
    persisted.push(['registrations',registration.record.id]); assert.deepEqual(registration.record.participantIds,['p009','p249']); await action('events.payRegistration',()=>button('Simulate fee payment').click())
    await role('administrator'); await goto('/events/'+festival)
    await page.getByRole('link',{name:'Invitations',exact:true}).click()
    const invitation = formFor('Save invitation & simulate notification')
    await invitation.getByLabel('Find households').fill('h009')
    await invitation.locator('input[type="checkbox"][value="h009"]').check()
    await submit('Save invitation & simulate notification','events.invite')
    await page.getByRole('navigation',{name:'Event sections'}).getByRole('link',{name:'Overview'}).click()
    await download(()=>button('Export public website payload').click(),'festival-website.json')
    const state=await snapshot(); const saved=state.collections.registrations.find(r=>r.id===registration.record.id); assert.equal(saved.feeCents,3000); assert.equal(saved.paymentStatus,'paid_simulated'); assert.ok(state.collections.reservations.some(r=>r.eventId===festival&&r.facilityId==='102')); return {eventId:festival,registrationId:saved.id,feeCents:3000,payment:'simulation only'}
  });
  await workflow('06 Record and reconcile Sunday cash with unique source postings',async()=>{
    await role('treasurer'); await goto('/stewardship'); await page.getByText('Open a cash or check batch',{exact:true}).click(); const batch=await submit('Open batch','giving.openBatch',{'Batch name':'Browser Sunday fictional cash','Gift / expense date':'2026-11-01','Sunday service (optional)':'e011'}); persisted.push(['givingBatches',batch.record.id]); await page.getByText('Record a contribution',{exact:true}).click();
    assert.equal(batch.record.eventId,'e011')
    for(const [who,id,amount] of [['Person','p009','0.10'],['Household','h009','0.20']]) {
      if (sundayGifts.length) await button('Record a contribution').click()
      await button(who).click()
      const gift=await submit('Record gift (not posted)','giving.record',{[who+' donor']:id,'Amount (USD)':amount})
      assert.equal(gift.record.eventId,'e011')
      assert.equal(gift.record.date,'2026-11-01')
      assert.equal(gift.record.batchId,batch.record.id)
      assert.equal(who === 'Person' ? gift.record.personId : gift.record.householdId,id)
      sundayGifts.push(gift.record); persisted.push(['contributions',gift.record.id])
    }
    const mismatch=await submit('Reconcile counted amount','giving.reconcile',{'Counted cash / check deposit total (USD)':'0.31'}); assert.equal(mismatch.record.status,'discrepancy'); assert.ok(await button('Post').first().isDisabled());
    const reconciled=await submit('Reconcile counted amount','giving.reconcile',{'Counted cash / check deposit total (USD)':'0.30'}); assert.equal(reconciled.record.status,'reconciled');
    for(const gift of sundayGifts) { const row=page.getByRole('row').filter({hasText:gift.receiptNumber}); await action('giving.post',()=>button('Post',row).click()) }
    const state=await snapshot(); assert.equal(state.collections.financialEntries.filter(e=>sundayGifts.some(g=>g.id===e.sourceContributionId)).length,2); return {batchId:batch.record.id,totalCents:30,giftIds:sundayGifts.map(g=>g.id)}
  });
  await workflow('07 Generate personal and household annual statement downloads',async()=>{
    await role('parishioner'); await goto('/stewardship'); let statement;
    await download(async()=>{ statement=await submit('Generate and download annual statement','giving.statement',{'Statement person':'p009','Calendar year':'2026'}) },'personal-statement.csv');
    let household; await download(async()=>{ household=await submit('Generate combined household acknowledgment','giving.householdStatement',{'Household':'h009','Calendar year':'2026'}) },'household-statement.csv'); assert.ok(household.totalCents>=statement.totalCents); assert.ok(statement.gifts.some(g=>g.id===sundayGifts[0].id)); return {personalCents:statement.totalCents,householdCents:household.totalCents,downloadedCsv:true}
  });
  await workflow('08 Submit, triage and priest-schedule a memorial request',async()=>{
    await role('parishioner'); await goto('/orthodox/submit'); const request=await submit('Submit request for review','orthodox.submitRequest',{'Request type':'memorial','Requested date':'2026-11-08','Memorial or preparation names':'Browser fictional departed Anna'}); memorial=request.record.id; persisted.push(['worshipRequests',memorial]);
    await role('secretary'); await goto('/orthodox'); await page.locator('.worship-item').filter({hasText:memorial}).click(); await submit('Save administrative triage','orthodox.reviewRequest',{'Administrative triage notes — visible to queue staff, not the household':'Fictional office review'});
    await role('priest'); await goto('/orthodox'); await page.locator('.worship-item').filter({hasText:memorial}).click(); await labeled('Processing decision').selectOption('approve'); const approved=await submit('Save priest decision','orthodox.reviewRequest',{'Review reason — clergy decision notes remain priest-only':'Fictional priest authorization','Confirmed date — optional; leave empty for approval only':'2026-11-08'}); assert.equal(approved.record.status,'scheduled'); return {requestId:memorial,status:'scheduled',roles:['parishioner','secretary','priest']}
  });
  await workflow('09 Compose, preview and explicitly simulate a targeted ministry announcement',async()=>{
    await role('administrator')
    await goto('/communications/campaigns')
    const scheduled = page.getByRole('row').filter({ hasText: 'Upcoming parish bulletin' })
    await scheduled.waitFor()
    assert.match(await scheduled.innerText(), /Nov 5, 2026.*10:00\s*AM/)
    for (const route of ['/communications', '/communications/history', '/communications/compose']) {
      await goto(route)
      assert.doesNotMatch(await page.locator('body').innerText(), /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/)
    }
    const form=formFor('Save draft (no send)'); await fields(form,{'Title':'Browser fictional choir notice','Message body':'Fictional rehearsal reminder. No live transport.','Channel':'ministry_announcement','Audience':'ministry'}); await fields(form,{'Audience reference':'m001'}); const preview=await action('communications.preview',()=>button('Preview eligible audience',form).click()); assert.ok(preview.eligibleCount>0);
    const saved=await action('communications.compose',()=>button('Save draft (no send)',form).click()); persisted.push(['messages',saved.record.id]); const sent=await action('communications.send',()=>button('Confirm SIMULATED send').click()); const state=await snapshot(); assert.equal(state.collections.messages.find(m=>m.id===saved.record.id).status,'sent'); assert.ok(state.collections.deliveries.some(d=>d.messageId===saved.record.id&&d.mode==='SIMULATED')); await role('parishioner'); await goto('/communications'); assert.ok((await page.locator('body').innerText()).includes('Browser fictional choir notice')); return {messageId:saved.record.id,recipients:preview.eligibleCount,mode:'SIMULATED'}
  });
  await workflow('10 Produce donor-free monthly council report from actual postings',async()=>{
    await role('council'); await goto('/stewardship?tab=finance'); await page.getByRole('tab',{name:'Finance',exact:true}).click(); let result; const file=await download(async()=>{ result=await action('finance.councilReport',()=>button('Generate council CSV').click()) },'council-october.csv'); const csv=await readFile(file,'utf8'); assert.equal(result.incomeCents,2566793); assert.equal(result.expenseCents,705000); assert.equal(result.netCents,1861793); assert.ok(!csv.includes('p009')); const state=await snapshot('council'); assert.equal(state.collections.contributions.length,0); assert.ok(state.collections.financialEntries.every(e=>e.kind==='aggregate'&&!e.sourcePersonId)); return {month:'2026-10',incomeCents:result.incomeCents,expenseCents:result.expenseCents,netCents:result.netCents,donorFree:true}
  });
  await workflow('11 Request and independently approve a family profile correction',async()=>{
    await role('parishioner'); await goto('/people/p009'); await button('Correction').click(); const before=(await snapshot()).collections.people.find(p=>p.id==='p009').phone; const requested=await submit('Submit correction request','people.requestCorrection',{'Phone':'202-555-0188','Why is a correction needed?':'Browser fictional correction'}); correction=requested.record.id; persisted.push(['corrections',correction]); assert.equal((await snapshot()).collections.people.find(p=>p.id==='p009').phone,before);
    await role('secretary'); await goto('/people/corrections'); await button(correction).click(); const approved=await submit('Commit review decision','people.reviewCorrection',{'Review decision':'approve','Review reason':'Independent fictional office approval'}); assert.equal((await snapshot()).collections.people.find(p=>p.id==='p009').phone,'202-555-0188'); return {correctionId:correction,independentReviewer:'secretary',status:approved.record.status}
  });
  await workflow('12 Priest-authorize an opaque OM Records reference and verify family scope',async()=>{
    await role('priest'); await goto('/orthodox/references'); await button('Link a reference').click()
    const dialog=page.getByRole('dialog')
    await fields(dialog,{'Parish person':'p009','Fictional identifier':'FICTIONAL-BROWSER-OMR-009','Reference type':'baptism','Priest authorization reason':'Fictional authorization only','Who can see this link?':'household'})
    await dialog.getByRole('checkbox').check()
    const linked=await action('orthodox.linkReference',()=>button('Authorize and link reference',dialog).click())
    recordReference=linked.record.id; persisted.push(['sacramentalReferences',recordReference])
    await role('parishioner'); await goto('/orthodox/references')
    assert.doesNotMatch(await page.locator('body').innerText(),/FICTIONAL-BROWSER-OMR-009/)
    const baptism=page.locator('.reference-person li').filter({hasText:'Baptism'})
    await baptism.last().getByRole('button',{name:/Show ID/}).click()
    await baptism.getByText('FICTIONAL-BROWSER-OMR-009').waitFor()
    const admin=await snapshot(); assert.ok(!admin.collections.sacramentalReferences.some(r=>r.id===recordReference)); assert.ok(!admin.audit.some(a=>a.recordIds.includes(recordReference))); return {referenceId:recordReference,authority:'OM Records',familyVisible:true,administratorAuditHidden:true}
  });
  await workflow('Reusable intake, private staff review and explicit owner-domain handoff',async()=>{
    await role('parishioner'); await goto('/forms'); await button('New request').click(); const schema=(await snapshot()).collections.forms.find(f=>f.type==='volunteer'); await labeled('Form').selectOption(schema.id);
    const request=await submit('Submit request','workflows.submit',{'Request concerns':'p009','Ministry':'m012','Availability':'Browser fictional weekend availability','I agree to staff contacting me about volunteering':'true'}); persisted.push(['submissions',request.record.id],['workflowRuns',request.record.workflowRunId]);
    await role('administrator'); await goto('/forms/'+request.record.id); await submit('Save assignment','workflows.assign',{'Assign staff role':'secretary'});
    await role('secretary'); await goto('/forms/'+request.record.id); await action('workflows.startReview',()=>button('Start review').click()); await submit('Add persistent note','workflows.note',{'Follow-up note':'BROWSER-PRIVATE-INTAKE-NOTE','Note visibility':'staff'}); await submit('Record review decision','workflows.review',{'Intake decision':'approve','Reason visible to requester':'Fictional office intake review'});
    await role('administrator'); await goto('/forms/'+request.record.id); const application=await action('ministries.apply',()=>button('Create ministry application from this intake').click()); persisted.push(['ministryApplications',application.record.id]); await submit('Complete intake workflow','workflows.complete',{'Completion notes':'Created the actual ministry application; intake approval is not roster approval.'}); const persistedState=await snapshot(); const completed=persistedState.collections.submissions.find(row=>row.id===request.record.id); assert.equal(completed.status,'completed'); assert.equal(completed.relatedRecordId,application.record.id); assert.ok(!persistedState.collections.volunteers.some(row=>row.personId==='p009'&&row.ministryId==='m012'));
    await role('parishioner'); await goto('/forms/'+request.record.id); const visible=await page.locator('body').innerText(); assert.ok(!visible.includes('BROWSER-PRIVATE-INTAKE-NOTE')); assert.ok(visible.includes(application.record.id)); return {submissionId:request.record.id,workflowRunId:request.record.workflowRunId,applicationId:application.record.id,status:'completed',privateNotesRedacted:true,domainApprovalSeparate:true}
  });
  await workflow('Responsive desktop/tablet/mobile, dark mode, nine roles and preserved routes',async()=>{
    await role('administrator'); await goto('/parish'); await capture('desktop-parish-light'); await button('Switch to dark mode').click(); await capture('desktop-parish-dark'); await button('Switch to light mode').click();
    for(const [width,height,name] of [[768,1024,'tablet'],[390,844,'mobile']]) { await page.setViewportSize({width,height}); await goto('/parish'); await capture(name+'-parish-light'); const layout=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,overflow:[...document.querySelectorAll('body *')].filter(el=>el.getBoundingClientRect().right>innerWidth+1).slice(0,12).map(el=>({tag:el.tagName,class:el.className,right:el.getBoundingClientRect().right}))})); assert.ok(layout.scrollWidth<=layout.width+1,JSON.stringify(layout)); await button('Open navigation').click(); assert.ok(await page.getByRole('navigation',{name:'Main navigation',exact:true}).getByRole('link',{name:'People & Households',exact:true}).isVisible()); await capture(name+'-navigation'); const backdrop=page.locator('.nav-backdrop'); const bounds=await backdrop.boundingBox(); await backdrop.click({position:{x:bounds.width-12,y:20}}); await page.waitForFunction(()=>!document.querySelector('#primary-sidebar')?.classList.contains('open')); }
    await page.setViewportSize({width:1440,height:1000}); for(const selected of ['priest','administrator','secretary','treasurer','council','ministry_leader','operations','maintenance','parishioner']) { await role(selected); await goto('/parish'); assert.ok((await page.getByRole('heading',{level:1}).innerText()).length>0); if(['parishioner','ministry_leader'].includes(selected)) { await goto('/assets'); assert.ok((await page.locator('body').innerText()).includes('Operational administration is not granted')) } }
    await role('administrator'); for(const route of ['/people','/stewardship','/ministries','/events','/communications','/orthodox','/forms','/my-parish','/connections','/overview','/assets','/facilities','/maintenance','/vendors','/income-expenses','/documents','/reports','/projector-guide','/maintenance-expense-guide','/monthly-activity-guide','/access-guide']) { await goto(route); assert.ok(!(await page.locator('body').innerText()).includes('Page not found'),route) }
    await goto('/parish'); const contrast={}; for(const theme of ['light','dark']){if(theme==='dark')await button('Switch to dark mode').click();await page.waitForFunction(()=>document.getAnimations().every(animation=>animation.playState!=='running'));const colors=await button('Welcome a family').evaluate(el=>{const s=getComputedStyle(el);return {text:s.color,background:s.backgroundColor}});const luminance=value=>{const rgb=value.match(/[\d.]+/g).slice(0,3).map(Number).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4});return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722};const a=luminance(colors.text),b=luminance(colors.background);contrast[theme]=Math.round((Math.max(a,b)+.05)/(Math.min(a,b)+.05)*100)/100;assert.ok(contrast[theme]>=4.5,theme+' primary button contrast '+contrast[theme]);} return {viewports:[1440,768,390],themes:['light','dark'],roles:9,routes:21,primaryButtonContrast:contrast}
  });
  await workflow('Disk persistence through isolated API process restart',async()=>{
    await page.close(); await stop(); start(); await readyServer(); const response=await fetch(base+'/api/chms/state',{headers:{'X-OM-Demo-Role':'priest'}}); const state=(await response.json()).state;
    const raw=JSON.parse(await readFile(storage,'utf8')); for(const [collection,id] of persisted) assert.ok(raw.collections[collection].some(r=>r.id===id),`${collection}/${id} missing after restart`); assert.ok(raw.revision>1); return {revision:raw.revision,persistedRecords:persisted.length,storage:'isolated local JSON',userRuntimeUntouched:true}
  });
} catch (error) { results.push({name:'Fatal acceptance runner failure',pass:false,error:error.stack}); console.error(error); } finally {
  await browser?.close().catch(()=>{}); await stop(); const finalReport=await report(); console.log(JSON.stringify({passed:finalReport.passed,failed:finalReport.failed,complete:finalReport.complete,pageErrors})); if(finalReport.failed||pageErrors.length||!finalReport.complete)process.exitCode=1
}
