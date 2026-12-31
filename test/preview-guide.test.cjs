'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { previewServer } = require('../server/preview-guide-relay.cjs');
const env = { OMBRAIN_GUIDES_URL:'https://192.168.1.249:8392', OMBRAIN_GUIDES_TOKEN:'test-secret' };
const start = { action:'start' };
const success = () => Response.json({ product:'journey', revision:4,
  lessons:[{ id:'preview-start', goal:'Preview introduction' }], private:'test-secret' });

async function fixture(t, send, settings = env, clock) {
  const app = previewServer(settings, send, clock).listen(0,'127.0.0.1');
  t.after(() => app.close());
  await once(app,'listening');
  return (data, headers, path = data === undefined ? '/ready' : '/guide') => new Promise((resolve,reject) => {
    const body = data === undefined ? '' : typeof data === 'string' ? data : JSON.stringify(data);
    const req = http.request({ host:'127.0.0.1', port:app.address().port, path,
      method:data === undefined ? 'GET' : 'POST',
      headers:{ Host:'127.0.0.1:5197', 'Content-Type':'application/json', 'Content-Length':Buffer.byteLength(body), ...headers }
    }, res => {
      let text = '';
      res.on('data', part => { text += part; });
      res.on('end', () => resolve({ status:res.statusCode, cache:res.headers['cache-control'], text }));
    });
    req.on('error',reject);
    req.end(body);
  });
}

test('ready and guide use a fixed Journey preview catalog and sanitized response',async t=>{
  const calls = [];
  const get = await fixture(t,(url,options)=>{ calls.push({url,options}); return success(); });
  assert.deepEqual(await get(),{status:200,cache:'no-store',text:'{"enabled":true}'});
  const response = await get(start);
  assert.equal(response.status,200);
  assert.equal(response.cache,'no-store');
  assert.equal(JSON.parse(response.text).lessons[0].id,'preview-start');
  assert.doesNotMatch(response.text,/test-secret/);
  assert.equal(calls.length,2);
  for (const {url,options} of calls) {
    assert.equal(url.href,env.OMBRAIN_GUIDES_URL+'/brain/product-guides/journey');
    assert.equal(options.headers.Authorization,'Bearer test-secret');
    assert.equal(options.redirect,'error');
    const {allowed,input}=JSON.parse(options.body);
    assert.deepEqual(input,start);
    assert.deepEqual(allowed,['preview-start', 'preview-events', 'preview-sunday', 'preview-theme']);
  }
});

test('no browser headers, privileged inputs or staff lessons reach the upstream',async t=>{
  let calls=0;
  const get=await fixture(t,()=>{ calls++; return success(); });
  for (const key of ['Host','Origin','Authorization','Forwarded','X-Forwarded-For','Cookie','X-OM-Demo-Role','Content-Type'])
    assert.equal((await get(start,{[key]:'invalid'})).status,400);
  for (const value of ['{',' '.repeat(4097),null,{...start,allowed:['check-access']},
    {...start,record:{}},{action:'open',lesson:'register-family',revision:4}])
    assert.equal((await get(value)).status,400);
  assert.equal((await get(start,{},'/guide?lesson=check-access')).status,400);
  assert.equal(calls,0);
});

test('wrong origin, disabled TLS, untrusted responses and upstream failures fail closed',async t=>{
  let calls=0;
  for (const settings of [{...env,OMBRAIN_GUIDES_URL:'https://untrusted.invalid'}, {...env,NODE_TLS_REJECT_UNAUTHORIZED:'0'},{}]) {
    const get=await fixture(t,()=>{calls++; return success();},settings);
    assert.equal((await get()).status,503);
  }
  assert.equal(calls,0);
  for (const send of [()=>{throw Error('test-secret')},()=>Response.json({product:'journey',revision:1,lessons:[{id:'check-access',goal:'Staff'}]})]) {
    const get=await fixture(t,send);
    assert.deepEqual(await get(),{status:503,cache:'no-store',text:'{"error":"guide_unavailable"}'});
  }
});

test('model calls have a separate frequency and concurrency limit',async t=>{
  const ask={action:'ask',question:'How do I get started?',revision:4};
  const started=Promise.withResolvers(), release=Promise.withResolvers();
  let now=0;
  const get=await fixture(t,async ()=>{started.resolve(); await release.promise; return success();},env,()=>now);
  const first=get(ask);
  await started.promise;
  assert.equal((await get(ask)).status,429);
  release.resolve();
  assert.equal((await first).status,200);
  for (let i=0;i<9;i++) assert.equal((await get(ask)).status,200);
  assert.equal((await get(ask)).status,429);
  assert.equal((await get(start)).status,200);
  now+=60001;
  assert.equal((await get(ask)).status,200);
});
