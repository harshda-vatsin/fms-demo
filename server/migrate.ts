import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Db } from './db'

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'migrations')

/** Applies any migration files not yet recorded, in filename order. Used by tests, local dev and the seed script. */
export async function migrate(db: Db): Promise<string[]> {
  await db.exec('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())')
  const done = new Set((await db.query<{ name: string }>('select name from schema_migrations')).rows.map(r => r.name))
  const applied: string[] = []
  for (const f of readdirSync(DIR).filter(x => x.endsWith('.sql')).sort()) {
    if (done.has(f)) continue
    await db.exec(readFileSync(join(DIR, f), 'utf8'))
    await db.query('insert into schema_migrations (name) values ($1)', [f])
    applied.push(f)
  }
  return applied
}
