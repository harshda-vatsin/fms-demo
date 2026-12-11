import { useEffect, useState, type ReactNode } from 'react'
import {
  ArrowUpRight, CalendarCheck, CalendarDays, ChartColumn, ClipboardList, Inbox, LayoutDashboard, ListChecks, Menu, Package, PanelLeftClose, PanelLeftOpen,
  Plug, Presentation, ReceiptIndianRupee, RefreshCw, Route, ScrollText, Settings, Smartphone, Sparkles, Truck, Wrench, X, type LucideIcon,
} from 'lucide-react'
import { useScopedDb, useStore } from '../store'
import { canRead, ROLE_LABEL, routeAllowed, USERS, visibleNav } from '../domain/permissions'
import { fmtDate, today } from '../lib/clock'
import { Badge, Toasts } from './components/ui'
import { SideTruck } from './components/art'
import { GlobalSearch } from './components/GlobalSearch'
import { PhoneFrame } from './PhoneFrame'
import { HostedBar, useHosted } from './hosted'
import { go } from './router'
import type { Role } from '../domain/types'

const GROUPS = ['Operate', 'Fleet & Workshop', 'Control', 'Platform', 'Demo'] as const
const ICONS: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard, trips: Route, attendance: CalendarCheck, expenses: ReceiptIndianRupee,
  fleet: Truck, maintenance: Wrench, workshop: ClipboardList, inventory: Package,
  approvals: Inbox, reports: ChartColumn, ai: Sparkles, audit: ScrollText,
  integrations: Plug, settings: Settings, demo: Presentation, coverage: ListChecks,
}
const COLLAPSE_KEY = 'sfpl.sidebar.collapsed'
// storage can be unavailable (private mode, some file:// setups); the sidebar then just starts expanded
const readCollapsed = () => { try { return localStorage.getItem(COLLAPSE_KEY) === '1' } catch { return false } }
const CHIP = 'btn-secondary !h-10 !rounded-xl !shadow-none'

/** Sidebar summary: how many trips are on the road, from the data this role holds. Hidden on short screens and in the collapsed rail. */
function FleetCard({ collapsed }: { collapsed: boolean }) {
  const db = useScopedDb(), role = useStore(s => s.user.role)
  if (!routeAllowed(role, '/fleet') || !canRead(role, 'trips')) return null
  const running = db.trips.filter(t => t.status === 'started' || t.status === 'in_transit').length
  return (
    // always on screen; on short windows the padding tightens and the menu above it scrolls
    <div className={`mx-3 my-2 shrink-0 rounded-2xl bg-gradient-to-br from-amber-300 to-amber-400 p-2.5 text-amber-950 [@media(min-height:780px)]:p-3.5 ${collapsed ? 'lg:hidden' : ''}`} data-testid="fleet-card">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-semibold">Your fleet status</div>
          <div className="mt-1 inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-white/40 px-2 py-0.5 text-[11px] font-medium"><span aria-hidden className="h-1.5 w-1.5 rounded-full bg-amber-700" />{running} on the road</div>
        </div>
        <SideTruck className="h-10 w-[70px] shrink-0" />
      </div>
      <button className="mt-2 flex h-8 w-full items-center justify-center gap-1 rounded-lg bg-white/90 text-xs font-semibold hover:bg-white [@media(min-height:780px)]:mt-3" onClick={() => go('/fleet')}>View fleet<ArrowUpRight size={13} aria-hidden /></button>
    </div>
  )
}

