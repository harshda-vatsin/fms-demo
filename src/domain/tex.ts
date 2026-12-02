// Trip advances, settlement balance and trip-expense MIS (DEMO-20: TEX-005..009). Pure functions over the Db.
import { tripKm } from './rules'
import type { Advance, Db, Expense, Settings, Trip } from './types'

const live = (e: Expense) => !['cancelled', 'reversed', 'rejected'].includes(e.status)
/** Expenses the driver pays out of the advance: cash or "from advance". Card, fuel-card, FASTag and UPI are company-paid. */
export const advanceFunded = (e: Expense) => live(e) && (e.mode === 'cash' || e.mode === 'advance')

export interface AdvanceView {
  approved: Expense[]; awaiting: Expense[]
  advance: number; expenses: number; returned: number; paid: number
  /** advance - approved expenses - cash returned + amount paid to driver. > 0: driver owes the company. < 0: company owes the driver. */
  balance: number; kind: 'recoverable' | 'payable' | 'nil'
  pending: Advance['settlements']
}
export function advanceView(db: Db, a: Advance): AdvanceView {
  const mine = db.expenses.filter(e => e.tripId === a.tripId && advanceFunded(e))
  const approved = mine.filter(e => e.status === 'approved'), awaiting = mine.filter(e => e.status !== 'approved')
  const ok = a.settlements.filter(s => s.status === 'approved')
  const expenses = approved.reduce((s, e) => s + e.amount, 0)
  const returned = ok.reduce((s, x) => s + x.returned, 0), paid = ok.reduce((s, x) => s + x.payable, 0)
  const balance = a.amount - expenses - returned + paid
  return { approved, awaiting, advance: a.amount, expenses, returned, paid, balance, kind: balance > 0 ? 'recoverable' : balance < 0 ? 'payable' : 'nil', pending: a.settlements.filter(s => s.status === 'pending') }
}
export const advanceStatus = (db: Db, a: Advance): Advance['status'] => {
  const v = advanceView(db, a)
  return a.settlements.some(s => s.status === 'approved') ? (v.balance === 0 ? 'settled' : 'partially_settled') : 'open'
}

// ---------------- TEX-008 MIS ----------------
export type MisBy = 'head' | 'vehicle' | 'driver' | 'route' | 'branch' | 'trip'
export interface MisRow { id: string; label: string; n: number; amount: number; share: number; km: number; perKm: number; planned?: number; variance?: number }
export interface Mis { rows: MisRow[]; total: number; ledger: number; n: number; diff: number; unlinked: number; plannedRate: number }

export function expenseMis(db: Db, s: Settings, by: MisBy): Mis {
  const ex = db.expenses.filter(e => live(e) && e.tripId)
  const trips = new Map(db.trips.map(t => [t.id, t]))
  const keyOf = (e: Expense, t: Trip): [string, string] => {
    if (by === 'head') return [e.head, e.head]
    if (by === 'vehicle') return [t.vehicleId ?? '-', db.vehicles.find(v => v.id === t.vehicleId)?.regNo ?? '-']
    if (by === 'driver') return [t.driverId ?? '-', db.drivers.find(d => d.id === t.driverId)?.name ?? '-']
    if (by === 'branch') return [t.branch, t.branch]
    if (by === 'route') { const r = `${t.plantName.replace('SFPL ', '')} → ${t.destinationSummary}`; return [r, r] }
    return [t.id, t.tripNo]
  }
  const groups = new Map<string, { label: string; ex: Expense[]; trips: Map<string, Trip> }>()
  for (const e of ex) {
    const t = trips.get(e.tripId!)
    if (!t) continue
    const [k, label] = keyOf(e, t)
    const g: { label: string; ex: Expense[]; trips: Map<string, Trip> } = groups.get(k) ?? { label, ex: [], trips: new Map() }
    g.ex.push(e); g.trips.set(t.id, t); groups.set(k, g)
  }
  const total = ex.reduce((x, e) => x + e.amount, 0)
  const allKm = [...new Set(ex.map(e => e.tripId!))].reduce((x, id) => x + (trips.get(id) ? tripKm(trips.get(id)!) ?? 0 : 0), 0)
  const rows: MisRow[] = [...groups.entries()].map(([id, g]) => {
    const amount = g.ex.reduce((x, e) => x + e.amount, 0)
    const km = by === 'head' ? allKm : [...g.trips.values()].reduce((x, t) => x + (tripKm(t) ?? 0), 0)
    const planned = by === 'head' ? undefined : [...g.trips.values()].reduce((x, t) => x + t.plannedKm * s.plannedCostPerKm, 0)
    return { id, label: g.label, n: g.ex.length, amount, share: total ? Math.round((amount / total) * 1000) / 10 : 0, km, perKm: km > 0 ? Math.round((amount / km) * 10) / 10 : 0, planned, variance: planned === undefined ? undefined : amount - planned }
  }).sort((a, b) => b.amount - a.amount)
  const rowsTotal = rows.reduce((x, r) => x + r.amount, 0)
  return { rows, total: rowsTotal, ledger: total, n: ex.length, diff: rowsTotal - total, unlinked: db.expenses.filter(e => live(e) && !e.tripId).length, plannedRate: s.plannedCostPerKm }
}
