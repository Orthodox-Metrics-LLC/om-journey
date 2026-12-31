import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { mkdir, readFile, open, rename } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { planTurn } from './product-planner.cjs'
import { previewGuide } from './preview-guide'
import { randomUUID } from 'node:crypto'
import { createMemorialReview } from './memorial-review'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import type { Plugin } from 'vite'
import { ChmsError, type ChmsState, type DomainModule, type ChmsContext, type ChmsRole, COLLECTION_NAMES, ROLE_IDS, applyCommand, can, createState, demoContext, projectState } from '../src/chms/core'
import { compactImportReceipts } from '../src/chms/family/import-receipts'
import { CHMS_MODULES } from '../src/chms/registry'
import { browserProjection, readCertificateStart, readReference } from './reference-access'
import { confirmedAdult } from '../src/chms/modules/people'
import { inspectMerge, requireApprovedPair, requireMergeRole } from '../src/chms/modules/merge-review'
import { hasRegisterIdentity, readRegisterPreview } from './register-preview'
import { checkSampleBurialLink, hasHeritageIdentity, readRemembrance, readVisit } from './heritage'

export interface ApiOptions { storagePath?: string; modules?: DomainModule[] }
function validateStoredState(state: ChmsState): void {
  if (state.schemaVersion !== 1 || state.tenantId !== '1' || state.settings?.demo !== true || !Number.isSafeInteger(state.revision) || !state.receipts || !Array.isArray(state.audit)) throw new Error('Stored ChMS demo schema is invalid. Your data was not reset.')
  for (const collection of COLLECTION_NAMES) {
    if (!Array.isArray(state.collections?.[collection])) throw new Error(`Stored ChMS collection ${collection} is unavailable. Your data was not reset.`)
    const ids = new Set<string>()
    for (const row of state.collections[collection]) { if (!row.id || row.tenantId !== state.tenantId || ids.has(row.id)) throw new Error(`Stored ChMS identities in ${collection} are invalid. Your data was not reset.`); ids.add(row.id) }
  }
}
async function atomicWrite(filename: string, state: ChmsState) {
  await mkdir(path.dirname(filename), { recursive: true })
  const temporary = filename + '.tmp'
  const handle = await open(temporary, 'w')
  try { await handle.writeFile(JSON.stringify(state, null, 2) + '\n', 'utf8'); await handle.sync() } finally { await handle.close() }
  // Windows/OneDrive readers can briefly hold a replacement target open.
  // Never unlink the committed file: retain atomic replacement and fail closed.
  for (let attempt = 0; ; attempt++) {
    try { await rename(temporary, filename); break }
    catch (reason) {
      if (attempt >= 6 || !['EPERM', 'EACCES', 'EBUSY'].includes((reason as NodeJS.ErrnoException).code ?? '')) throw reason
      await delay(25 * 2 ** attempt)
    }
  }
}
function contextFor(request: IncomingMessage): ChmsContext {
  const tenant = request.headers['x-om-tenant'] ?? '1'
  if (tenant !== '1') throw new ChmsError(403, 'This demo only serves fictional parish 1.')
  const role = request.headers['x-om-demo-role'] ?? 'parishioner'
  if (Array.isArray(role) || !ROLE_IDS.includes(role as ChmsRole)) throw new ChmsError(401, 'Choose a valid fictional demo role.')
  // Explicit DEMO identity adapter. Do not copy this into production auth.
  return demoContext(role as ChmsRole)
}
const compress = promisify(gzip)
function acceptsGzip(header = '') {
  const quality = new Map<string, number>()
  for (const part of header.toLowerCase().split(',')) {
    const [coding, ...params] = part.trim().split(/\s*;\s*/)
    if (!['gzip', 'identity', '*'].includes(coding)) continue
    const match = /^q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.exec(params.join(';'))
    const weight = params.length ? Number(match?.[1] ?? 0) : 1
    quality.set(coding, Math.min(weight, quality.get(coding) ?? 1))
  }
  // An explicit gzip refusal takes precedence over a wildcard.
  const gzipWeight = quality.get('gzip') ?? quality.get('*') ?? 0
  return gzipWeight > 0 && gzipWeight >= (quality.get('identity') ?? 0)
}

