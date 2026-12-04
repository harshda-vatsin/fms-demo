import pg from 'pg'

/** The only database surface the API uses. Postgres in production, an in-process Postgres (PGlite) in tests and local dev. */
export interface Db {
  query<T = Record<string, any>>(text: string, params?: unknown[]): Promise<{ rows: T[]; rowCount: number }>
  /** Runs several statements at once (migrations). No parameters. */
  exec(sql: string): Promise<void>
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
  return {
    async query(text, params) { const r = await pool.query(text, params as unknown[]); return { rows: r.rows, rowCount: r.rowCount ?? 0 } },
    async exec(sql) { await pool.query(sql) },
  }
}
