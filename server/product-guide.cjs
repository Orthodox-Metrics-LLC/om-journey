'use strict';

// Product servers supply the product and lesson permissions, never the browser.
// No product session, form fields, site ID, user identity or record is forwarded.
function reject(status = 503) {
  throw Object.assign(new Error('Product guidance unavailable'), { status });
}
const id = s => typeof s === 'string' && /^[a-z][a-z0-9-]{1,59}$/.test(s);
const literal = s => typeof s === 'string' && s.trim() && s.length <= 500;
const object = x => x && typeof x === 'object' && !Array.isArray(x);

async function guideTurn(product, allowed, input, env = process.env, send = fetch) {
  if (!['records', 'cemetery', 'journey'].includes(product) || !Array.isArray(allowed) ||
      !allowed.length || !allowed.every(id)) reject(403);
  if (!object(input) || Object.keys(input).some(k =>
      !['action', 'question', 'lesson', 'step', 'revision'].includes(k))) reject(400);
  const { action, question, lesson, step, revision } = input;
  if (!['start', 'ask', 'open', 'next', 'back', 'help'].includes(action) ||
      (action === 'ask' ? !literal(question) : question !== undefined) ||
      (lesson !== undefined && !id(lesson)) ||
      (step !== undefined && (!Number.isSafeInteger(step) || step < 0 || step >= 20)) ||
      (revision !== undefined && (!Number.isSafeInteger(revision) || revision < 0))) reject(400);
  if (lesson !== undefined && !allowed.includes(lesson)) reject(403);
  let body;
  try {
    const url = new URL(env.OMBRAIN_GUIDES_URL);
    const token = env.OMBRAIN_GUIDES_TOKEN;
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
        url.pathname !== '/' || !token || /\s/.test(token)) reject();
    url.pathname = '/brain/product-guides/' + product;
    const response = await send(url, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { Authorization: 'Bearer ' + token, 'X-OMBrain-Purpose': 'operator_assistance',
        'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ allowed, input: { action, lesson, step, question, revision } }),
    });
    if (response.status === 400) return reject(400);
    if (!response.ok || !response.body) reject();
    const parts = [];
    let size = 0;
    for await (const chunk of response.body) {
      if ((size += chunk.length) > 32768) reject();
      parts.push(chunk);
    }
    body = JSON.parse(Buffer.concat(parts).toString('utf8'));
  } catch (e) {
    reject(e?.status === 400 ? 400 : 503);
  }
  if (body?.product !== product || !Number.isSafeInteger(body.revision) || body.revision < 0 ||
      !Array.isArray(body.lessons) || !body.lessons.length || body.lessons.length > allowed.length ||
      body.lessons.some(l => !allowed.includes(l?.id) || !literal(l.goal))) reject();
  const result = { product, revision: body.revision, lessons: body.lessons.map(l => ({ id:l.id, goal:l.goal })) };
  if (body.message !== undefined) {
    if (!literal(body.message)) reject();
    result.message = body.message;
  }
  const s = body.step;
  if (s !== undefined) {
    if (!object(s) || !body.lessons.some(l => l.id === s.lesson && l.goal === s.goal) ||
        ![s.index, s.count].every(Number.isSafeInteger) || s.index < 0 || s.index >= s.count || s.count > 20 ||
        !literal(s.instruction) || !literal(s.check) || (s.tip !== undefined && !literal(s.tip))) reject();
    result.step = { lesson:s.lesson, index:s.index, count:s.count, goal:s.goal, instruction:s.instruction,
      check:s.check, ...(s.tip && { tip:s.tip }) };
  }
  return result;
}
module.exports = { guideTurn };
