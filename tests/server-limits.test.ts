import express from 'express'
import request from 'supertest'
import { beforeAll, describe, expect, it } from 'vitest'
import { createApp, limitGuards } from '../server/app'
import { loadConfig } from '../server/config'
import type { Db } from '../server/db'
import { memoryDb } from '../server/testdb'

// Vercel Hobby: request and response bodies are capped at 4.5 MB and a function has a time limit.
// These guards make the app fail with a clear JSON error (and a log line) instead of a confusing platform failure.
const env = { JWT_SECRET: 'test-secret-test-secret-test-secret-0123', COOKIE_SECURE: '0', BCRYPT_COST: '4' }

describe('hosting limits', () => {
  let db: Db
  beforeAll(async () => { db = await memoryDb() }, 60000)

  it('defaults stay safely below the 4.5 MB platform caps', () => {
    const cfg = loadConfig(env)
    expect(cfg.maxBodyBytes).toBe(4 * 1024 * 1024)
    expect(cfg.maxBodyBytes).toBeLessThan(4.5 * 1024 * 1024)
    expect(cfg.maxResponseBytes).toBeLessThan(4.5 * 1024 * 1024)
    expect(cfg.requestTimeoutMs).toBeLessThan(30_000)                 // under the maxDuration the build sets (30 s)
  })

  it('refuses a request body over the limit with a clear 413', async () => {
    const app = createApp(db, loadConfig(env))
    const big = 'x'.repeat(4.3 * 1024 * 1024)
    const res = await request(app).post('/api/auth/login').set('X-Requested-With', 'sfpl').send({ username: 'a', password: big })
    expect(res.status).toBe(413)
    expect(res.body.error).toMatchObject({ code: 'PAYLOAD_TOO_LARGE' })
    // a body just under the limit is still read normally (it fails on credentials, not on size)
    const ok = await request(app).post('/api/auth/login').set('X-Requested-With', 'sfpl').send({ username: 'a', password: 'x'.repeat(1000) })
    expect(ok.status).toBe(400)
  })

  it('the body limit is configurable through the environment', async () => {
    const app = createApp(db, loadConfig({ ...env, BODY_LIMIT_MB: '0.01' }))
    const res = await request(app).post('/api/auth/login').set('X-Requested-With', 'sfpl').send({ username: 'a', password: 'x'.repeat(20_000) })
    expect(res.status).toBe(413)
  })

  it('replaces an oversized response with a clear error instead of sending it', async () => {
    const app = express()
    app.use(limitGuards({ maxResponseBytes: 1000, requestTimeoutMs: 5000 }))
    app.get('/big', (_req, res) => { res.json({ rows: 'y'.repeat(5000) }) })
    app.get('/small', (_req, res) => { res.json({ ok: true }) })
    const big = await request(app).get('/big')
    expect(big.status).toBe(500); expect(big.body.error.code).toBe('RESPONSE_TOO_LARGE')
    expect((await request(app).get('/small')).body).toEqual({ ok: true })
  })

  it('answers 504 itself when a request runs past the time limit', async () => {
    const app = express()
    app.use(limitGuards({ maxResponseBytes: 1_000_000, requestTimeoutMs: 80 }))
    app.get('/slow', (_req, res) => { setTimeout(() => { if (!res.headersSent) res.json({ late: true }) }, 400) })
    const res = await request(app).get('/slow')
    expect(res.status).toBe(504); expect(res.body.error.code).toBe('TIMEOUT')
  })
})
