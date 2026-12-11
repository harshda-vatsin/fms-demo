import { useEffect } from 'react'
import { Lock } from 'lucide-react'
import { useStore } from '../store'
import { routeAllowed, visibleNav } from '../domain/permissions'
import { Shell } from './Shell'
import { go, useRoute } from './router'
import { Dashboard } from './pages/Dashboard'
import { AttendancePage, TripsPage } from './pages/Operate'
import { ExpensesPage } from './pages/ExpensesPage'
import { FleetPage } from './pages/FleetPages'
import { InventoryPage, MaintenancePage, WorkshopPage } from './pages/PhaseC'
import { ApprovalsPage, AuditPage, SettingsPage } from './pages/Control'
import { IntegrationsPage, ReportsPage } from './pages/PhaseD'
import { CoveragePage, DemoPage } from './pages/DemoCoverage'
import { AiPage } from './pages/AiPage'
import { TripDetail } from './pages/TripDetail'

function Restricted({ route }: { route: string }) {
  const role = useStore(s => s.user.role)
  const first = visibleNav(role)[0]
  return (
    <div className="max-w-xl mx-auto mt-16 card p-8 text-center" role="alert" data-testid="restricted">
      <span className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-slate-100 text-slate-500"><Lock size={20} aria-hidden /></span>
      <h1 className="text-lg font-semibold text-slate-900">Access restricted</h1>
      <p className="text-slate-600 mt-1">The <b>{role}</b> role does not have access to <code className="text-xs bg-slate-100 px-1 rounded">{route}</code>. This is enforced by role, not hidden by styling.</p>
      {first && <button className="btn-primary mt-4" onClick={() => go(first.route)}>Go to {first.label}</button>}
    </div>
  )
}

export function App() {
  const route = useRoute()
  const role = useStore(s => s.user.role)
  useEffect(() => { if (!location.hash || location.hash === '#/') go('/dashboard') }, [])
  const base = '/' + route.split('/').filter(Boolean)[0]

  let page
  if (!routeAllowed(role, route)) page = <Restricted route={route} />
  else switch (base) {
    case '/dashboard': page = <Dashboard />; break
    case '/trips': { const tid = route.split('/').filter(Boolean)[1]; page = tid ? <TripDetail id={tid} /> : <TripsPage />; break }
    case '/attendance': page = <AttendancePage />; break
    case '/expenses': page = <ExpensesPage />; break
    case '/fleet': page = <FleetPage />; break
    case '/maintenance': page = <MaintenancePage />; break
    case '/workshop': page = <WorkshopPage />; break
    case '/inventory': page = <InventoryPage />; break
    case '/approvals': page = <ApprovalsPage />; break
    case '/reports': page = <ReportsPage />; break
    case '/ai': page = <AiPage />; break
    case '/audit': page = <AuditPage />; break
    case '/integrations': page = <IntegrationsPage />; break
    case '/settings': page = <SettingsPage />; break
    case '/demo': page = <DemoPage />; break
    case '/coverage': page = <CoveragePage />; break
    default: page = <Restricted route={route} />
  }
  return <Shell route={route}>{page}</Shell>
}
