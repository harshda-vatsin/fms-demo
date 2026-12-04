// Pre-demo warm-up. Run it 10 minutes before the meeting:  BASE_URL=https://<your-app>.vercel.app npm run warmup
// Wakes the function (cold start), touches the database, and optionally proves a login works end to end.
//   WARMUP_USER / WARMUP_PASSWORD   an office account from .seed/credentials.local.txt (optional)
const base = (process.env.BASE_URL || process.argv[2] || '').replace(/\/$/, '')
if (!base) { console.error('Usage: BASE_URL=https://your-app.vercel.app npm run warmup'); process.exit(1) }

const timed = async (label, fn) => { const t = Date.now(); const r = await fn(); console.log(`${label.padEnd(34)} ${String(Date.now() - t).padStart(5)} ms  ${r}`); return r }
let failed = false

for (let i = 1; i <= 3; i++) {
  await timed(`GET /api/health (${i === 1 ? 'cold' : 'warm'} ${i})`, async () => {
    try {
      const r = await fetch(`${base}/api/health`); const j = await r.json().catch(() => ({}))
      if (!r.ok || !j.ok) { failed = true; return `FAILED (HTTP ${r.status}, db: ${j.db ?? 'unknown'})` }
      return `ok (database query ${j.ms} ms)`
    } catch (e) { failed = true; return `FAILED (${e.message})` }
  })
}

if (process.env.WARMUP_USER && process.env.WARMUP_PASSWORD) {
  await timed('POST /api/auth/login', async () => {
    const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'sfpl' }, body: JSON.stringify({ username: process.env.WARMUP_USER, password: process.env.WARMUP_PASSWORD }) })
    if (!r.ok) { failed = true; return `FAILED (HTTP ${r.status})` }
    return 'ok'
  })
}

console.log(failed
  ? '\nNOT READY. If the database is down, open the Supabase dashboard and check the project is Active (a free project pauses after a week of inactivity).'
  : '\nReady. Still check in the Supabase dashboard that the project shows Active before you start.')
process.exit(failed ? 1 : 0)
