import express, { type NextFunction, type Request, type RequestHandler, type Response } from 'express'
import { can, type Perm } from '../src/domain/permissions'
import type { Role } from '../src/domain/types'
import { listAudit, writeAudit } from './audit'
import { attemptLogin, loadActiveUser, readSession, signSession, type Kind, type PublicUser } from './auth'
import type { Config } from './config'
import type { Db } from './db'

// Office screens and the driver phone share one browser, so each kind has its own cookie and the two sessions coexist.
const COOKIE: Record<Kind, string> = { office: 'sfpl_office', driver: 'sfpl_driver' }
const kindOf = (v: unknown): Kind => (v === 'driver' ? 'driver' : 'office')

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message) }
}

/** Today in India (the demo's home time zone), unless an administrator has set a demo date. Server-side, so every client agrees. */
export const realToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
export async function demoDate(db: Db): Promise<string | null> {
  const r = await db.query<{ value: string }>("select value from demo_settings where key = 'demo_date'")
  return r.rows[0]?.value ?? null
}
export async function today(db: Db): Promise<string> { return (await demoDate(db)) ?? realToday() }

const validDate = (s: unknown): s is string => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(s + 'T00:00:00Z')
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

/**
 * Guards for the hosting limits (Vercel Hobby): a response that would exceed the cap is replaced by a clear error (so it is
 * caught in testing, not by a confusing platform failure), and a request that runs too long gets a 504 before the platform's timeout.
 */
export function limitGuards(cfg: Pick<Config, 'maxResponseBytes' | 'requestTimeoutMs'>): RequestHandler {
  return (req, res, next) => {
    const timer = setTimeout(() => {
      if (!res.headersSent) res.status(504).json({ error: { code: 'TIMEOUT', message: `The request took longer than ${Math.round(cfg.requestTimeoutMs / 1000)} s` } })
    }, cfg.requestTimeoutMs)
    res.on('close', () => clearTimeout(timer))
    const send = res.json.bind(res)
    res.json = (body: unknown) => {
      const text = JSON.stringify(body)
      if (Buffer.byteLength(text) > cfg.maxResponseBytes) {
        console.error(`response too large on ${req.method} ${req.path}: ${Buffer.byteLength(text)} bytes`)
        res.status(500)
        return send({ error: { code: 'RESPONSE_TOO_LARGE', message: 'The response is larger than the hosting limit allows. Narrow the request or page the data.' } })
      }
      return send(body)
    }
    next()
  }
}