function respond(response: ServerResponse, status: number, value: unknown) {
  if (response.destroyed) return
  const json = JSON.stringify(value)
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.appendHeader('Vary', 'Accept-Encoding')
  if (status !== 200 || json.length < 16_384 || !acceptsGzip(response.req.headers['accept-encoding'])) {
    response.end(json)
    return
  }
  // Only compress the final role-filtered JSON, outside the write queue.
  return compress(json, { level: 1 }).then(bytes => {
    if (response.destroyed) return
    response.setHeader('Content-Encoding', 'gzip')
    response.end(bytes)
  }, () => {
    // Compression failure should not turn a committed change into a retry.
    if (!response.destroyed) response.end(json)
  })
}

async function body(request: IncomingMessage): Promise<any> {
  if (!String(request.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) throw new ChmsError(415, 'Use JSON for parish service commands.')
  let bytes = 0; const chunks: Buffer[] = []
  for await (const chunk of request) { const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk); bytes += buffer.length; if (bytes > 4_000_000) throw new ChmsError(413, 'The parish command exceeds the 4 MB local demo limit.'); chunks.push(buffer) }
  try { const value = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error('shape'); return value } catch { throw new ChmsError(400, 'A valid JSON command object is required.') }
}
// Crosswalks remain server-only. Guard the source even if no ChMS grant
// exists. A living profile can retain its existing, unchanged register links.
function reviewMerge(state: ChmsState, context: ChmsContext, payload: Record<string, unknown>) {
  return inspectMerge(state, context, payload, confirmedAdult, (tenant, source, target) =>
    hasHeritageIdentity(tenant, source) || hasHeritageIdentity(tenant, target) || hasRegisterIdentity(tenant, source)
  ).review
}

