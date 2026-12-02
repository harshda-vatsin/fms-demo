// Report builders for DEMO-14. Pure functions over the (already role-scoped) Db, so totals always come from live transactions.
import { tripKm } from './rules'
import type { Db, Expense, Ownership, Role, Trip } from './types'
import { can } from './permissions'

export type ReportId = 'R-02' | 'R-10' | 'R-20' | 'R-21'
export interface ReportFilters { from: string; to: string; branch: string; ownership: '' | Ownership; vehicleId: string }
export const NO_FILTERS: ReportFilters = { from: '', to: '', branch: '', ownership: '', vehicleId: '' }

export interface RptCol { key: string; header: string; num?: boolean }
export type RptRow = Record<string, string | number | undefined> & { id: string; tripId?: string }
export interface Recon { n: number; sourceTotal: number; reportTotal: number; diff: number }
export interface Report { id: ReportId; name: string; cols: RptCol[]; rows: RptRow[]; totals: Record<string, string | number>; basis: string; recon: Recon }

export const REPORT_META: Record<ReportId, { name: string; cost: boolean }> = {
  'R-02': { name: 'Trip sheet register', cost: false },
  'R-10': { name: 'Fuel MIS', cost: false },
  'R-20': { name: 'Trip cost / fleet cost MIS', cost: true },
  'R-21': { name: 'Own vs hired comparison', cost: true },
}
/** Cost reports are restricted to roles holding reports.cost (R-20 / R-21 access rule). */
export const canOpenReport = (role: Role, id: ReportId) => can(role, 'reports.view') && (!REPORT_META[id].cost || can(role, 'reports.cost'))

const live = (e: Expense) => !['cancelled', 'reversed', 'rejected'].includes(e.status)
const dayOf = (iso: string) => iso.slice(0, 10)
const r1 = (n: number) => Math.round(n * 10) / 10
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0)

export function filterTrips(db: Db, f: ReportFilters): Trip[] {
  return db.trips.filter(t =>
    t.status !== 'cancelled' && (!f.from || dayOf(t.plannedStart) >= f.from) && (!f.to || dayOf(t.plannedStart) <= f.to) &&
    (!f.branch || t.branch === f.branch) && (!f.ownership || t.ownership === f.ownership) && (!f.vehicleId || t.vehicleId === f.vehicleId))
    .sort((a, b) => b.plannedStart.localeCompare(a.plannedStart))
}
const tripExp = (db: Db, t: Trip) => db.expenses.filter(e => e.tripId === t.id && live(e))
const bucket = (e: Expense) => (e.head === 'Fuel / Diesel' ? 'fuel' : e.head === 'FASTag / Toll' ? 'toll' : 'other')

export function buildReport(db: Db, id: ReportId, f: ReportFilters): Report {
  const rep = buildRows(db, id, f)
  // Independent source: read the live expenses straight from the ledger, not from the report's own rows.
  const ids = new Set(filterTrips(db, f).map(t => t.id))
  const src = db.expenses.filter(e => live(e) && e.tripId && ids.has(e.tripId) && (id !== 'R-10' || e.head === 'Fuel / Diesel'))
  const sourceTotal = sum(src.map(e => e.amount))
  const key = id === 'R-02' ? 'expenses' : id === 'R-10' ? 'amount' : 'total'
  const reportTotal = Number(rep.totals[key])
  return { ...rep, recon: { n: src.length, sourceTotal, reportTotal, diff: reportTotal - sourceTotal } }
}

