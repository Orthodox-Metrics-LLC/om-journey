'use strict';
const http = require('node:http');
const { openWorkspace } = require('./parish-runtime.cjs');
const { createParishSignIn } = require('./parish-signin.cjs');

// Explicit alternative to the .204 staff listener. Neither listener falls
// back to the other. Bind the operator and its auth routes to one process.
async function openParishListener({env = process.env, open = openWorkspace} = {}) {
  const signin = createParishSignIn({env});
  try {
    const workspace = await open({mode:'omai', appOrigin:env.JOURNEY_ORIGIN, access:signin.access,
      customerOrigin:env.OM_JOURNEY_CUSTOMER_ORIGIN,
      credentialFile:env.JOURNEY_DB_CREDENTIAL, readerFile:env.JOURNEY_READER_CREDENTIAL});
    return {handle:signin.wrap(workspace.handle), close() { signin.close(); return workspace.close(); }};
  } catch (error) {
    signin.close();
    throw error;
  }
}

async function run() {
  const workspace = await openParishListener();
  const server = http.createServer({requestTimeout:15000},(req,res) => {
    workspace.handle(req,res).catch(() => {
      if (!res.headersSent) res.writeHead(503,{'Cache-Control':'no-store'});
      res.end();
    });
  });
  server.once('error', async () => {
    await workspace.close();
    console.error('Journey parish listener could not bind to loopback.');
    process.exitCode = 1;
  });
  function stop() { server.close(() => void workspace.close()); }
  process.once('SIGTERM',stop);
  process.once('SIGINT',stop);
  server.listen(5197,'127.0.0.1',() => console.log('Journey parish listener ready on loopback.'));
}
if (require.main === module) run().catch(() => {
  console.error('Journey parish listener unavailable. Verify the development host, identity settings and reader.');
  process.exitCode = 1;
});

module.exports = { openParishListener };
