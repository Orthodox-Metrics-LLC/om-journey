'use strict';

// Dedicated client for the signed-in development parish only. The user and church
// come from Journey's live authority. A service credential is never a user grant.
const admin = 'https://om-devapps.om.internal/api/admin/products/';
const destinations = {
  'om-records': ['OM_RECORDS_CUSTOMER_ORIGIN', '/portal/records?church=46'],
  'om-cemetery': ['OM_CEMETERY_CUSTOMER_ORIGIN', '/apps/cemetery/?churchId=46#/map'],
};
const statuses = ['open', 'in_progress', 'waiting', 'resolved', 'closed'];
const isTicket = value => typeof value === 'string' && /^SUP-[1-9][0-9]{0,19}$/.test(value);
const text = (s, limit) => typeof s === 'string' && s.trim().length > 0 && s.length <= limit;
function reject(status = 503) {
  throw Object.assign(Error('Customer service unavailable'), {status});
}
function exact(value, keys) {
  return value && Object.getPrototypeOf(value) === Object.prototype &&
    Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));
}
function payload(op, input) {
  if (op === 'workspace' && exact(input, [])) return {};
  if (op !== 'support' || !text(input?.message, 2000) || typeof input.request_id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.request_id))
    reject(400);
  const base = {request_id:input.request_id, message:input.message.trim()};
  if (exact(input, ['request_id','message','ticket']) && isTicket(input.ticket))
    return {...base, ticket:input.ticket};
  if (exact(input, ['request_id','message','title']) && text(input.title, 160) && !/[\r\n]/.test(input.title))
    return {...base, title:input.title.trim()};
  reject(400);
}

// Do not trust provider URLs, redirects, or a browser-selected tenant. A missing
// or malformed launch origin leaves the entitlement visible without a link.
function launchLinks(products, env) {
  const links = {};
  for (const [key, [name, path]] of Object.entries(destinations)) {
    if (!products.includes(key) || !env[name]) continue;
    try {
      const site = new URL(env[name]);
      if (site.origin === env[name] && site.protocol === 'https:') links[key] = site.origin + path;
    } catch { /* optional destination is unconfigured */ }
  }
  return links;
}

function workspace(body, env) {
  if (typeof body.customer !== 'string' || !/^OM-[1-9][0-9]{0,19}$/.test(body.customer) ||
      !Array.isArray(body.products) || !body.products.includes('om-journey') ||
      !body.products.every(key => key === 'om-journey' || (typeof key === 'string' && Object.hasOwn(destinations, key))) ||
      !Array.isArray(body.tickets) || body.tickets.length > 20) reject();
  const products = [...new Set(body.products)];
  const tickets = body.tickets.map(ticket => {
    if (!isTicket(ticket?.id) || !text(ticket.title, 160) || !statuses.includes(ticket.status) ||
        !Array.isArray(ticket.messages) || ticket.messages.length > 20) reject();
    const messages = ticket.messages.map(message => {
      if (!exact(message, ['from', 'body']) || !['customer','staff'].includes(message.from) ||
          !text(message.body, 2000)) reject();
      return {from:message.from, body:message.body};
    });
    return {id:ticket.id, title:ticket.title, status:ticket.status, messages};
  });
  if (new Set(tickets.map(t => t.id)).size !== tickets.length) reject();
  return {ok:true, customer:body.customer, products, links:launchLinks(products,env), tickets};
}

async function readResponse(response) {
  if (response.redirected || response.status !== 200 || !response.body ||
      !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') || '')) reject();
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    // 20 tickets x 20 messages x 2,000 code units, including JSON escapes.
    if ((size += chunk.length) > 5 * 1024 * 1024) reject();
    chunks.push(chunk);
  }
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (body?.ok !== true) reject();
  return body;
}

function createCustomerClient({env = process.env, request = fetch} = {}) {
  const token = env.OM_JOURNEY_PRODUCT_TOKEN;
  if (typeof token !== 'string' || !/^[!-~]{32,4096}$/.test(token) ||
      [env.OMBRAIN_OPERATOR_TOKEN,env.OMBRAIN_GUIDES_TOKEN,env.OM_RECORDS_PRODUCT_TOKEN,
        env.OM_CEMETERY_PRODUCT_TOKEN].includes(token)) return null;
  return async (op, subject, input) => {
    if (subject?.churchId !== 46 || subject.environment !== 'development' || subject.verified !== true ||
        subject.entitled !== true || !Number.isSafeInteger(subject.userId) ||
        subject.userId < 1 || subject.userId > 2147483647) reject(403);
    const data = payload(op,input);
    let response;
    try {
      response = await request(admin + op, {
        method:'POST', redirect:'error', credentials:'omit', cache:'no-store',
        signal:AbortSignal.timeout(8000),
        headers:{Accept:'application/json', 'Content-Type':'application/json', 'X-OM-Product-Token':token},
        body:JSON.stringify({product_key:'om-journey', user_id:subject.userId, church_id:46, ...data}),
      });
    } catch { reject(); }
    if ([400,403,409].includes(response?.status)) reject(response.status);
    let body;
    try { body = await readResponse(response); } catch { reject(); }
    if (op === 'workspace') return workspace(body,env);
    if (!isTicket(body.ticket) || (data.ticket && data.ticket !== body.ticket) ||
        typeof body.replayed !== 'boolean') reject();
    return {ok:true, ticket:body.ticket, replayed:body.replayed};
  };
}
module.exports = { createCustomerClient };
