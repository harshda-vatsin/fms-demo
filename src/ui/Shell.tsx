import type { ReactNode } from 'react'
import { useStore } from '../store'
import { ROLE_LABEL, USERS, visibleNav } from '../domain/permissions'
import { fmtDate, today } from '../lib/clock'
import { Badge, Toasts } from './components/ui'
import { PhoneFrame } from './PhoneFrame'
import { HostedBar, useHosted } from './hosted'
import { go } from './router'
import type { Role } from '../domain/types'

const GROUPS = ['Operate', 'Fleet & Workshop', 'Control', 'Platform', 'Demo'] as const

export function Shell({ route, children }: { route: string; children: ReactNode }) {
  const user = useStore(s => s.user), setRole = useStore(s => s.setRole), reset = useStore(s => s.reset)
  const hosted = useHosted()
  const locked = !!hosted && hosted.user.role !== 'admin'   // hosted: only an administrator account can view as another role
  const demoDate = useStore(s => s.settings.demoDate), phoneOpen = useStore(s => s.phoneOpen), togglePhone = useStore(s => s.togglePhone)
  const nav = visibleNav(user.role)
  const base = '/' + route.split('/').filter(Boolean)[0]

  return (
    <div className="h-full flex flex-col">
      <header className="h-12 shrink-0 bg-brand-900 text-white flex items-center justify-between px-4 gap-4">
        <div className="flex items-center gap-3">
          <div className="font-bold tracking-wide">SFPL <span className="font-light">TMS</span></div>
          <span className="text-[11px] bg-white/15 rounded px-1.5 py-0.5">Transport &amp; Fleet Management · Demo</span>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <span className="hidden md:flex items-center gap-1.5" data-testid="today-label">
            {fmtDate(today())} {demoDate && <Badge tone="amber" title="Demo date override is active">DEMO DATE</Badge>}
          </span>
          <label className="flex items-center gap-1.5">
            <span className="text-white/70 text-xs hidden sm:inline">Viewing as</span>
            <select data-testid="role-switch" className="bg-white/10 border border-white/25 rounded px-2 py-1 text-sm text-white" value={user.role} disabled={locked} title={locked ? `Signed in as ${hosted?.user.name}. Only an administrator account can view as another role.` : undefined} onChange={e => setRole(e.target.value as Role)}>
              {USERS.map(u => <option key={u.role} value={u.role} className="text-slate-900">{ROLE_LABEL[u.role]}</option>)}
            </select>
          </label>
          <span className="hidden lg:block text-white/80 text-xs" data-testid="user-name">{user.name}</span>
          <HostedBar />
          {!phoneOpen && <button className="btn bg-white/10 border-white/25 text-white hover:bg-white/20 btn-sm hidden xl:inline-flex" onClick={() => togglePhone(true)}>Show driver app</button>}
          <button className="btn bg-white/10 border-white/25 text-white hover:bg-white/20 btn-sm" data-testid="reset-btn" onClick={() => reset()}>Reset demo data</button>
        </div>
      </header>
      <div className="shrink-0 bg-amber-100 border-b border-amber-300 text-amber-900 text-[11px] px-4 py-0.5 flex items-center gap-2" data-testid="sim-marker" role="note"><b>Demo data · simulated systems</b><span className="hidden md:inline">ERP, GPS, FASTag, fuel card, OCR and AI are simulated. Nothing here is connected to a real system.</span></div>
      <div className="flex-1 flex min-h-0">
        <nav className="w-56 shrink-0 bg-white border-r border-slate-200 overflow-y-auto py-2" aria-label="Main">
          {GROUPS.map(g => {
            const items = nav.filter(n => n.group === g)
            if (!items.length) return null
            return (
              <div key={g} className="mb-2">
                <div className="px-4 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">{g}</div>
                {items.map(n => (
                  <a key={n.id} href={`#${n.route}`} data-testid={`nav-${n.id}`} onClick={e => { e.preventDefault(); go(n.route) }}
                    className={`block px-4 py-1.5 text-sm border-l-2 ${base === n.route ? 'border-brand-600 bg-brand-50 text-brand-700 font-medium' : 'border-transparent text-slate-600 hover:bg-slate-50'}`}>
                    {n.label}
                  </a>
                ))}
              </div>
            )
          })}
        </nav>
        <main className="flex-1 min-w-0 overflow-y-auto p-5" data-testid="main">{children}</main>
        {phoneOpen && <PhoneFrame />}
      </div>
      <Toasts />
    </div>
  )
}