export function Shell({ route, children }: { route: string; children: ReactNode }) {
  const user = useStore(s => s.user), setRole = useStore(s => s.setRole), reset = useStore(s => s.reset)
  const hosted = useHosted()
  const locked = !!hosted && hosted.user.role !== 'admin'   // hosted: only an administrator account can view as another role
  const demoDate = useStore(s => s.settings.demoDate), phoneOpen = useStore(s => s.phoneOpen), togglePhone = useStore(s => s.togglePhone)
  const nav = visibleNav(user.role)
  const base = '/' + route.split('/').filter(Boolean)[0]
  const [collapsed, setCollapsed] = useState(readCollapsed)   // desktop rail
  const [menuOpen, setMenuOpen] = useState(false)             // small screens: off-canvas menu
  useEffect(() => { setMenuOpen(false) }, [route])
  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menuOpen])
  const toggleCollapsed = () => setCollapsed(c => { try { localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1') } catch { /* not persisted */ } return !c })
  const rail = collapsed ? 'lg:hidden' : ''   // text that disappears when the desktop sidebar is collapsed
  const initials = user.name.split(' ').map(w => w[0]).slice(0, 2).join('')

  return (
    <div className="h-full flex min-w-0">
      {menuOpen && <div className="fixed inset-0 z-30 bg-brand-950/40 lg:hidden" onClick={() => setMenuOpen(false)} aria-hidden />}

      <aside className={`fixed inset-y-0 left-0 z-40 flex w-[272px] shrink-0 flex-col border-r border-slate-200/80 bg-sidebar text-slate-700 transition-[transform,width,visibility] duration-200 lg:static lg:visible lg:translate-x-0 ${menuOpen ? 'visible translate-x-0' : 'invisible -translate-x-full'} ${collapsed ? 'lg:w-[68px]' : 'lg:w-[272px]'}`}>
        <div className={`flex h-[72px] shrink-0 items-center gap-3 border-b border-slate-200/80 px-4 ${collapsed ? 'lg:justify-center lg:px-0' : ''}`}>
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-amber-300 to-amber-400 text-amber-950"><Truck size={20} aria-hidden /></span>
          <div className={`min-w-0 leading-tight ${rail}`}>
            <div className="text-base font-semibold tracking-tight text-brand-950">Track<span className="font-normal">line</span></div>
            <div className="truncate text-[11px] text-slate-500">Transport &amp; Fleet Management</div>
          </div>
          <button className="ml-auto text-slate-400 hover:text-slate-700 lg:hidden" onClick={() => setMenuOpen(false)} aria-label="Close menu"><X size={18} aria-hidden /></button>
        </div>

        <nav className="sidebar-scroll flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-3 py-2.5" aria-label="Main">
          {GROUPS.map(g => {
            const items = nav.filter(n => n.group === g)
            if (!items.length) return null
            return (
              <div key={g} className="mb-2.5 last:mb-0 [@media(max-height:850px)]:mb-1.5">
                <div className={`px-3 pb-1 text-[11.5px] font-semibold uppercase tracking-[0.12em] text-slate-400 ${rail}`}>{g}</div>
                {collapsed && <div className="mx-2 mb-1.5 hidden border-t border-slate-200 lg:block" aria-hidden />}
                <div className="space-y-px">
                  {items.map(n => {
                    const Icon = ICONS[n.id], active = base === n.route
                    return (
                      <a key={n.id} href={`#${n.route}`} data-testid={`nav-${n.id}`} title={collapsed ? n.label : undefined} aria-label={n.label} aria-current={active ? 'page' : undefined}
                        onClick={e => { e.preventDefault(); setMenuOpen(false); go(n.route) }}
                        className={`relative flex h-9 [@media(max-height:850px)]:h-8 items-center gap-3 rounded-lg px-3 text-[15px] transition-colors ${collapsed ? 'lg:justify-center lg:px-0' : ''} ${active ? 'bg-indigo-100/70 font-semibold text-indigo-700' : 'text-slate-700 hover:bg-slate-900/[0.04]'}`}>
                        {active && <span aria-hidden className="absolute -left-3 top-1 bottom-1 w-[3px] rounded-r-full bg-indigo-600" />}
                        {Icon && <Icon size={18}strokeWidth={1.8} aria-hidden className={`shrink-0 ${active ? 'text-indigo-600' : 'text-slate-500'}`} />}
                        <span className={`truncate ${rail}`}>{n.label}</span>
                      </a>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </nav>

        <FleetCard collapsed={collapsed} />

        <button className={`hidden h-10 shrink-0 items-center gap-3 border-t border-slate-200/80 px-6 text-xs text-slate-500 hover:text-slate-900 lg:flex ${collapsed ? 'justify-center !px-0' : ''}`}
          onClick={toggleCollapsed} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed} data-testid="sidebar-toggle">
          {collapsed ? <PanelLeftOpen size={16} aria-hidden /> : <><PanelLeftClose size={16} aria-hidden />Collapse</>}
        </button>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="h-[72px] shrink-0 border-b border-slate-200/80 bg-white flex items-center gap-2 px-3 sm:px-5 sm:gap-3">
          <button className="btn-ghost !px-2 lg:hidden" onClick={() => setMenuOpen(true)} aria-label="Open menu" aria-expanded={menuOpen} data-testid="menu-btn"><Menu size={18} aria-hidden /></button>
          <GlobalSearch />

          <div className="ml-auto flex min-w-0 items-center gap-2 sm:gap-3">
            {demoDate && <span className="hidden lg:flex h-10 items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 px-3 text-[13px] font-medium text-slate-700" data-testid="today-label">
              <CalendarDays size={15} aria-hidden className="text-slate-500" />
              {fmtDate(today())} <Badge tone="amber" title="Demo date override is active">DEMO DATE</Badge>
            </span>}
            <button className={CHIP} data-testid="reset-btn" onClick={() => reset()} title="Reset demo data"><RefreshCw size={15} aria-hidden /><span className="sr-only 2xl:not-sr-only">Reset demo data</span></button>
            <button className={`${CHIP} !hidden xl:!inline-flex`} data-testid="driver-toggle" onClick={() => togglePhone(!phoneOpen)} aria-pressed={phoneOpen} title={phoneOpen ? 'Hide driver app' : 'Show driver app'}>
              <Smartphone size={15} aria-hidden /><span className="sr-only 2xl:not-sr-only">{phoneOpen ? 'Hide driver app' : 'Show driver app'}</span>
            </button>
            <label className="flex h-10 min-w-0 items-center gap-1 rounded-xl border border-slate-200 pl-3 pr-1.5 focus-within:border-brand-500">
              <span className="hidden xl:inline text-[13px] text-slate-500 whitespace-nowrap">Viewing as:</span>
              <select data-testid="role-switch" className="min-w-0 max-w-[170px] cursor-pointer bg-transparent text-[13px] font-medium text-slate-800 focus:outline-none disabled:cursor-default" value={user.role} disabled={locked} title={locked ? `Signed in as ${hosted?.user.name}. Only an administrator account can view as another role.` : undefined} onChange={e => setRole(e.target.value as Role)}>
                {USERS.map(u => <option key={u.role} value={u.role}>{ROLE_LABEL[u.role]}</option>)}
              </select>
            </label>
            <span className="hidden sm:block h-7 w-px bg-slate-200" aria-hidden />
            <span className="hidden sm:grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600" aria-hidden title={user.name}>{initials}</span>
            <span className="hidden xl:block whitespace-nowrap text-[13px] font-medium text-slate-800" data-testid="user-name">{user.name}</span>
            {hosted && <span className="h-7 w-px bg-slate-200" aria-hidden />}
            <HostedBar />
          </div>
        </header>
        <div className="flex-1 flex min-h-0">
          <main className="flex-1 min-w-0 overflow-y-auto p-4 sm:p-6" data-testid="main">{children}</main>
          {phoneOpen && <PhoneFrame />}
        </div>
      </div>
      <Toasts />
    </div>
  )
}