export function createApp(db: Db, cfg: Config) {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', 1)
  app.use(limitGuards(cfg))
  app.use(express.json({ limit: cfg.maxBodyBytes }))

  app.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    // Cookie sessions need a CSRF guard. Browsers cannot add a custom header to a cross-site request without a CORS
    // preflight, and this API sends no CORS headers, so requiring one blocks forged cross-site posts.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers['x-requested-with'] !== 'sfpl')
      return next(new ApiError(403, 'CSRF', 'Missing X-Requested-With header'))
    next()
  })

  const wrap = (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler => (req, res, next) => { fn(req, res).catch(next) }
  const cookieOf = (req: Request, kind: Kind) => (req.headers.cookie ?? '').split(';').map(s => s.trim()).find(s => s.startsWith(COOKIE[kind] + '='))?.slice(COOKIE[kind].length + 1)
  const cookieOpts = { httpOnly: true, sameSite: 'lax' as const, secure: cfg.cookieSecure, path: '/' }
  const setSession = (res: Response, u: PublicUser) => res.cookie(COOKIE[u.kind], signSession(cfg, u), { ...cookieOpts, maxAge: cfg.sessionHours * 3_600_000 })
  const actorOf = (u: PublicUser) => ({ id: u.id, name: u.name, role: u.role })

  /** Signed-in user required, and optionally a permission. Office permissions come from the table the web app already uses. */
  const guard = (perm?: Perm, kind: Kind = 'office'): RequestHandler => (req, res, next) => {
    const id = readSession(cfg, cookieOf(req, kind))
    ;(id ? loadActiveUser(db, id) : Promise.resolve(null)).then(user => {
      if (!user) return next(new ApiError(401, 'UNAUTHENTICATED', 'Sign in required'))
      if (perm && !(user.kind === 'office' && can(user.role as Role, perm))) return next(new ApiError(403, 'FORBIDDEN', `Your role (${user.role}) cannot do this`))
      res.locals.user = user
      next()
    }, next)
  }
  const me = (res: Response) => res.locals.user as PublicUser
  const demoOnly: RequestHandler = (_req, _res, next) => next(cfg.demoMode ? undefined : new ApiError(404, 'NOT_FOUND', 'Not found'))

  // ---- health: touches the database, so it also keeps a free-tier project from idling ----
  app.get('/api/health', wrap(async (_req, res) => {
    const t0 = Date.now()
    try { await db.query('select 1'); res.json({ ok: true, db: 'up', ms: Date.now() - t0, demo: cfg.demoMode, time: new Date().toISOString() }) }
    catch { res.status(503).json({ ok: false, db: 'down', ms: Date.now() - t0 }) }
  }))

  // ---- auth ----
  const str = (v: unknown, max = 128) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null)
  app.post('/api/auth/login', wrap(async (req, res) => {
    const username = str(req.body?.username, 80), password = str(req.body?.password)
    if (!username || !password) throw new ApiError(400, 'BAD_REQUEST', 'Username and password are required')
    const r = await attemptLogin(db, cfg, 'office', username, password, req.ip)
    if (!r.ok) throw new ApiError(r.status, r.code, r.message)
    setSession(res, r.user); res.json({ user: r.user })
  }))
  app.post('/api/auth/driver-login', wrap(async (req, res) => {
    const empNo = str(req.body?.empNo, 80), pin = str(req.body?.pin, 32)
    if (!empNo || !pin) throw new ApiError(400, 'BAD_REQUEST', 'Employee / vendor ID and PIN are required')
    const r = await attemptLogin(db, cfg, 'driver', empNo, pin, req.ip)
    if (!r.ok) throw new ApiError(r.status, r.code, r.message)
    setSession(res, r.user); res.json({ user: r.user })
  }))
  app.post('/api/auth/logout', wrap(async (req, res) => {
    const kind = kindOf(req.body?.kind)
    const id = readSession(cfg, cookieOf(req, kind)); const u = id ? await loadActiveUser(db, id) : null
    if (u) await writeAudit(db, actorOf(u), { entity: 'Session', entityId: u.username, entityLabel: u.name, action: 'logout' }, req.ip)
    res.clearCookie(COOKIE[kind], cookieOpts)
    res.json({ ok: true })
  }))
  app.get('/api/auth/me', (req, res, next) => guard(undefined, kindOf(req.query.as))(req, res, next), wrap(async (_req, res) => { res.json({ user: me(res), today: await today(db), demoDate: await demoDate(db) }) }))

  // ---- audit log (read-only over the API; rows are only ever appended by the server) ----
  app.get('/api/audit', guard('audit.view'), wrap(async (req, res) => {
    const q = req.query
    res.json({ entries: await listAudit(db, {
      entity: typeof q.entity === 'string' ? q.entity : undefined,
      entityId: typeof q.entityId === 'string' ? q.entityId : undefined,
      limit: typeof q.limit === 'string' ? Number(q.limit) || undefined : undefined,
    }) })
  }))

  // ---- demo-only controls (404 unless DEMO_MODE=1) ----
  app.get('/api/demo/date', demoOnly, guard(), wrap(async (_req, res) => { res.json({ demoDate: await demoDate(db), today: await today(db) }) }))
  app.put('/api/demo/date', demoOnly, guard('settings.admin'), wrap(async (req, res) => {
    const d = req.body?.date
    if (d !== null && !validDate(d)) throw new ApiError(400, 'BAD_REQUEST', 'date must be YYYY-MM-DD or null')
    const old = await demoDate(db)
    if (d === null) await db.query("delete from demo_settings where key = 'demo_date'")
    else await db.query(`insert into demo_settings (key, value) values ('demo_date', to_jsonb($1::text))
                         on conflict (key) do update set value = excluded.value, updated_at = now()`, [d])
    await writeAudit(db, actorOf(me(res)), { entity: 'Demo', entityId: 'demo_date', entityLabel: 'Demo date override', action: 'demo_date_set', field: 'demo date', oldValue: old ?? '(real date)', newValue: d ?? '(real date)' }, req.ip)
    res.json({ demoDate: d, today: await today(db) })
  }))
  app.post('/api/demo/reset', demoOnly, guard('settings.admin'), wrap(async (req, res) => {
    if (req.body?.confirm !== true) throw new ApiError(400, 'BAD_REQUEST', 'Send {"confirm": true} to reset the demo data')
    await db.query('truncate table audit_log restart identity')
    await db.query('update app_users set failed_attempts = 0, locked_until = null')
    await db.query("delete from demo_settings where key = 'demo_date'")
    await writeAudit(db, actorOf(me(res)), { entity: 'Demo', entityId: 'reset', entityLabel: 'Demo data reset', action: 'demo_reset', reason: 'Audit log cleared, lockouts cleared, demo date cleared' }, req.ip)
    res.json({ ok: true })
  }))

  app.use('/api', (_req, _res, next) => next(new ApiError(404, 'NOT_FOUND', 'Not found')))
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ApiError) return res.status(err.status).json({ error: { code: err.code, message: err.message } })
    if (err && typeof err === 'object' && (err as { type?: string }).type === 'entity.too.large') return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: `The request body is larger than ${Math.round(cfg.maxBodyBytes / 1024 / 1024)} MB` } })
    if (err && typeof err === 'object' && (err as { type?: string }).type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'Invalid JSON body' } })
    console.error('unhandled', err)
    res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong' } })
  })
  return app
}
