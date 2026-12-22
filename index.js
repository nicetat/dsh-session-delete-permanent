import { readdir, lstat, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

export const name = 'dsh-session-delete-permanent'
export const inject = ['webServer']

const SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

function log(...args) {
  try { console.error('[dsh-session-delete-permanent]', ...args) } catch {}
}

function sendJson(res, status, payload) {
  if (res.headersSent || res.writableEnded) return
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

function routeAccessRejection(ctx, req, peer) {
  if (peer !== undefined) {
    if (peer?.principal?.kind === 'owner') return undefined
    return req.aborted ? 401 : 403
  }
  const connection = ctx.get('connection')
  const rejection = connection?.requestRejection?.(req)
  if (typeof rejection === 'number') return rejection
  if (connection === undefined) return 503
  return undefined
}

function registerPrivateRoute(ctx, route) {
  return ctx.webServer.register({
    ...route,
    auth: 'required',
    async handler(req, res, peer) {
      const rejection = routeAccessRejection(ctx, req, peer)
      if (rejection === undefined) return route.handler(req, res)
      sendJson(res, rejection, { ok: false, error: rejection === 401 ? '未登录或登录已失效' : rejection === 403 ? '没有权限' : '服务尚未就绪' })
    },
  })
}

function patchAgents(ctx, disposers) {
  const agents = ctx.get('agents')
  if (!agents || typeof agents.create !== 'function' || typeof agents.resume !== 'function') return () => {}
  const createOriginal = agents.create
  const resumeOriginal = agents.resume
  const ownCreate = Object.prototype.hasOwnProperty.call(agents, 'create')
  const ownResume = Object.prototype.hasOwnProperty.call(agents, 'resume')

  const remember = (handle, options) => {
    try {
      const agent = handle?.agent
      const id = agent?.id ?? options?.sessionId ?? options?.resumeSessionId
      const dispose = handle?.dispose
      if (typeof id === 'string' && typeof dispose === 'function') disposers.set(id, dispose)
    } catch {}
  }
  const wrap = (original) => function (...args) {
    const result = original.apply(this, args)
    if (result && typeof result.then === 'function') {
      return result.then((handle) => { remember(handle, args[0]); return handle })
    }
    remember(result, args[0])
    return result
  }

  const createWrapped = wrap(createOriginal)
  const resumeWrapped = wrap(resumeOriginal)
  agents.create = createWrapped
  agents.resume = resumeWrapped

  return () => {
    try { if (agents.create === createWrapped) { if (ownCreate) agents.create = createOriginal; else delete agents.create } } catch {}
    try { if (agents.resume === resumeWrapped) { if (ownResume) agents.resume = resumeOriginal; else delete agents.resume } } catch {}
  }
}

async function sessionRoots(ctx) {
  const roots = new Set()
  try {
    const persistence = ctx.get('sessionPersistence')
    if (typeof persistence?.root === 'string' && persistence.root.length > 0) roots.add(resolve(persistence.root))
  } catch {}
  const dshHome = process.env.DSH_HOME && process.env.DSH_HOME.length > 0 ? process.env.DSH_HOME : join(homedir(), '.dsh')
  roots.add(resolve(join(dshHome, 'sessions')))
  return [...roots]
}

async function removeSessionFiles(ctx, sessionId) {
  const removed = []
  for (const root of await sessionRoots(ctx)) {
    let entries
    try {
      entries = await readdir(root, { withFileTypes: true })
    } catch (error) {
      if (error?.code !== 'ENOENT') log('read sessions root failed', root, String(error))
      continue
    }
    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue
      const dir = join(root, entry.name, sessionId)
      try {
        const stat = await lstat(dir)
        if (!stat.isDirectory() && !stat.isSymbolicLink()) continue
        await rm(dir, { recursive: true, force: true })
        removed.push(dir)
      } catch (error) {
        if (error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR') {
          log('remove session dir failed', dir, String(error))
          throw error
        }
      }
    }
  }
  return removed
}

async function releaseSession(ctx, disposers, sessionId) {
  const sessions = ctx.get('sessions')
  const agents = ctx.get('agents')
  const liveSession = typeof sessions?.get === 'function' ? sessions.get(sessionId) : undefined
  const liveAgent = typeof agents?.get === 'function' ? agents.get(sessionId) : undefined
  if (!liveSession && !liveAgent) return

  const status = liveAgent?.status
  if (status === 'running' || status === 'busy') {
    const error = new Error('会话正在运行中，请先等待当前任务结束再删除')
    error.statusCode = 409
    throw error
  }
  const dispose = disposers.get(sessionId)
  if (typeof dispose !== 'function') {
    const error = new Error('会话仍处于打开状态，请重启 DeepSeek Harness 后重试删除')
    error.statusCode = 409
    throw error
  }
  await dispose()
  disposers.delete(sessionId)
}

async function cleanupWorkspace(ctx, sessionId) {
  const registry = ctx.get('workspaceRegistry')
  if (!registry) return
  try {
    for (const workspace of registry.list()) {
      try { await workspace.detachSession(sessionId) } catch (error) { log('detachSession failed', String(error)) }
    }
  } catch (error) { log('workspace list failed', String(error)) }
  try { await registry.unarchiveSession?.(sessionId) } catch (error) { log('unarchiveSession failed', String(error)) }
  try { await registry.unpinSession?.(sessionId) } catch (error) { log('unpinSession failed', String(error)) }
}

export function apply(ctx) {
  const disposers = new Map()
  ctx.effect(() => {
    ctx.inject(['agents'], (agentCtx) => {
      const restore = patchAgents(agentCtx, disposers)
      agentCtx.effect(() => restore, 'dsh-session-delete-permanent: capture agent disposers')
    })
    return () => { disposers.clear() }
  }, 'dsh-session-delete-permanent: agent hooks')

  ctx.effect(() => {
    const off = ctx.on('agent/disposed', (payload) => {
      const id = payload?.agent?.id
      if (typeof id === 'string') disposers.delete(id)
    })
    return () => { if (typeof off === 'function') { try { off() } catch {} } }
  }, 'dsh-session-delete-permanent: agent disposed cleanup')

  ctx.effect(() => registerPrivateRoute(ctx, {
    kind: 'exact',
    path: '/api/dsh-session-delete-permanent',
    handler: async (req, res) => {
      const method = (req.method ?? 'GET').toUpperCase()
      if (method !== 'DELETE' && method !== 'POST') {
        return sendJson(res, 405, { ok: false, error: '仅支持 DELETE 请求' })
      }
      let url
      try { url = new URL(req.url ?? '', 'http://127.0.0.1') } catch { return sendJson(res, 400, { ok: false, error: '请求地址无效' }) }
      const sessionId = url.searchParams.get('sessionId')
      if (!sessionId || !SESSION_ID_PATTERN.test(sessionId)) {
        return sendJson(res, 400, { ok: false, error: '会话 ID 无效' })
      }
      try {
        await releaseSession(ctx, disposers, sessionId)
        await cleanupWorkspace(ctx, sessionId)
        const removed = await removeSessionFiles(ctx, sessionId)
        try { (ctx.root ?? ctx).emit('api-session/removed', sessionId) } catch {}
        return sendJson(res, 200, { ok: true, removed: removed.length > 0 })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        log('delete failed', sessionId, message)
        return sendJson(res, error?.statusCode ?? 500, { ok: false, error: message })
      }
    },
  }), 'dsh-session-delete-permanent: http route')
}
