import bcrypt from 'bcryptjs'
import { USERS } from '../src/domain/permissions'
import { seedDb } from '../src/domain/seed'
import type { Db } from './db'

export interface AccountDef {
  kind: 'office' | 'driver'; username: string; displayName: string; role: string
  branch?: string; vendorRef?: string; driverRef?: string
}

/**
 * The named test accounts: one office account per role (the six users the role switcher already shows) and one driver
 * account per seeded driver. Fictional people only. Passwords and PINs are NOT defined here; they come from the seeding step.
 */
export function accountDefs(): AccountDef[] {
  const office: AccountDef[] = USERS.map(u => ({
    kind: 'office', username: u.name.toLowerCase().replace(/[^a-z]+/g, '.'), displayName: u.name, role: u.role, branch: u.branch, vendorRef: u.vendorId,
  }))
  const drivers: AccountDef[] = seedDb('2027-03-15').drivers.map(d => ({
    kind: 'driver', username: d.empNo, displayName: d.name, role: 'driver', branch: d.branch, vendorRef: d.vendorId, driverRef: d.id,
  }))
  return [...office, ...drivers]
}

const UPSERT = `insert into app_users (kind, username, display_name, role, branch, vendor_ref, driver_ref, secret_hash)
  values ($1,$2,$3,$4,$5,$6,$7,$8)
  on conflict ((lower(username))) do update set display_name = excluded.display_name, role = excluded.role, branch = excluded.branch,
    vendor_ref = excluded.vendor_ref, driver_ref = excluded.driver_ref, secret_hash = excluded.secret_hash, failed_attempts = 0, locked_until = null`

/** Inserts or refreshes the accounts. `secretFor` returns the plain password / PIN for an account; only its bcrypt hash is stored. */
export async function insertAccounts(db: Db, defs: AccountDef[], secretFor: (a: AccountDef) => string, cost: number): Promise<void> {
  for (const a of defs)
    await db.query(UPSERT, [a.kind, a.username, a.displayName, a.role, a.branch ?? null, a.vendorRef ?? null, a.driverRef ?? null, bcrypt.hashSync(secretFor(a), cost)])
}
