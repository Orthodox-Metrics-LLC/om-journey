'use strict';

// Runs separately from the LAN demo. The demo process has no access to the
// service credential or the staff curriculum. Demo roles grant no permissions.
const http = require('node:http');
const { guideTurn } = require('./product-guide.cjs');
const topics = Object.freeze(['preview-start', 'preview-events', 'preview-sunday', 'preview-theme']);
const hosts = ['https://192.168.1.249:8392', 'https://ombrain.orthodoxmetrics.com:8392'];
const blocked = /^(?:origin$|cookie|forwarded|x-forwarded|x-real-ip|authorization|proxy-authorization|x-om-)/;

function previewServer(env = process.env, send = fetch, clock = () => performance.now()) {
  let reset = 0, turns = 0, questions = 0, pending = 0, asking = false;
  const server = http.createServer({
    requestTimeout: 5000, headersTimeout: 4000, connectionsCheckingInterval: 1000, maxHeaderSize: 4096,
  }, async (req, res) => {
    const reply = (status, body = { error: 'guide_unavailable' }) => {
      res.writeHead(status, { 'Content-Type':'application/json', 'Cache-Control':'no-store', 'Connection':'close' });
      res.end(JSON.stringify(body));
    };
    const headers = req.headers;
    const ready = req.url === '/ready' && req.method === 'GET';
    if (req.socket.remoteAddress !== '127.0.0.1' || headers.host !== '127.0.0.1:5197' ||
        Object.keys(headers).some(key => blocked.test(key)) ||
        (!ready && (req.method !== 'POST' || req.url !== '/guide'))) return reply(400);
    if (!hosts.includes(env.OMBRAIN_GUIDES_URL) || env.NODE_TLS_REJECT_UNAUTHORIZED === '0' ||
        !env.OMBRAIN_GUIDES_TOKEN) return reply(503);
    // A global budget applies to every caller. The role selector is fictional.
    const now = clock();
    if (now >= reset) { reset = now + 60000; turns = questions = 0; }
    if (++turns > 120 || pending >= 6) return reply(ready ? 503 : 429);
    let question = false;
    pending++;
    try {
      let input = { action: 'start' };
      if (!ready) {
        if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(headers['content-type'] || '') ||
            Number(headers['content-length']) > 4096) return reply(400);
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          if ((size += chunk.length) > 4096) return reply(400);
          chunks.push(chunk);
        }
        try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
        catch { return reply(400); }
      }
      if (input?.action === 'ask') {
        if (asking || ++questions > 10) return reply(429);
        asking = question = true;
      }
      // The adapter validates every input field, rejects non-preview lesson IDs,
      // projects the response, and bounds the upstream request to 30 seconds.
      const result = await guideTurn('journey', topics, input, env, send);
      reply(200, ready ? { enabled: true } : result);
    } catch (e) {
      reply(!ready && [400,403].includes(e?.status) ? 400 : 503);
    } finally {
      if (question) asking = false;
      pending--;
    }
  });
  server.maxConnections = 24;
  return server;
}

if (require.main === module) previewServer().listen(5197, '127.0.0.1');
module.exports = { previewServer };
