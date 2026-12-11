import {
  AlertTriangle, Archive, CheckCircle2, Circle, ClipboardList, Clock, FileWarning, History, IndianRupee, Package, Route, ScrollText,
  Sparkles, Truck, UserCheck, UserX, Users, Wrench, XCircle, type LucideIcon,
} from 'lucide-react'
import { useScopedDb, useStore } from '../../store'
import { canRead, READ_PERMS } from '../../domain/permissions'
import { docState, stockOf } from '../../domain/rules'
import { addDays, today } from '../../lib/clock'
import { StatCard, type Accent } from './StatCard'
import { useRoute } from '../router'

type Row = [label: string, value: string | number, note: string, icon: LucideIcon, accent: Accent]
type Key = keyof typeof READ_PERMS

/**
 * The summary row under a module's title, counted from the data the current role holds.
 * A role that may not read a module's data gets no cards, never a misleading 0.
 */
export function PageStats() {
  const route = useRoute()
  const db = useScopedDb(), role = useStore(s => s.user.role), warnDays = useStore(s => s.settings.docWarnDays)
  const T = today()
  const may = (...keys: Key[]) => keys.every(k => canRead(role, k))
  const n = <X,>(list: X[], test: (x: X) => boolean) => list.filter(test).length
  const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`

  const build: Record<string, () => Row[] | null> = {
    '/trips': () => !may('trips') ? null : [
      ['All trips', db.trips.length, 'in the register', Route, 'blue'],
      ['Running', n(db.trips, t => t.status === 'started' || t.status === 'in_transit'), 'started or in transit', Truck, 'violet'],
      ['Awaiting start', n(db.trips, t => t.status === 'planned' || t.status === 'allocated'), 'planned or allocated', Clock, 'amber'],
      ['Closed', n(db.trips, t => t.status === 'closed'), 'completed trips', Archive, 'green'],
    ],
    '/attendance': () => {
      if (!may('attendance', 'drivers')) return null
      const day = db.attendance.filter(a => a.date === T)
      return [
        ['Drivers', db.drivers.length, 'on the roster', Users, 'blue'],
        ['Present', n(day, a => a.status === 'present' || a.status === 'half_day'), 'marked today', UserCheck, 'green'],
        ['Leave / absent', n(day, a => a.status === 'leave' || a.status === 'absent'), 'marked today', UserX, 'red'],
        ['Not marked', Math.max(0, db.drivers.length - day.length), 'no entry today', Circle, 'gray'],
      ]
    },
    '/expenses': () => !may('expenses') ? null : [
      ['Entries', db.expenses.length, 'in the register', ScrollText, 'blue'],
      ['Awaiting action', n(db.expenses, e => e.status === 'submitted' || e.status === 'verified'), 'submitted or verified', Clock, 'amber'],
      ['Approved value', inr(db.expenses.filter(e => e.status === 'approved').reduce((s, e) => s + e.amount, 0)), 'all approved entries', IndianRupee, 'green'],
      ['ERP failed', n(db.expenses, e => e.erpStatus === 'failed'), 'postings to retry', AlertTriangle, 'red'],
    ],
    '/fleet': () => {
      if (!may('vehicles', 'docs')) return null
      const states = db.docs.filter(d => d.ownerType !== 'vendor').map(d => docState(d, T, warnDays).state)
      return [
        ['Own vehicles', n(db.vehicles, v => v.ownership === 'own'), 'company fleet', Truck, 'blue'],
        ['Hired vehicles', n(db.vehicles, v => v.ownership === 'hired'), 'vendor fleet', Truck, 'violet'],
        ['Expired documents', n(states, s => s === 'expired'), 'vehicle and driver', FileWarning, 'red'],
        ['Expiring soon', n(states, s => s === 'expiring'), `within ${warnDays} days`, Clock, 'amber'],
      ]
    },
    '/maintenance': () => {
      if (!may('pmSchedules', 'vehicles')) return null
      // same overdue / due-soon thresholds as the PM schedule table (15 days or 1,000 km)
      const states = db.pmSchedules.map(p => {
        const odo = db.vehicles.find(v => v.id === p.vehicleId)?.odometer ?? 0
        const date = p.intervalDays ? addDays(p.lastDate, p.intervalDays) : undefined, km = p.intervalKm ? p.lastKm + p.intervalKm : undefined
        if ((date && date < T) || (km != null && odo >= km)) return 'overdue'
        return (date && date <= addDays(T, 15)) || (km != null && odo >= km - 1000) ? 'due' : 'ok'
      })
      return [
        ['PM tasks', states.length, 'scheduled', Wrench, 'blue'],
        ['Overdue', n(states, s => s === 'overdue'), 'past date or km', AlertTriangle, 'red'],
        ['Due soon', n(states, s => s === 'due'), '15 days or 1,000 km', Clock, 'amber'],
        ['Accidents', db.accidents.length, 'recorded', FileWarning, 'violet'],
      ]
    },
    '/workshop': () => !may('jobCards') ? null : [
      ['Job cards', db.jobCards.length, 'in total', ClipboardList, 'blue'],
      ['In progress', n(db.jobCards, j => j.status === 'open' || j.status === 'wip' || j.status === 'qc'), 'open, work or QC', Wrench, 'violet'],
      ['Estimate pending', n(db.jobCards, j => j.status === 'estimate_pending'), 'awaiting approval', Clock, 'amber'],
      ['Closed', n(db.jobCards, j => j.status === 'closed'), 'completed', CheckCircle2, 'green'],
    ],
    '/inventory': () => {
      if (!may('items', 'stock')) return null
      const rows = db.items.map(i => ({ ...i, onHand: stockOf(db, i.id) }))
      return [
        ['Items', rows.length, 'stock lines', Package, 'blue'],
        ['Below reorder', n(rows, i => i.onHand <= i.reorderLevel), 'at or under level', AlertTriangle, 'red'],
        ['Stock value', inr(rows.reduce((s, i) => s + i.onHand * i.rate, 0)), 'on hand at item rate', IndianRupee, 'green'],
        ['Pending approval', n(db.stock, t => t.status === 'pending_approval'), 'stock movements', Clock, 'amber'],
      ]
    },
    '/approvals': () => !may('approvals') ? null : [
      ['Pending', n(db.approvals, a => a.status === 'pending'), 'awaiting a decision', Clock, 'amber'],
      ['Approved', n(db.approvals, a => a.status === 'approved'), 'requests', CheckCircle2, 'green'],
      ['Rejected', n(db.approvals, a => a.status === 'rejected'), 'requests', XCircle, 'red'],
      ['Returned', n(db.approvals, a => a.status === 'returned'), 'sent back', History, 'violet'],
    ],
    '/ai': () => !may('aiFlags', 'ocrDocs') ? null : [
      ['Open flags', n(db.aiFlags, f => f.status === 'open'), 'to review', Sparkles, 'amber'],
      ['Confirmed', n(db.aiFlags, f => f.status === 'confirmed'), 'by a reviewer', CheckCircle2, 'green'],
      ['Overridden', n(db.aiFlags, f => f.status === 'overridden'), 'with a note', History, 'violet'],
      ['Bills read', db.ocrDocs.length, 'in Bill OCR', ScrollText, 'blue'],
    ],
    '/audit': () => !may('audit') ? null : [
      ['Entries', db.audit.length, 'in this log', ScrollText, 'blue'],
      ['Today', n(db.audit, a => a.ts.startsWith(T)), 'recorded today', Clock, 'amber'],
      ['People', new Set(db.audit.map(a => a.user)).size, 'users and system', Users, 'violet'],
      ['With a reason', n(db.audit, a => !!a.reason), 'reason recorded', CheckCircle2, 'green'],
    ],
  }

  // only a module's own landing page; detail pages ("/trips/<id>", "/reports/R-08") keep just their title
  const rows = build[route]?.()
  if (!rows) return null
  return (
    <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="page-stats">
      {rows.map(([label, value, note, icon, accent]) => <StatCard key={label} label={label} value={value} note={note} icon={icon} accent={accent} />)}
    </div>
  )
}
