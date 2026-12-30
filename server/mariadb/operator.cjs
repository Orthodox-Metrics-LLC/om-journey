'use strict';
const { createParishCommands, parishContext, available } = require('./commands.cjs');

// Mount on the authenticated development app, separately from the demo.
function createParishOperator({ pool, lookup, origin, planTurn }) {
  const site = new URL(origin);
  if (!pool?.getConnection || typeof lookup !== 'function' || site.origin !== origin ||
      !(site.protocol === 'https:' || (site.hostname === '127.0.0.1' && site.protocol === 'http:'))) {
    throw Error('Missing Journey development configuration');
  }
  async function subjectFor(req, expected) {
    const subject = await lookup(req);
    if (subject?.userId !== expected || !available(subject).length) throw Error('Denied');
    return subject;
  }
  const save = createParishCommands({pool, authorize: async ({req, expected, link}, capability) => {
    const current = await subjectFor(req, expected);
    return {...current, allowed:current.capabilities.includes(capability) &&
      (!link || current.capabilities.includes('facilities.read'))};
  }});
  return async function handle(req, res) {
    const send = (status, body) => {
      res.writeHead(status, {'Content-Type':'application/json', 'Cache-Control':'private, no-store',
        'X-Content-Type-Options':'nosniff'});
      res.end(JSON.stringify(body));
    };
    const deny = () => send(403,{error:'access_unavailable'});
    const op = /^\/api\/journey\/operator\/(context|plan|confirm)$/.exec(req.url)?.[1];
    if (!op) return send(404,{error:'not_found'});
    if (req.method !== 'POST' || req.headers.origin !== origin ||
        (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') ||
        req.headers['x-om-operator'] !== '1' || !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) return deny();
    let body;
    try {
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 65536) return send(413,{error:'request_too_large'});
        chunks.push(chunk);
      }
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const keys = {context:['userId'],plan:['userId','turn'],confirm:['userId','action','operationId','values']}[op];
      if (!Number.isSafeInteger(body?.userId) || Object.keys(body).some(k => !keys.includes(k))) return deny();
    } catch { return send(400,{error:'invalid_request'}); }
    let subject;
    try { subject = await subjectFor(req,body.userId); } catch { return deny(); }
    const actions = available(subject);
    if (op === 'context') {
      try {
        const view = await parishContext(pool,subject);
        const latest = await subjectFor(req,body.userId);
        if (!subject.capabilities.every(cap => latest.capabilities.includes(cap))) return deny();
        return send(200,view);
      } catch { return send(503,{error:'context_unavailable'}); }
    }
    if (op === 'plan') {
      const turn = body.turn;
      if (turn?.product !== 'OM Journey' || !Array.isArray(turn.actions) ||
          !turn.actions.length || !turn.actions.every(action => actions.includes(action?.id))) return deny();
      let proposal;
      try { proposal = await planTurn(turn); }
      catch { return send(503,{error:'operator_unavailable'}); }
      try {
        const latest = available(await subjectFor(req,body.userId));
        if (!turn.actions.every(a => latest.includes(a.id))) return deny();
        return send(200,proposal);
      } catch { return deny(); }
    }
    if (!actions.includes(body.action)) return deny();
    const link = body.action === 'assets.create' && Boolean(body.values?.facility_id);
    if (link && !subject.capabilities.includes('facilities.read')) return deny();
    try {
      const result = await save({req,expected:body.userId,link},body,'ombrain');
      return send(200,result);
    } catch (err) {
      if (['Denied','Journey access unavailable','Account changed'].includes(err.message)) return deny();
      if (err.message.startsWith('Possible existing person')) return send(409,{error:'possible_duplicate'});
      if (err.message.startsWith('Check ') || err.message === 'Unexpected field') return send(422,{error:'invalid_input'});
      return send(503,{error:'verify_before_retry'});
    }
  };
}
module.exports = { createParishOperator };
