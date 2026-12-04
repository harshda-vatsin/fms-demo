import pg from 'pg'

/** The only database surface the API uses. Postgres in production, an in-process Postgres (PGlite) in tests and local dev. */
export interface Db {
  query<T = Record<string, any>>(text: string, params?: unknown[]): Promise<{ rows: T[]; rowCount: number }>
  /** Runs several statements at once (migrations). No parameters. */
  exec(sql: string): Promise<void>
  /** Runs `fn` in one transaction (commit on success, roll back if it throws). The `q` it receives is bound to that transaction. */
  tx<T>(fn: (q: Db) => Promise<T>): Promise<T>
}

/**
 * Connects through the Supabase pooler (transaction mode, port 6543), which suits short serverless invocations.
 * The pool is cached on globalThis so a warm function instance reuses its connections.
 * Note: TLS is on, but the certificate chain is not verified (rejectUnauthorized: false) because the pooler's CA is not bundled here.
 */
export function pgDb(connectionString: string): Db {
  const g = globalThis as unknown as { __sfplPool?: pg.Pool }
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(connectionString)
  g.__sfplPool ??= new pg.Pool({
    connectionString, max: 3, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 8_000,
    ssl: local ? undefined : { rejectUnauthorized: false },
  })
  const pool = g.__sfplPool
  const on = (c: { query: (t: string, p?: unknown[]) => Promise<pg.QueryResult> }): Omit<Db, 'tx'> => ({
    async query(text, params) { const r = await c.query(text, params as unknown[]); return { rows: r.rows, rowCount: r.rowCount ?? 0 } },
    async exec(sql) { await c.query(sql) },
  })
  return {
    ...on(pool),
    async tx(fn) {
      const c = await pool.connect()
      try {
        await c.query('begin')
        const out = await fn({ ...on(c), tx: () => { throw new Error('nested transactions are not supported') } })
        await c.query('commit')
        return out
      } catch (e) { await c.query('rollback').catch(() => undefined); throw e }
      finally { c.release() }
    },
  }
}
