'use strict';
const { randomBytes, createHash } = require('node:crypto');
const { isParishOrigin } = require('./parish-access.cjs');
const { verifyJourneyIdentity } = require('./journey-access.cjs');

const auth = '/api/om-journey/v1/auth/';
const pendingCookie = '__Host-omj-login';
const sessionCookie = '__Host-omj-session';
const random = () => randomBytes(32).toString('base64url');
const cookie = (name, value, age) => name + '=' + value + '; Path=/; HttpOnly; Secure; SameSite=' +
  (name === pendingCookie ? 'Lax' : 'Strict') + '; Max-Age=' + age;

function read(req, name) {
  const parts = (req.headers.cookie || '').split(';').map(s => s.trim()).filter(s => s.startsWith(name + '='));
  const value = parts[0]?.slice(name.length + 1);
  return parts.length === 1 && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}

function configuration(env) {
  const appOrigin = env.JOURNEY_ORIGIN;
  const issuer = env.OMJ_KEYCLOAK_ISSUER;
  const serviceIssuer = env.OMAI_SERVICE_ISSUER;
  const origin = env.OMAI_COMMERCE_ORIGIN;
  const client = env.OMJ_KEYCLOAK_CLIENT_ID;
  const secret = env.OMJ_KEYCLOAK_CLIENT_SECRET;
  const serviceClient = env.OMAI_SERVICE_CLIENT_ID;
  const serviceSecret = env.OMAI_SERVICE_CLIENT_SECRET;
  const invalid = () => { throw Error('Missing or invalid development parish identity configuration'); };
  if (env.JOURNEY_AUTH_MODE !== 'omai' || env.OMJ_KEYCLOAK_ENABLED !== 'true' ||
      !isParishOrigin(appOrigin,env.OM_JOURNEY_CUSTOMER_ORIGIN) ||
      env.OMJ_PUBLIC_ORIGIN !== appOrigin) invalid();
  let site, authority;
  try { site = new URL(origin); authority = new URL(issuer); } catch { invalid(); }
  if (site.protocol !== 'https:' || site.origin !== origin ||
      authority.protocol !== 'https:' || authority.origin + authority.pathname !== issuer ||
      !/^([/][A-Za-z0-9._~-]+)*[/]realms[/]orthodoxmetrics$/.test(authority.pathname) ||
      serviceIssuer !== issuer.replace(/orthodoxmetrics$/, 'omai') ||
      ![client,serviceClient].every(s => typeof s === 'string' && /^[A-Za-z0-9._-]{1,255}$/.test(s)) ||
      client === serviceClient || secret === serviceSecret ||
      ![secret,serviceSecret].every(s => typeof s === 'string' && /^[!-~]{32,4096}$/.test(s) &&
        ![env.OM_JOURNEY_PRODUCT_TOKEN,env.OM_RECORDS_PRODUCT_TOKEN,env.OM_CEMETERY_PRODUCT_TOKEN,
          env.OMBRAIN_OPERATOR_TOKEN,env.OMBRAIN_GUIDES_TOKEN].includes(s))) invalid();
  return {appOrigin, issuer, serviceIssuer, origin, client, secret, serviceClient, serviceSecret};
}

