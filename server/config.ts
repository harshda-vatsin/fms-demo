// Runtime configuration. Everything secret comes from environment variables, never from the repository.
export interface Config {
  jwtSecret: string
  /** Enables the demo-only endpoints (reset, date override). Leave off anywhere that is not a demo environment. */
  demoMode: boolean
  cookieSecure: boolean
  sessionHours: number
  maxFailures: number
  lockMinutes: number
  bcryptCost: number
  /** Vercel Hobby rejects request bodies over 4.5 MB and responses over 4.5 MB (non-streamed); stay safely below both. */
  maxBodyBytes: number
  maxResponseBytes: number
  /** Answer 504 ourselves before the platform's own function timeout (the build sets maxDuration to 30 s). */
  requestTimeoutMs: number
}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const jwtSecret = env.JWT_SECRET ?? ''
  if (jwtSecret.length < 32) throw new Error('JWT_SECRET must be set to a random value of at least 32 characters')
  const num = (v: string | undefined, d: number) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d }
  return {
    jwtSecret,
    demoMode: env.DEMO_MODE === '1',
    cookieSecure: env.COOKIE_SECURE !== '0',
    sessionHours: num(env.SESSION_HOURS, 8),
    maxFailures: num(env.MAX_FAILED_LOGINS, 5),
    lockMinutes: num(env.LOCK_MINUTES, 15),
    bcryptCost: num(env.BCRYPT_COST, 10),
    maxBodyBytes: Math.round(num(env.BODY_LIMIT_MB, 4) * 1024 * 1024),
    maxResponseBytes: num(env.MAX_RESPONSE_BYTES, 4_000_000),
    requestTimeoutMs: num(env.REQUEST_TIMEOUT_MS, 25_000),
  }
}
