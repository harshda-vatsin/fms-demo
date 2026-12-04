import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import type { Config } from './config'
import type { Db } from './db'
import { writeAudit } from './audit'

export type Kind = 'office' | 'driver'
export interface PublicUser {
  id: string; username: string; name: string; role: string; kind: Kind
  branch?: string; vendorId?: string; driverId?: string
}
interface UserRow {
  id: string; kind: Kind; username: string; display_name: string; role: string; branch: string | null
  vendor_ref: string | null; driver_ref: string | null; secret_hash: string; status: string
  failed_attempts: number; locked_until: Date | string | null
}

const toPublic = (u: UserRow): PublicUser => ({
  id: u.id, username: u.username, name: u.display_name, role: u.role, kind: u.kind,
  branch: u.branch ?? undefined, vendorId: u.vendor_ref ?? undefined, driverId: u.driver_ref ?? undefined,
})

// An unknown username must cost the same time as a wrong password, so the response does not reveal which accounts exist.
const dummy = new Map<number, string>()
const dummyHash = (cost: number) => { if (!dummy.has(cost)) dummy.set(cost, bcrypt.hashSync('no-such-account', cost)); return dummy.get(cost)! }

export type LoginResult =
  | { ok: true; user: PublicUser }
  | { ok: false; status: 401 | 403 | 423; code: string; message: string }

const BAD: LoginResult = { ok: false, status: 401, code: 'INVALID_CREDENTIALS', message: 'Invalid ID or password' }

/**
 * One path for both logins: office users (name + password) and drivers (employee / vendor ID + PIN).
 * After `maxFailures` wrong secrets in a row the account locks for `lockMinutes`; a correct login resets the count.
 * Every outcome is written to the audit log.
 */
export async function attemptLogin(db: Db, cfg: Config, kind: Kind, username: string, secret: string, ip?: string): Promise<LoginResult> {
  const name = username.trim().slice(0, 80)
  const r = await db.query<UserRow>('select * from app_users where lower(username) = lower($1) and kind = $2', [name, kind])
  const u = r.rows[0]
  if (!u) {
    await bcrypt.compare(secret, dummyHash(cfg.bcryptCost))
    await writeAudit(db, { name: name || '(blank)', role: kind }, { entity: 'Session', entityId: name || '-', action: 'login_failed', reason: 'unknown account' }, ip)
    return BAD
  }
  const actor = { id: u.id, name: u.display_name, role: u.role }
  const entity = { entity: 'Session', entityId: u.username, entityLabel: u.display_name }

  if (u.locked_until && new Date(u.locked_until).getTime() > Date.now()) {
    const mins = Math.max(1, Math.ceil((new Date(u.locked_until).getTime() - Date.now()) / 60000))
    await writeAudit(db, actor, { ...entity, action: 'login_blocked_locked' }, ip)
    return { ok: false, status: 423, code: 'ACCOUNT_LOCKED', message: `Too many failed attempts. Try again in about ${mins} minute(s).` }
  }

  const good = await bcrypt.compare(secret, u.secret_hash)
  if (!good) {
    // One atomic statement, so concurrent wrong guesses cannot slip past the limit. A lock that has already expired starts the count again.
    const upd = await db.query<{ failed_attempts: number; locked_until: Date | string | null }>(
      `update app_users set
         failed_attempts = case when locked_until is not null and locked_until <= now() then 1 else failed_attempts + 1 end,
         locked_until = case when (case when locked_until is not null and locked_until <= now() then 1 else failed_attempts + 1 end) >= $2
                             then now() + make_interval(mins => $3) else null end
       where id = $1 returning failed_attempts, locked_until`, [u.id, cfg.maxFailures, cfg.lockMinutes])
    const row = upd.rows[0]
    if (row.locked_until) {
      await writeAudit(db, actor, { ...entity, action: 'account_locked', reason: `${row.failed_attempts} failed attempts` }, ip)
      return { ok: false, status: 423, code: 'ACCOUNT_LOCKED', message: `Too many failed attempts. The account is locked for ${cfg.lockMinutes} minutes.` }
    }
    await writeAudit(db, actor, { ...entity, action: 'login_failed', reason: `wrong secret, attempt ${row.failed_attempts} of ${cfg.maxFailures}` }, ip)
    return BAD
  }

  if (u.status !== 'active') {
    await writeAudit(db, actor, { ...entity, action: 'login_denied_inactive' }, ip)
    return { ok: false, status: 403, code: 'ACCOUNT_INACTIVE', message: 'This account is deactivated. Contact the administrator.' }
  }
  await db.query('update app_users set failed_attempts = 0, locked_until = null, last_login_at = now() where id = $1', [u.id])
  await writeAudit(db, actor, { ...entity, action: 'login' }, ip)
  return { ok: true, user: toPublic(u) }
}

export const signSession = (cfg: Config, u: PublicUser) =>
  jwt.sign({ sub: u.id, kind: u.kind, role: u.role }, cfg.jwtSecret, { algorithm: 'HS256', expiresIn: `${cfg.sessionHours}h` })

export function readSession(cfg: Config, token: string | undefined): string | null {
  if (!token) return null
  try {
    const p = jwt.verify(token, cfg.jwtSecret, { algorithms: ['HS256'] }) as { sub?: unknown }
    return typeof p.sub === 'string' ? p.sub : null
  } catch { return null }
}

/** Looked up on every request, so deactivating an account ends its session straight away. */
export async function loadActiveUser(db: Db, id: string): Promise<PublicUser | null> {
  const r = await db.query<UserRow>("select * from app_users where id = $1 and status = 'active'", [id])
  return r.rows[0] ? toPublic(r.rows[0]) : null
}
