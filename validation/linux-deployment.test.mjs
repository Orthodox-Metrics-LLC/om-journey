import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

test('systemd serves the built preview on loopback with strict port and separate private storage', () => {
  const unit = read('deployment/om-journey.service');
  assert.match(unit, /^User=omjourney$/m);
  assert.match(unit, /^Group=omjourney$/m);
  assert.match(unit, /^WorkingDirectory=\/var\/www\/om-journey$/m);
  assert.match(unit, /vite\.js preview --host 127\.0\.0\.1 --port 5188 --strictPort/);
  assert.match(unit, /^Environment=OM_CHMS_STORAGE_PATH=\/var\/lib\/om-journey\/chms-demo\.json$/m);
  assert.match(unit, /^StateDirectoryMode=0700$/m);
  assert.match(unit, /^UMask=0077$/m);
  assert.match(unit, /^ProtectSystem=strict$/m);
  assert.match(unit, /^ReadWritePaths=\/var\/lib\/om-journey \/var\/www\/om-journey\/node_modules\/\.vite-temp$/m);
  assert.doesNotMatch(unit, /--host (?:0\.0\.0\.0|192\.168\.1\.203)/);
});

test('Nginx proxies UI and API on the requested LAN origin and preserves Host', () => {
  const config = read('deployment/nginx-om-journey.conf');
  assert.match(config, /server_name 192\.168\.1\.203;/);
  assert.match(config, /allow 192\.168\.1\.0\/24;/);
  assert.match(config, /deny all;/);
  assert.match(config, /location \/ \{/);
  assert.match(config, /proxy_pass http:\/\/127\.0\.0\.1:5188;/);
  assert.match(config, /proxy_set_header Host \$http_host;/);
  assert.doesNotMatch(config, /root\s+.*dist|autoindex\s+on|Access-Control-Allow-Origin/);
});

test('deployment guide identifies the LAN/demo limitation and preserves both stores', () => {
  const doc = read('DEPLOYMENT.md');
  for (const text of ['192.168.1.203', '/var/www/om-journey', '/var/lib/om-journey/chms-demo.json',
    'LAN demonstration', 'not authentication', 'Vite preview', 'IndexedDB', 'different browser origin',
    '--frozen-lockfile --ignore-scripts', 'pnpm run test:deployment', 'nginx -t', 'code-only rollback']) {
    assert.ok(doc.includes(text), text);
  }
  assert.ok(doc.indexOf('systemctl stop om-journey\nBACKUP_DIR') < doc.indexOf('git pull --ff-only origin main'));
  assert.match(doc, /Do not restore old JSON automatically/);
  assert.match(doc, /Actual Linux systemd, Nginx, permissions and host networking must be validated/);
});

test('existing API is available for preview, not only the development server', () => {
  const api = read('server/chms-api.ts');
  assert.match(api, /configurePreviewServer\(server\)/);
  assert.match(api, /configureServer\(server\)/);
  assert.match(api, /process\.env\.OM_CHMS_STORAGE_PATH/);
});

test('real built-preview serves SPA routes and same-origin ChMS API using only isolated state', async () => {
  assert.ok(fs.existsSync(path.join(root, 'dist/index.html')), 'Run pnpm build before pnpm run test:deployment.');
  const { preview } = await import('vite');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'om-journey-deployment-'));
  const storagePath = path.join(directory, 'chms-demo.json');
  const normalPath = path.join(root, '.data/chms-demo.json');
  const original = fs.existsSync(normalPath) ? fs.readFileSync(normalPath) : null;
  const previous = process.env.OM_CHMS_STORAGE_PATH;
  process.env.OM_CHMS_STORAGE_PATH = storagePath;
  let server;
  try {
    server = await preview({ root, configFile: path.join(root, 'vite.config.ts'),
      preview: { host: '127.0.0.1', port: 0, strictPort: true, open: false } });
    const address = server.httpServer.address();
    assert.ok(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}`;
    for (const route of ['/parish', '/overview', '/parish/people']) {
      const response = await fetch(base + route);
      assert.equal(response.status, 200);
      const html = await response.text();
      assert.match(html, /\/assets\/.*\.js/);
      assert.doesNotMatch(html, /\/@vite\/client|\/src\/main\.tsx/);
    }
    const health = await fetch(base + '/api/chms/health');
    assert.equal(health.status, 200);
    const data = await health.json();
    assert.equal(data.demo, true);
    assert.match(data.authentication, /NOT PRODUCTION AUTHENTICATION/);
    assert.equal(fs.existsSync(storagePath), false, 'Health does not seed state.');
    // node:http preserves an explicitly supplied Host, as Nginx does. Node's
    // fetch client derives request authority from the loopback URL instead.
    const { request: httpRequest } = await import('node:http');
    const throughProxy = origin => new Promise((resolve, reject) => {
      const request = httpRequest(base + '/api/chms/health', { headers: { Host: '192.168.1.203', Origin: origin } }, response => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', chunk => { text += chunk; });
        response.on('end', () => resolve({ status: response.statusCode, text }));
        response.on('error', reject);
      });
      request.on('error', reject);
      request.end();
    });
    const forwarded = await throughProxy('http://192.168.1.203');
    assert.equal(forwarded.status, 200, forwarded.text);
    const foreign = await throughProxy('http://unrelated.example');
    assert.equal(foreign.status, 403);
    const state = await fetch(base + '/api/chms/state');
    assert.equal(state.status, 200);
    const stateBody = await state.json();
    assert.equal(stateBody.context.role, 'parishioner');
    assert.equal(stateBody.state.tenantId, '1');
    assert.equal(JSON.parse(fs.readFileSync(storagePath, 'utf8')).schemaVersion, 1);
    assert.deepEqual(fs.existsSync(normalPath) ? fs.readFileSync(normalPath) : null, original);
  } finally {
    if (server) {
      server.httpServer.closeIdleConnections?.();
      await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()));
    }
    if (previous === undefined) delete process.env.OM_CHMS_STORAGE_PATH;
    else process.env.OM_CHMS_STORAGE_PATH = previous;
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
