import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { useStore } from '../store'
import type { AuditEntry, Role } from '../domain/types'
import { api, ApiError, type SessionUser } from '../lib/api'
import { startSync, stopSync } from '../lib/remote'
import { USERS } from '../domain/permissions'
import { Badge } from './components/ui'

interface Hosted { user: SessionUser; signOut(): void }
const Ctx = createContext<Hosted | null>(null)
/** The signed-in office user in the hosted build; null in the offline file build. */
export const useHosted = () => useContext(Ctx)

interface Me { user: SessionUser; today: string; demoDate: string | null }

/** Hosted build only: requires an office sign-in before the app renders, and keeps the demo date in step with the server's. */
export function HostedGate({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<'loading' | 'anon' | 'in' | 'down'>('loading')
  const [user, setUser] = useState<SessionUser | null>(null)

  const accept = useCallback(async (r: Me) => {
    // the screen opens as the signed-in user's own role; every module's data then comes from the server
    useStore.setState({ user: USERS.find(u => u.role === (r.user.role as Role)) ?? USERS[0] })
    await startSync(r.user)
    setUser(r.user); setPhase('in')
  }, [])
  const check = useCallback(async () => {
    try { await accept(await api<Me>('GET', '/api/auth/me')) }
    catch (e) { setPhase(e instanceof ApiError && e.status === 401 ? 'anon' : 'down') }
  }, [accept])
  useEffect(() => { void check() }, [check])

  const signOut = () => { stopSync(); void api('POST', '/api/auth/logout', { kind: 'office' }).finally(() => { setUser(null); setPhase('anon') }) }

  if (phase === 'loading') return <div className="h-full grid place-items-center text-slate-500" data-testid="hosted-loading">Connecting to the server…</div>
  if (phase === 'down') return (
    <div className="h-full grid place-items-center p-6"><div className="card p-6 max-w-md text-center space-y-3" data-testid="hosted-down">
      <div className="font-semibold text-slate-900">The server did not respond</div>
      <p className="text-sm text-slate-600">The hosted database may be waking up. Wait a few seconds and try again.</p>
      <button className="btn-primary" onClick={() => { setPhase('loading'); void check() }}>Try again</button>
    </div></div>)
  if (phase === 'anon' || !user) return <LoginScreen onSignedIn={accept} />
  return <Ctx.Provider value={{ user, signOut }}>{children}</Ctx.Provider>
}

function LoginScreen({ onSignedIn }: { onSignedIn: (r: Me) => Promise<void> }) {
  const [username, setUsername] = useState(''), [password, setPassword] = useState('')
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true); setErr('')
    try {
      await api('POST', '/api/auth/login', { username, password })
      await onSignedIn(await api<Me>('GET', '/api/auth/me'))
    } catch (e) { setErr(e instanceof Error ? e.message : 'Sign-in failed'); setPassword('') }
    finally { setBusy(false) }
  }
  return (
    <div className="h-full grid place-items-center bg-slate-50 p-6">
      <form className="card p-6 w-full max-w-sm space-y-3" onSubmit={e => { e.preventDefault(); void submit() }} data-testid="login-form">
        <div><div className="font-bold text-lg text-brand-900">SFPL <span className="font-light">TMS</span></div>
          <div className="text-xs text-slate-500">Transport &amp; Fleet Management · hosted demo · fictional data</div></div>
        <div><label className="label" htmlFor="lu">Username</label><input id="lu" className="input" autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} data-testid="login-user" /></div>
        <div><label className="label" htmlFor="lp">Password</label><input id="lp" className="input" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} data-testid="login-pass" /></div>
        {err && <div className="text-xs rounded px-2 py-1 bg-red-50 text-red-700" role="alert" data-testid="login-error">{err}</div>}
        <button className="btn-primary w-full" disabled={busy || !username || !password} data-testid="login-submit">{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="text-[11px] text-slate-500">Drivers sign in on the phone app inside, with their ID and PIN.</p>
      </form>
    </div>
  )
}

/** Header chip: who is signed in on the server, and sign out. Renders nothing in the offline build. */
export function HostedBar() {
  const h = useHosted()
  if (!h) return null
  return (
    <span className="flex items-center gap-2" data-testid="hosted-bar">
      <Badge tone="green" title="Every module's data is stored in the database. The screen shows a copy, and every change is checked and saved by the server.">Hosted · server data</Badge>
      <span className="text-white/80 text-xs" data-testid="signed-in-as">{h.user.name} ({h.user.username})</span>
      <button className="btn bg-white/10 border-white/25 text-white hover:bg-white/20 btn-sm" data-testid="signout-btn" onClick={h.signOut}>Sign out</button>
    </span>
  )
}

/** Server-side audit entries (sign-ins, lockouts, demo controls). Shown on the Audit page in the hosted build. */
export function ServerAuditPanel() {
  const [rows, setRows] = useState<AuditEntry[] | null>(null), [err, setErr] = useState('')
  useEffect(() => {
    api<{ entries: AuditEntry[] }>('GET', '/api/audit?limit=100').then(r => setRows(r.entries), e => setErr(e instanceof Error ? e.message : 'Could not load'))
  }, [])
  return (
    <div className="card p-3 mb-4" data-testid="server-audit">
      <div className="font-semibold text-sm mb-1">Server audit log <span className="font-normal text-slate-500">· sign-ins, lockouts and demo controls, stored in the database (append-only)</span></div>
      {err && <div className="text-xs text-red-700">{err}</div>}
      {rows && !rows.length && <div className="text-xs text-slate-500">No server entries yet.</div>}
      {rows && rows.length > 0 && (
        <div className="max-h-56 overflow-auto"><table className="w-full text-xs"><thead><tr className="text-left text-slate-500"><th className="py-1 pr-2">When</th><th className="pr-2">Who</th><th className="pr-2">Action</th><th>Detail</th></tr></thead>
          <tbody>{rows.map(r => <tr key={r.id} className="border-t border-slate-100" data-testid="server-audit-row"><td className="py-1 pr-2 whitespace-nowrap">{new Date(r.ts).toLocaleString()}</td><td className="pr-2">{r.user}</td><td className="pr-2 font-mono">{r.action}</td><td>{[r.field, r.oldValue && `${r.oldValue} →`, r.newValue, r.reason].filter(Boolean).join(' ')}</td></tr>)}</tbody></table></div>)}
    </div>
  )
}