// One development process only. Tokens, proofs and identities never leave the
// server except for the dedicated HTTPS provider calls. No refresh token store.
function createParishSignIn({env = process.env, request = fetch, now = Date.now} = {}) {
  const {appOrigin, issuer, serviceIssuer, origin, client, secret, serviceClient, serviceSecret} = configuration(env);
  const host = new URL(appOrigin).host;
  const redirect = appOrigin + auth + 'callback';
  const pending = new Map(), sessions = new Map();
  let service, loading;
  function expire() {
    const time = now();
    for (const map of [pending,sessions])
      for (const [id,entry] of map) if (entry.expiresAt <= time) map.delete(id);
    if (service && service.expiresAt <= time) service = null;
  }
  const timer = setInterval(expire, 30000).unref();
  function close() {
    clearInterval(timer);
    pending.clear();
    sessions.clear();
    service = null;
  }

  async function exchange(realm, fields) {
    const start = now();
    const response = await request(realm + '/protocol/openid-connect/token', {
      method:'POST', redirect:'error', credentials:'omit', cache:'no-store', signal:AbortSignal.timeout(5000),
      headers:{Accept:'application/json'}, body:new URLSearchParams(fields),
    });
    if (response.status !== 200 || response.redirected) throw Error('Token unavailable');
    const value = await response.json();
    if (typeof value?.access_token !== 'string' || value.access_token.length > 16384 ||
        !/^[A-Za-z0-9._~+/-]+=*$/.test(value.access_token) || !/^Bearer$/i.test(value.token_type) ||
        !Number.isSafeInteger(value.expires_in) || value.expires_in < 1) throw Error('Invalid token');
    const expiresAt = start + Math.min(value.expires_in,900) * 1000;
    if (now() >= expiresAt) throw Error('Token expired');
    return {accessToken:value.access_token, expiresAt};
  }

  function getSession(req) {
    const session = sessions.get(read(req,sessionCookie));
    if (!session || session.expiresAt <= now()) return null;
    return {userId:session.userId, accessToken:session.accessToken};
  }
  async function getServiceToken() {
    if (service && service.expiresAt > now()) return service.accessToken;
    if (!loading) loading = exchange(serviceIssuer, {
      grant_type:'client_credentials', client_id:serviceClient, client_secret:serviceSecret,
    }).then(token => {
      service = {accessToken:token.accessToken, expiresAt:Math.min(token.expiresAt - 15000,now() + 60000)};
      return token.accessToken;
    }).finally(() => { loading = null; });
    return loading;
  }

  function start(req, res) {
    expire();
    if (pending.size >= 256 || sessions.size >= 512) return finish(res,503);
    remove(req);
    const id = random(), state = random(), verifier = randomBytes(48).toString('base64url');
    pending.set(id,{state, verifier, expiresAt:now() + 300000});
    const url = new URL(issuer + '/protocol/openid-connect/auth');
    url.search = new URLSearchParams({client_id:client, response_type:'code', scope:'openid', state,
      redirect_uri:redirect, code_challenge_method:'S256',
      code_challenge:createHash('sha256').update(verifier).digest('base64url')}).toString();
    finish(res,303,url.href,[cookie(sessionCookie,'',0),cookie(pendingCookie,id,300)]);
  }

  async function callback(req, res) {
    const id = read(req,pendingCookie), flow = pending.get(id);
    const params = new URLSearchParams(req.url.slice((auth + 'callback?').length));
    if (!flow || flow.exchanging || flow.expiresAt <= now() || params.get('state') !== flow.state)
      return finish(res,303,'/om-journey/?signin=failed');
    // Consume once before I/O. Sign-out during the exchange cancels the flow.
    flow.exchanging = true;
    const clear = cookie(pendingCookie,'',0);
    try {
      const code = params.get('code');
      if (!code || !/^[A-Za-z0-9._~+-]{1,4096}$/.test(code) ||
          (params.has('iss') && params.get('iss') !== issuer) ||
          [...params.keys()].some(k => !['code','state','iss','session_state'].includes(k) || params.getAll(k).length !== 1))
        throw Error('Invalid callback');
      const token = await exchange(issuer,{grant_type:'authorization_code', code, code_verifier:flow.verifier,
        redirect_uri:redirect, client_id:client, client_secret:secret});
      const identity = await verifyJourneyIdentity({origin, accessToken:token.accessToken, request, now});
      if (!identity || pending.get(id) !== flow || flow.expiresAt <= now() || sessions.size >= 512)
        throw Error('Sign-in unavailable');
      const expiresAt = Math.min(identity.expiresAt,token.expiresAt);
      const seconds = Math.floor((expiresAt - now()) / 1000);
      if (seconds < 1) throw Error('Session expired');
      const key = random();
      sessions.set(key,{userId:identity.userId,accessToken:token.accessToken,expiresAt});
      finish(res,303,'/om-journey/',[clear,cookie(sessionCookie,key,seconds)]);
    } catch {
      finish(res,303,'/om-journey/?signin=failed',[clear]);
    } finally { pending.delete(id); }
  }

  function remove(req) {
    pending.delete(read(req,pendingCookie));
    sessions.delete(read(req,sessionCookie));
  }
  function finish(res,status,location,cookies) {
    if (cookies) res.setHeader('Set-Cookie',cookies);
    if (location) res.setHeader('Location',location);
    res.writeHead(status,{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'});
    res.end();
  }
  function wrap(operator) {
    return async (req,res) => {
      if ((req.headers.host ?? req.headers[':authority']) !== host) return finish(res,403);
      if (!req.url.startsWith(auth)) {
        if (req.url === '/api/journey/operator/session')
          res.setHeader('X-Journey-Signin', getSession(req) ? 'parish-session' : 'parish');
        return operator(req,res);
      }
      if (req.method === 'GET' && req.url.startsWith(auth + 'callback?')) return callback(req,res);
      if (![auth + 'start',auth + 'logout'].includes(req.url)) return finish(res,404);
      if (req.method !== 'POST' || req.headers.origin !== appOrigin ||
          (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') ||
          req.headers['transfer-encoding'] || (req.headers['content-length'] ?? '0') !== '0') return finish(res,403);
      if (req.url === auth + 'start') return start(req,res);
      remove(req);
      finish(res,303,'/om-journey/',[cookie(pendingCookie,'',0),cookie(sessionCookie,'',0)]);
    };
  }
  return {access:{origin, getSession, getServiceToken}, wrap, close};
}

module.exports = { createParishSignIn };
