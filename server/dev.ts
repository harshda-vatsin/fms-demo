// Local API for development: `npm run dev:api`. Uses an in-process Postgres seeded with throwaway accounts,
// or a real database if DATABASE_URL is set. The Vite dev server proxies /api to this port.
import { accountDefs, insertAccounts } from './accounts'
import { createApp } from './app'
import { loadConfig } from './config'
import { pgDb, type Db } from './db'
import { migrate } from './migrate'
import { memoryDb } from './testdb'

const PASSWORD = process.env.DEV_PASSWORD ?? 'dev-password', PIN = process.env.DEV_PIN ?? '1234'
const cfg = loadConfig({
  JWT_SECRET: process.env.JWT_SECRET ?? 'dev-only-secret-dev-only-secret-0123456789',
  DEMO_MODE: '1', COOKIE_SECURE: '0', BCRYPT_COST: '4',
})

async function main() {
  let db: Db
  if (process.env.DATABASE_URL) { db = pgDb(process.env.DATABASE_URL); await migrate(db) }
  else {
    db = await memoryDb()
    await insertAccounts(db, accountDefs(), a => (a.kind === 'driver' ? PIN : PASSWORD), 4)
    console.log(`In-memory database seeded. Office password: ${PASSWORD} | driver PIN: ${PIN}`)
    console.log('Office logins:', accountDefs().filter(a => a.kind === 'office').map(a => a.username).join(', '))
  }
  const port = Number(process.env.PORT ?? 8787)
  createApp(db, cfg).listen(port, () => console.log(`API on http://localhost:${port}`))
}
main().catch(e => { console.error(e); process.exit(1) })
