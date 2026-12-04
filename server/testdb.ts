import { PGlite } from '@electric-sql/pglite'
import type { Db } from './db'
import { migrate } from './migrate'

/** A real Postgres running inside the process (PGlite). Tests and local dev use it so no database server is needed. */
export async function memoryDb(): Promise<Db> {
  const pg = new PGlite()
  const db: Db = {
    async query(text, params) {
      const r = await pg.query(text, params as unknown[])
      return { rows: r.rows as never[], rowCount: r.affectedRows ?? r.rows.length }
    },
    async exec(sql) { await pg.exec(sql) },
  }
  await migrate(db)
  return db
}
