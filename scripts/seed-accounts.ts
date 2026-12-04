// Creates the named test accounts. Run: DEMO_DRIVER_PIN=<4-8 digits> npm run seed [-- --db]
//   default : writes .seed/seed-accounts.sql (bcrypt hashes only) and .seed/credentials.local.txt (plain passwords, git-ignored)
//   --db    : inserts straight into the database named by DATABASE_URL, and still writes the credentials file
// Passwords are random per office account. The driver PIN is chosen by you (one PIN for all demo drivers).
import bcrypt from 'bcryptjs'
import { randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { accountDefs, insertAccounts } from '../server/accounts'
import { pgDb } from '../server/db'
import { migrate } from '../server/migrate'

const pin = process.env.DEMO_DRIVER_PIN ?? ''
if (!/^\d{4,8}$/.test(pin)) { console.error('Set DEMO_DRIVER_PIN to 4-8 digits, e.g. DEMO_DRIVER_PIN=482913 npm run seed'); process.exit(1) }

const defs = accountDefs()
const secrets = new Map(defs.map(a => [a.username, a.kind === 'driver' ? pin : randomBytes(12).toString('base64url')]))
const secretFor = (a: { username: string }) => secrets.get(a.username)!
const COST = 10

mkdirSync('.seed', { recursive: true })
const lit = (s?: string) => (s == null ? 'null' : `'${s.replace(/'/g, "''")}'`)
const rows = defs.map(a => `(${lit(a.kind)},${lit(a.username)},${lit(a.displayName)},${lit(a.role)},${lit(a.branch)},${lit(a.vendorRef)},${lit(a.driverRef)},${lit(bcrypt.hashSync(secretFor(a), COST))})`)
writeFileSync('.seed/seed-accounts.sql',
  `insert into app_users (kind, username, display_name, role, branch, vendor_ref, driver_ref, secret_hash) values\n${rows.join(',\n')}\n` +
  `on conflict ((lower(username))) do update set display_name = excluded.display_name, role = excluded.role, branch = excluded.branch, vendor_ref = excluded.vendor_ref, driver_ref = excluded.driver_ref, secret_hash = excluded.secret_hash, failed_attempts = 0, locked_until = null;\n`)

const office = defs.filter(a => a.kind === 'office')
writeFileSync('.seed/credentials.local.txt',
  ['SFPL TMS hosted demo: test accounts (fictional people). Keep this file private; it is git-ignored.', '',
    'OFFICE (sign in with username + password):', ...office.map(a => `  ${a.role.padEnd(10)} ${a.username.padEnd(18)} ${secretFor(a)}   (${a.displayName})`), '',
    `DRIVERS (sign in on the phone with ID + PIN ${pin}):`, ...defs.filter(a => a.kind === 'driver').map(a => `  ${a.username.padEnd(10)} ${a.displayName}`), ''].join('\n'))
console.log(`Wrote .seed/seed-accounts.sql and .seed/credentials.local.txt (${defs.length} accounts)`)

if (process.argv.includes('--db')) {
  if (!process.env.DATABASE_URL) { console.error('--db needs DATABASE_URL'); process.exit(1) }
  const db = pgDb(process.env.DATABASE_URL)
  await migrate(db)
  await insertAccounts(db, defs, secretFor, COST)
  console.log('Accounts written to the database.')
  process.exit(0)
}
