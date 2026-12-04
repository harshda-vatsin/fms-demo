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
  }
}
