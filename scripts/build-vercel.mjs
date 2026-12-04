// Builds the hosted app in Vercel's Build Output format: the web app as static files plus ONE serverless function for the API.
// Run by Vercel (see vercel.json) and locally with `npm run build:vercel`.
import { build } from 'esbuild'
import { execSync } from 'node:child_process'
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'

const out = '.vercel/output'
rmSync(out, { recursive: true, force: true })

// 1. The web app, in hosted mode (login screen, talks to /api).
execSync('npx vite build', { stdio: 'inherit', env: { ...process.env, VITE_HOSTED: '1' } })
mkdirSync(`${out}/static`, { recursive: true })
cpSync('dist', `${out}/static`, { recursive: true })

// 2. The API: Express bundled into a single CommonJS file so no module-resolution surprises at runtime.
const fn = `${out}/functions/api.func`
mkdirSync(fn, { recursive: true })
await build({
  entryPoints: ['server/vercel-entry.ts'], bundle: true, platform: 'node', target: 'node22', format: 'cjs',
  outfile: `${fn}/index.cjs`, external: ['pg-native'], logLevel: 'info',
  footer: { js: 'module.exports = module.exports.default || module.exports;' },
})
writeFileSync(`${fn}/.vc-config.json`, JSON.stringify({ runtime: 'nodejs22.x', handler: 'index.cjs', launcherType: 'Nodejs', maxDuration: 30 }, null, 2))

// 3. Routing and the daily keep-alive (Hobby allows cron at most once a day; precision is about +/- 1 hour).
writeFileSync(`${out}/config.json`, JSON.stringify({
  version: 3,
  routes: [{ src: '/api/(.*)', dest: '/api?__p=$1' }, { handle: 'filesystem' }],
  crons: [{ path: '/api/health', schedule: '0 3 * * *' }],
}, null, 2))
console.log('Vercel output written to', out)
