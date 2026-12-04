import { PGlite } from '@electric-sql/pglite'
import type { Db } from './db'
import { migrate } from './migrate'

/** A real Postgres running inside the process (PGlite). Tests and local dev use it so no database server is needed. */
export async function memoryDb(): Promise<Db> {
  const pg = new PGlite()
  const wrap = (c: { query: PGlite['query']; exec: PGlite['exec'] }): Omit<Db, 'tx'> => ({
    async query(text, params) {
      const r = await c.query(text, params as unknown[])
      return { rows: r.rows as never[], rowCount: r.affectedRows ?? r.rows.length }
    },
    async exec(sql) { await c.exec(sql) },
  })
  const db: Db = {
    ...wrap(pg),
    tx: fn => pg.transaction(t => fn({ ...wrap(t as never), tx: () => { throw new Error('nested transactions are not supported') } })),
  }
  await migrate(db)
  return db
}