export function createChmsService(options: ApiOptions = {}) {
  const modules = options.modules ?? CHMS_MODULES
  // A validator belongs to this demo store lifetime and one role projection.
  // A restarted service or identity switch always requires a new projection.
  const instance = randomUUID()
  const memorial = createMemorialReview()
  // Each source read still runs its owners' authorization and projection
  // against the current parish. Other modules can contain thousands of gifts.
  const references = modules.filter(owner => owner.collections.includes('sacramentalReferences'))
  const people = modules.filter(owner => owner.collections.includes('people'))
  const clergy = modules.filter(owner => people.includes(owner) || references.includes(owner))
  const filename = options.storagePath ?? process.env.OM_CHMS_STORAGE_PATH ?? path.resolve(process.cwd(), '.data/chms-demo.json')
  let state: ChmsState | null = null
  let initialized: Promise<void> | null = null
  let queue: Promise<unknown> = Promise.resolve()
  const initialize = () => initialized ??= (async () => {
    try {
      state = JSON.parse(await readFile(filename, 'utf8'))
      validateStoredState(state!)
      compactImportReceipts(state!.receipts)
    }
    catch (reason) { if ((reason as NodeJS.ErrnoException).code !== 'ENOENT') throw reason; state = createState(modules); validateStoredState(state); await atomicWrite(filename, state) }
  })()
  async function project(context: ChmsContext, owners: DomainModule[]) {
    await initialize()
    await queue
    return projectState(state!, owners, context)
  }
  const snapshot = (context: ChmsContext) => project(context, modules)
  async function execute(context: ChmsContext, action: string, payload: Record<string, any>, commandId: string) {
    await initialize()
    const pending = queue.then(async () => {
      if (action === 'orthodox.linkReference' && !state!.receipts[commandId]) {
        checkSampleBurialLink(projectState(state!, modules, context), context, payload)
      }
      if (action === 'orthodox.disconnectMemorial') {
        memorial.authorizeRemoval(context)
        if (!Object.hasOwn(state!.receipts, commandId)) {
          memorial.checkRemoval(projectState(state!, clergy, context), context, payload)
        }
      }
      if (action === 'orthodox.connectMemorial') {
        memorial.authorize(context)
        if (!Object.hasOwn(state!.receipts, commandId)) {
          memorial.check(projectState(state!, clergy, context), context, payload)
        }
      }
      if (action === 'people.merge') {
        requireMergeRole(context)
        // Re-evaluate the actual pair inside the write queue. A replay still
        // needs an authorized role but uses the original command receipt.
        if (!Object.hasOwn(state!.receipts, commandId)) {
          requireApprovedPair(reviewMerge(state!, context, payload), payload.expectedRevision)
        }
      }
      const next = applyCommand(state!, modules, context, action, payload, commandId)
      if (next.state !== state) { validateStoredState(next.state); await atomicWrite(filename + '.backup', state!); await atomicWrite(filename, next.state); state = next.state }
      const projected = browserProjection(projectState(state!, modules, context))
      const result = { ...next.result }
      if (result.record) { const recordId = result.record.id; const visible = Object.values(projected.collections).flat().find(row => row.id === recordId); if (visible) result.record = visible; else delete result.record }
      // Legacy command receipts may contain service identifiers. A replay
      // must honor today's projection, including after a household change.
      if ((action === 'giving.statement' || action === 'giving.householdStatement') && Array.isArray(result.gifts)) {
        const allowed = new Set(projected.collections.contributions.map(row => row.id))
        result.gifts = result.gifts.map((gift: Record<string,any>) => {
          if (!allowed.has(gift.id)) throw new ChmsError(403, 'This statement is no longer available.')
          const {eventId, ...statementGift} = gift
          return statementGift
        })
      }
      return { context, state: projected, result }
    })
    queue = pending.then(() => undefined, () => undefined)
    return pending
  }
  const middleware = async (request: IncomingMessage, response: ServerResponse, next: () => void) => {
    const pathname = (request.url ?? '').split('?')[0]
    if (!pathname.startsWith('/api/chms')) return next()
    try {
      if (pathname === '/api/chms/ombrain/guide') {
        if (request.url !== pathname) return respond(response, 400, {})
        const [status, result] = await previewGuide(request)
        return respond(response, status, result)
      }
      const origin = request.headers.origin
      if (origin && new URL(origin).host !== request.headers.host) throw new ChmsError(403, 'Cross-origin parish commands are not allowed.')
      const context = contextFor(request)
      if (request.method === 'GET' && pathname === '/api/chms/health') return respond(response, 200, { status: 'ok', demo: true, authentication: 'FICTIONAL ROLE PREVIEW — NOT PRODUCTION AUTHENTICATION', storage: 'Local atomic JSON', tenant: context.tenantId })
      if (request.method === 'GET' && pathname === '/api/chms/state') {
        await initialize()
        await queue
        const current = state!
        const tag = `W/"${instance}.${context.tenantId}.${context.role}.${current.revision}"`
        response.setHeader('ETag', tag)
        response.setHeader('Vary','X-OM-Demo-Role, X-OM-Tenant')
        if (request.headers['if-none-match'] === tag) {
          response.statusCode = 304
          response.setHeader('Cache-Control','no-store')
          response.appendHeader('Vary','Accept-Encoding')
          response.end()
          return
        }
        return respond(response, 200, { context, state: browserProjection(projectState(current, modules, context)) })
      }
      if (request.method === 'GET' && pathname === '/api/chms/reference') {
        return respond(response, 200, readReference(await project(context, references), context, request.headers['x-om-reference']))
      }
      if (request.method === 'GET' && pathname === '/api/chms/reference/certificate') {
        return respond(response, 200, readCertificateStart(await project(context, clergy), context, request.headers['x-om-reference']))
      }
      if (request.method === 'GET' && pathname === '/api/chms/register-preview') {
        if (context.role !== 'priest') throw new ChmsError(403, 'Only the priest can review references in this demonstration parish.')
        const selection = {id:request.headers['x-om-reference'], requestId:request.headers['x-om-request'], personId:request.headers['x-om-person']}
        return respond(response, 200, readRegisterPreview(await project(context, clergy), context, selection))
      }
      if (request.method === 'GET' && pathname === '/api/chms/remembrance/visit') {
        return respond(response, 200, readVisit(await project(context, clergy), context, request.headers['x-om-visit']))
      }
      if (request.method === 'GET' && pathname === '/api/chms/remembrance') {
        if ('x-om-request' in request.headers && !('x-om-person' in request.headers)) {
          return respond(response, 200, memorial.inspect(await project(context, clergy), context, request.headers['x-om-request']))
        }
        if ('x-om-request' in request.headers || 'x-om-person' in request.headers) {
          return respond(response, 200, memorial.read(await project(context, clergy), context, request.headers['x-om-request'], request.headers['x-om-person']))
        }
        const view = await project(context, context.role === 'priest' ? clergy : people)
        return respond(response, 200, readRemembrance(view, context))
      }
      const available = () => modules.flatMap(module => Object.entries(module.commands).filter(([action, definition]) => {
        if (!can(context, definition.capability)) return false
        if (action === 'people.merge') return ['administrator', 'priest'].includes(context.role)
        if (['orthodox.linkReference', 'orthodox.revokeReference', 'orthodox.reviewReference', 'orthodox.disconnectMemorial'].includes(action)) return context.role === 'priest'
        if (['orthodox.reviewRequest','orthodox.connectMemorial'].includes(action)) return ['priest','administrator','secretary'].includes(context.role)
        if (action === 'orthodox.saveSettings') return ['priest','administrator'].includes(context.role)
        return true
      }).map(([action, definition]) => ({ action, capability: definition.capability, domain: module.id, demo: true })))
      if (request.method === 'GET' && pathname === '/api/chms/actions') return respond(response, 200, { actions: available() })
      if (request.method === 'POST' && pathname === '/api/chms/ombrain/plan') {
        // Preview roles are fictional. Never forward these drafts to a remote provider.
        if (!origin || !['http:', 'https:'].includes(new URL(origin).protocol)) throw new ChmsError(403, 'Use the local Journey preview.')
        const endpoint = process.env.OMBRAIN_OPERATOR_URL
        if (!endpoint || !['127.0.0.1', '[::1]'].includes(new URL(endpoint).hostname)) {
          throw new ChmsError(503, 'A local OMBrain model is not configured.')
        }
        const input = await body(request)
        const permitted = new Set(available().map(item => item.action))
        if (input.product !== 'OM Journey' || !Array.isArray(input.actions) ||
            !input.actions.every((item: { id?: unknown }) => typeof item?.id === 'string' &&
              (permitted.has(item.id) || item.id.startsWith('form.') && permitted.has('workflows.submit') ||
               !['parishioner', 'ministry_leader'].includes(context.role) &&
               /^operations\.(asset|maintenance|note|income|expense|document|report)$/.test(item.id)))) {
          throw new ChmsError(403, 'Use actions available in the current preview.')
        }
        try { return respond(response, 200, await planTurn(input)) }
        catch { throw new ChmsError(503, 'The local OMBrain model is unavailable.') }
      }
      if (request.method === 'POST' && pathname === '/api/chms/merge-review') {
        requireMergeRole(context)
        const selection = await body(request)
        if ('tenantId' in selection && selection.tenantId !== context.tenantId) throw new ChmsError(403, 'Parish scope does not match.')
        if (Object.keys(selection).some(key => !['sourceId', 'targetId'].includes(key))) throw new ChmsError(400, 'Send only the two profile IDs.')
        await initialize()
        await queue
        return respond(response, 200, reviewMerge(state!, context, selection))
      }
      if (request.method === 'POST' && pathname === '/api/chms/command') {
        const value = await body(request)
        if (typeof value.action !== 'string' || typeof value.commandId !== 'string' || !value.payload || Array.isArray(value.payload) || typeof value.payload !== 'object') throw new ChmsError(400, 'Commands require action, payload object and commandId.')
        if ('tenantId' in value.payload && value.payload.tenantId !== context.tenantId) throw new ChmsError(403, 'A command cannot change parish scope.')
        return respond(response, 200, await execute(context, value.action, value.payload, value.commandId))
      }
      return respond(response, request.method === 'GET' || request.method === 'POST' ? 404 : 405, { error: 'This local parish API route or method is unavailable.' })
    } catch (reason) { respond(response, reason instanceof ChmsError ? reason.status : 500, { error: reason instanceof Error ? reason.message : 'The local parish service could not commit this action.' }) }
  }
  return { middleware, snapshot, execute, storagePath: filename }
}
export function chmsApiPlugin(): Plugin {
  let service: ReturnType<typeof createChmsService> | null = null
  const get = () => service ??= createChmsService()
  return { name: 'om-journey-local-chms-api', configureServer(server) { server.middlewares.use((req, res, next) => { void get().middleware(req, res, next) }) }, configurePreviewServer(server) { server.middlewares.use((req, res, next) => { void get().middleware(req, res, next) }) } }
}
export function createChmsTestServer(options: ApiOptions) { const service = createChmsService(options); const server = createServer((req, res) => { void service.middleware(req, res, () => respond(res, 404, { error: 'Not found' })) }); return { server, service } }
