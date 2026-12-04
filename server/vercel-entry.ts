import type { IncomingMessage, ServerResponse } from 'node:http'
import { createApp } from './app'
import { loadConfig } from './config'
import { pgDb } from './db'

// One serverless function serves the whole API (Hobby allows 12 per deployment; this uses 1).
let app: ReturnType<typeof createApp> | undefined
const getApp = () => (app ??= createApp(pgDb(process.env.DATABASE_URL ?? ''), loadConfig()))

export default function handler(req: IncomingMessage, res: ServerResponse) {
  // The Build Output route rewrites /api/* to /api?__p=*; put the original path back so Express can route it.
  const u = new URL(req.url ?? '/', 'http://local')
  const p = u.searchParams.get('__p')
  if (p !== null) { u.searchParams.delete('__p'); req.url = `/api/${p}${u.search}` }
  try {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set')
    return getApp()(req, res)
  } catch (e) {
    console.error('startup failed:', (e as Error).message)
    res.statusCode = 503
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ error: { code: 'NOT_CONFIGURED', message: 'The server is not configured' } }))
  }
}