function buildRows(db: Db, id: ReportId, f: ReportFilters): Omit<Report, 'recon'> {
  const trips = filterTrips(db, f)
  const reg = (vid?: string) => db.vehicles.find(v => v.id === vid)?.regNo ?? '-'
  if (id === 'R-02') {
    const rows: RptRow[] = trips.map(t => {
      const ex = tripExp(db, t), km = tripKm(t)
      return { id: t.id, tripId: t.id, trip: t.tripNo, date: dayOf(t.plannedStart), branch: t.branch, vehicle: reg(t.vehicleId), driver: db.drivers.find(d => d.id === t.driverId)?.name ?? '-', ownership: t.ownership, status: t.status.replace(/_/g, ' '), sheet: t.sheetStatus, km: km ?? 0, expenses: sum(ex.map(e => e.amount)), erp: t.erpStatus.replace(/_/g, ' ') }
    })
    return {
      id, name: REPORT_META[id].name, basis: 'One row per trip in the filter window; KM from opening/closing odometer; expenses are live (not cancelled/reversed) expenses linked to the trip.', rows,
      cols: [{ key: 'trip', header: 'Trip' }, { key: 'date', header: 'Date' }, { key: 'branch', header: 'Branch' }, { key: 'vehicle', header: 'Vehicle' }, { key: 'driver', header: 'Driver' }, { key: 'ownership', header: 'Own/Hired' }, { key: 'status', header: 'Trip status' }, { key: 'sheet', header: 'Sheet' }, { key: 'km', header: 'KM', num: true }, { key: 'expenses', header: 'Expenses (Rs.)', num: true }, { key: 'erp', header: 'ERP' }],
      totals: { trip: `${rows.length} trips`, km: sum(rows.map(r => r.km as number)), expenses: sum(rows.map(r => r.expenses as number)) },
    }
  }
  if (id === 'R-10') {
    const ids = new Set(trips.map(t => t.id))
    const fuel = db.expenses.filter(e => e.head === 'Fuel / Diesel' && live(e) && e.tripId && ids.has(e.tripId))
    const byVeh = new Map<string, Expense[]>()
    fuel.forEach(e => byVeh.set(e.vehicleId!, [...(byVeh.get(e.vehicleId!) ?? []), e]))
    const rows: RptRow[] = [...byVeh.entries()].map(([vid, es]) => {
      const km = sum(trips.filter(t => t.vehicleId === vid).map(t => tripKm(t) ?? 0)), litres = sum(es.map(e => e.litres ?? 0)), amt = sum(es.map(e => e.amount))
      return { id: vid, vehicle: reg(vid), fills: es.length, litres: r1(litres), amount: amt, km, kmpl: litres > 0 && km > 0 ? r1(km / litres) : 0, rate: litres > 0 ? r1(amt / litres) : 0 }
    }).sort((a, b) => (b.amount as number) - (a.amount as number))
    const L = sum(rows.map(r => r.litres as number)), K = sum(rows.map(r => r.km as number)), A = sum(rows.map(r => r.amount as number))
    return {
      id, name: REPORT_META[id].name, basis: 'Live fuel expenses on the filtered trips, grouped by vehicle. KM/L = closed-trip KM / litres.', rows,
      cols: [{ key: 'vehicle', header: 'Vehicle' }, { key: 'fills', header: 'Fills', num: true }, { key: 'litres', header: 'Litres', num: true }, { key: 'amount', header: 'Fuel cost (Rs.)', num: true }, { key: 'rate', header: 'Avg Rs./L', num: true }, { key: 'km', header: 'KM run', num: true }, { key: 'kmpl', header: 'KM/L', num: true }],
      totals: { vehicle: `${rows.length} vehicles`, fills: sum(rows.map(r => r.fills as number)), litres: r1(L), amount: A, km: K, kmpl: L > 0 && K > 0 ? r1(K / L) : 0 },
    }
  }
  const costRow = (t: Trip) => {
    const ex = tripExp(db, t), km = tripKm(t) ?? 0
    const fuel = sum(ex.filter(e => bucket(e) === 'fuel').map(e => e.amount)), toll = sum(ex.filter(e => bucket(e) === 'toll').map(e => e.amount)), other = sum(ex.filter(e => bucket(e) === 'other').map(e => e.amount))
    return { t, km, fuel, toll, other, total: fuel + toll + other }
  }
  if (id === 'R-20') {
    const rows: RptRow[] = trips.map(costRow).map(c => ({ id: c.t.id, tripId: c.t.id, trip: c.t.tripNo, date: dayOf(c.t.plannedStart), vehicle: reg(c.t.vehicleId), ownership: c.t.ownership, km: c.km, fuel: c.fuel, toll: c.toll, other: c.other, total: c.total, perKm: c.km > 0 ? r1(c.total / c.km) : 0 }))
    const km = sum(rows.map(r => r.km as number)), total = sum(rows.map(r => r.total as number))
    return {
      id, name: REPORT_META[id].name, basis: 'Fuel + FASTag/toll + other trip heads (live expenses only), per trip, with cost per KM.', rows,
      cols: [{ key: 'trip', header: 'Trip' }, { key: 'date', header: 'Date' }, { key: 'vehicle', header: 'Vehicle' }, { key: 'ownership', header: 'Own/Hired' }, { key: 'km', header: 'KM', num: true }, { key: 'fuel', header: 'Fuel', num: true }, { key: 'toll', header: 'FASTag/Toll', num: true }, { key: 'other', header: 'Other heads', num: true }, { key: 'total', header: 'Trip cost (Rs.)', num: true }, { key: 'perKm', header: 'Rs./KM', num: true }],
      totals: { trip: `${rows.length} trips`, km, fuel: sum(rows.map(r => r.fuel as number)), toll: sum(rows.map(r => r.toll as number)), other: sum(rows.map(r => r.other as number)), total, perKm: km > 0 ? r1(total / km) : 0 },
    }
  }
  const groups = (['own', 'hired'] as Ownership[]).map(o => {
    const cs = trips.filter(t => t.ownership === o).map(costRow), km = sum(cs.map(c => c.km)), total = sum(cs.map(c => c.total))
    return { id: o, group: o === 'own' ? 'Own fleet' : 'Hired fleet', trips: cs.length, km, fuel: sum(cs.map(c => c.fuel)), toll: sum(cs.map(c => c.toll)), other: sum(cs.map(c => c.other)), total, perKm: km > 0 ? r1(total / km) : 0, perTrip: cs.length ? Math.round(total / cs.length) : 0 }
  }) as RptRow[]
  const tk = sum(groups.map(g => g.km as number)), tt = sum(groups.map(g => g.total as number)), tn = sum(groups.map(g => g.trips as number))
  return {
    id: 'R-21', name: REPORT_META['R-21'].name, basis: 'Same live-expense basis as R-20, grouped by vehicle ownership. Hired-vehicle freight/vendor payments are not modelled, so hired cost here is trip expenses only.', rows: groups,
    cols: [{ key: 'group', header: 'Fleet' }, { key: 'trips', header: 'Trips', num: true }, { key: 'km', header: 'KM', num: true }, { key: 'fuel', header: 'Fuel', num: true }, { key: 'toll', header: 'FASTag/Toll', num: true }, { key: 'other', header: 'Other heads', num: true }, { key: 'total', header: 'Total cost (Rs.)', num: true }, { key: 'perKm', header: 'Rs./KM', num: true }, { key: 'perTrip', header: 'Rs./trip', num: true }],
    totals: { group: 'Total', trips: tn, km: tk, fuel: sum(groups.map(g => g.fuel as number)), toll: sum(groups.map(g => g.toll as number)), other: sum(groups.map(g => g.other as number)), total: tt, perKm: tk > 0 ? r1(tt / tk) : 0, perTrip: tn ? Math.round(tt / tn) : 0 },
  }
}

/** Expenses behind one trip row, for drill-down. */
export const drillExpenses = (db: Db, tripId: string) => db.expenses.filter(e => e.tripId === tripId && live(e)).sort((a, b) => a.dateTime.localeCompare(b.dateTime))
