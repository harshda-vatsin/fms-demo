// "AI" features for DEMO-17 / DEMO-18 / AI-006. Nothing here is a trained model:
//  - anomaly flagging is explainable rule-based scoring over live expense data
//  - OCR returns canned sample output, then a mandatory human validation gate applies
// Nothing in this file approves, verifies or posts an expense.
import type { Db, Expense, OcrDoc, Settings, Trip } from './types'

export const AI_LABEL = 'Rule-based, simulated. No trained model is used.'

/** Assumed tank capacity (litres) by vehicle type. Demo configuration, not master data. */
export const TANK_L: Record<string, number> = { 'Truck 10W': 300, 'Truck 6W': 200, LCV: 70 }
const RULE_LABEL: Record<string, string> = {
  DUPLICATE: 'Possible duplicate', AMOUNT_HISTORY: 'Amount vs history', FUEL_LITRES: 'Litres vs tank capacity', DATE_WINDOW: 'Date outside trip window', ODOMETER_RANGE: 'Odometer outside trip KM range',
}
export const ruleLabel = (r: string) => RULE_LABEL[r] ?? r

export interface Finding { expenseId: string; rules: string[]; reasons: string[]; sourceData: Record<string, string | number>; sources: { label: string; ref: string }[]; score: number; fingerprint: string; minor: boolean }

const live = (e: Expense) => !['cancelled', 'reversed', 'rejected'].includes(e.status)
const day = (iso: string) => iso.slice(0, 10)
/** A litres-vs-tank hit is only "clear" when the fill exceeds the assumed tank by more than 25%; smaller excesses are minor and hidden by default. */
export const MINOR_RATIO = 1.25
const WEIGHT: Record<string, number> = { DUPLICATE: 0.9, FUEL_LITRES: 0.8, AMOUNT_HISTORY: 0.6, ODOMETER_RANGE: 0.55, DATE_WINDOW: 0.5 }

export function tripWindow(t: Trip) {
  const from = new Date(t.startedAt ?? t.plannedStart).getTime() - 12 * 3600e3
  const to = new Date(t.closedAt ?? t.plannedEnd).getTime() + 24 * 3600e3
  return { from, to }
}

export function scanExpenses(db: Db, _s: Settings): Finding[] {
  const out: Finding[] = []
  const liveEx = db.expenses.filter(live)
  for (const e of liveEx) {
    let minorFuel = false
    const rules: string[] = [], reasons: string[] = [], src: { label: string; ref: string }[] = [], data: Record<string, string | number> = {}
    const veh = db.vehicles.find(v => v.id === e.vehicleId), trip = db.trips.find(t => t.id === e.tripId)
    const others = liveEx.filter(x => x.id !== e.id)
    // 1. duplicate: another live expense with the same vehicle, day, amount and head, entered earlier.
    //    Two statement-feed lines with different transaction IDs are different transactions (e.g. the same toll plaza twice in a day), so they do not count.
    const dup = others.find(x => x.vehicleId === e.vehicleId && day(x.dateTime) === day(e.dateTime) && x.amount === e.amount && x.head === e.head && x.id < e.id && !(e.txnId && x.txnId && e.txnId !== x.txnId))
    if (dup || e.flags.includes('DUPLICATE')) {
      const d = dup ?? db.expenses.find(x => x.id === e.duplicateOfId)
      rules.push('DUPLICATE'); reasons.push(`Same vehicle, date, amount and head as ${d?.expNo ?? 'an earlier expense'}${e.flags.includes('DUPLICATE') ? ' (also held by the duplicate rule BR-08)' : ''}`)
      if (d) src.push({ label: 'Matching expense', ref: d.expNo }); data['Amount'] = e.amount
    }
    // 2. amount vs history for the same head across the fleet (fuel is compared on rate per litre)
    if (e.kind === 'fuel' && e.rate && e.litres) {
      const hist = others.filter(x => x.kind === 'fuel' && x.rate && !x.flags.includes('DUPLICATE'))
      if (hist.length >= 3) {
        const avg = hist.reduce((s, x) => s + x.rate!, 0) / hist.length
        if (e.rate > avg * 1.25 || e.rate < avg * 0.75) { rules.push('AMOUNT_HISTORY'); reasons.push(`Rate ₹${e.rate}/L is ${Math.round(Math.abs(e.rate / avg - 1) * 100)}% ${e.rate > avg ? 'above' : 'below'} the fleet average ₹${avg.toFixed(1)}/L over ${hist.length} fills`); data['Rate ₹/L'] = e.rate; data['Average ₹/L'] = Number(avg.toFixed(1)); data['Fills compared'] = hist.length; hist.slice(0, 4).forEach(h => src.push({ label: 'Compared fill', ref: h.expNo })) }
      }
    } else if (e.kind === 'trip') {
      const hist = others.filter(x => x.head === e.head && x.kind === 'trip' && !x.flags.includes('DUPLICATE'))
      if (hist.length >= 3) {
        const avg = hist.reduce((s, x) => s + x.amount, 0) / hist.length
        if (e.amount > avg * 2 && e.amount - avg >= 200) { rules.push('AMOUNT_HISTORY'); reasons.push(`₹${e.amount} for "${e.head}" is ${(e.amount / avg).toFixed(1)}× the average ₹${Math.round(avg)} of ${hist.length} earlier entries`); data['Amount'] = e.amount; data['Average'] = Math.round(avg); data['Entries compared'] = hist.length; hist.slice(0, 4).forEach(h => src.push({ label: 'Compared entry', ref: h.expNo })) }
      }
    }
    // 3. fuel litres vs tank capacity
    if (e.kind === 'fuel' && e.litres && veh) {
      const cap = TANK_L[veh.type]
      if (cap && e.litres > cap * 1.05) { if (e.litres <= cap * MINOR_RATIO) minorFuel = true; rules.push('FUEL_LITRES'); reasons.push(`${e.litres} L in one fill exceeds the assumed ${cap} L tank of a ${veh.type} (${veh.regNo})`); data['Litres'] = e.litres; data['Assumed tank L'] = cap; src.push({ label: 'Vehicle', ref: veh.regNo }) }
    }
    // 4. date outside the trip's window, 5. odometer outside the trip's KM range (the "wrong trip" check; no map or route geometry is used)
    if (trip) {
      const w = tripWindow(trip), t = new Date(e.dateTime).getTime()
      if (t < w.from || t > w.to) { rules.push('DATE_WINDOW'); reasons.push(`Dated ${day(e.dateTime)} but ${trip.tripNo} ran ${day(trip.startedAt ?? trip.plannedStart)} to ${day(trip.closedAt ?? trip.plannedEnd)}`); data['Expense date'] = day(e.dateTime); data['Trip window'] = `${day(trip.startedAt ?? trip.plannedStart)} to ${day(trip.closedAt ?? trip.plannedEnd)}`; src.push({ label: 'Trip', ref: trip.tripNo }) }
      if (e.odometer != null && trip.openingKm != null) {
        const hi = trip.closingKm ?? Number.POSITIVE_INFINITY
        if (e.odometer < trip.openingKm - 5 || e.odometer > hi + 5) { rules.push('ODOMETER_RANGE'); reasons.push(`Odometer ${e.odometer} is outside ${trip.tripNo}'s KM range ${trip.openingKm}–${trip.closingKm ?? 'open'}`); data['Odometer'] = e.odometer; data['Trip opening KM'] = trip.openingKm; if (trip.closingKm != null) data['Trip closing KM'] = trip.closingKm; if (!src.some(s => s.ref === trip.tripNo)) src.push({ label: 'Trip', ref: trip.tripNo }) }
      }
    }
    if (rules.length) {
      const score = Math.min(0.99, Math.max(...rules.map(r => WEIGHT[r])) + 0.05 * (rules.length - 1))
      out.push({ expenseId: e.id, rules, reasons, sourceData: data, sources: src, score: Number(score.toFixed(2)), fingerprint: `${e.id}|${[...rules].sort().join(',')}`, minor: minorFuel && rules.length === 1 })
    }
  }
  return out.sort((a, b) => b.score - a.score)
}

// ---------------- DEMO-18: canned OCR + validation gate ----------------
export const LOW_CONFIDENCE = 0.8
export const OCR_FIELDS: { key: string; label: string; numeric?: boolean }[] = [
  { key: 'vendor', label: 'Fuel station' }, { key: 'invoiceNo', label: 'Bill / invoice no.' }, { key: 'date', label: 'Date' }, { key: 'regNo', label: 'Vehicle' },
  { key: 'litres', label: 'Litres', numeric: true }, { key: 'rate', label: 'Rate per litre (₹)', numeric: true }, { key: 'amount', label: 'Total amount (₹)', numeric: true }, { key: 'odometer', label: 'Odometer', numeric: true },
]
export const parseNum = (s: string) => Number(String(s).replace(/[,₹\s]/g, ''))

/** Canned sample: the printed bill says 9,150.00 but the "OCR" misreads it as 9,750 with low confidence. */
export function cannedBill(db: Db, n: number, dateISO: string): Pick<OcrDoc, 'fileName' | 'extracted' | 'confidence' | 'originalLines'> | undefined {
  const t = db.trips.find(x => (x.status === 'started' || x.status === 'in_transit') && x.vehicleId)
  const v = t && db.vehicles.find(x => x.id === t.vehicleId)
  if (!t || !v) return undefined
  const inv = `OCR-INV-${String(n).padStart(3, '0')}`, odo = String((t.openingKm ?? v.odometer) + 120)
  return {
    fileName: `fuel_bill_sample_${n}.jpg`,
    originalLines: ['HPCL  SHAHPURA FUEL PUMP', 'GSTIN 08AAACH1234F1Z5', `Bill no : ${inv}`, `Date    : ${dateISO}`, `Veh no  : ${v.regNo}`, 'Product : HSD (Diesel)', 'Qty     : 100.0 L', 'Rate    : Rs 91.50 / L', 'TOTAL   : Rs 9,150.00', `Odo     : ${odo} km`, '*** Thank you, drive safe ***'],
    extracted: { vendor: 'HPCL Shahpura Fuel Pump', invoiceNo: inv, date: dateISO, regNo: v.regNo, litres: '100.0', rate: '91.50', amount: '9,750', odometer: odo },
    confidence: { vendor: 0.97, invoiceNo: 0.91, date: 0.95, regNo: 0.88, litres: 0.9, rate: 0.94, amount: 0.52, odometer: 0.93 },
  }
}
export interface OcrIssue { field?: string; message: string }
/** Validation gate: every field filled, numbers valid, litres × rate = amount, and every low-confidence field corrected or explicitly checked. */
export function ocrIssues(doc: Pick<OcrDoc, 'extracted' | 'confidence'>, values: Record<string, string>, checked: string[]): OcrIssue[] {
  const out: OcrIssue[] = []
  for (const f of OCR_FIELDS) {
    const v = (values[f.key] ?? '').trim()
    if (!v) out.push({ field: f.key, message: `${f.label} is required` })
    else if (f.numeric && !(parseNum(v) > 0)) out.push({ field: f.key, message: `${f.label} must be a number above 0` })
    if ((doc.confidence[f.key] ?? 1) < LOW_CONFIDENCE && v === doc.extracted[f.key] && !checked.includes(f.key)) out.push({ field: f.key, message: `${f.label} was read with low confidence (${Math.round((doc.confidence[f.key] ?? 0) * 100)}%): correct it against the original, or tick that you checked it` })
  }
  const l = parseNum(values.litres ?? ''), r = parseNum(values.rate ?? ''), a = parseNum(values.amount ?? '')
  if (l > 0 && r > 0 && a > 0 && Math.abs(l * r - a) > Math.max(1, a * 0.01)) out.push({ field: 'amount', message: `Amount ${a} does not equal litres × rate (${Math.round(l * r)})` })
  return out
}

// ---------------- AI-006 governance ----------------
export interface GovRow { key: string; label: string; demo: string; production: string }
/** Every production value is a placeholder to be confirmed with SFPL and the chosen vendor. None of these are claims about a real provider. */
export const GOVERNANCE: GovRow[] = [
  { key: 'provider', label: 'Provider / model', demo: 'None. Anomaly flagging is hand-written rules; OCR output is canned sample data. No external model or API is called.', production: '[PLACEHOLDER: provider and model to be selected and confirmed]' },
  { key: 'data', label: 'Data processed', demo: 'Expense records already in this demo (vehicle, trip, head, amount, litres, odometer, date) and a sample bill image description. Processed in the browser.', production: '[PLACEHOLDER: field list to be agreed. Proposal: expense fields and bill images only; no driver personal data]' },
  { key: 'hosting', label: 'Hosting location', demo: "Runs entirely on the user's own device (browser memory). Nothing leaves it.", production: '[PLACEHOLDER: hosting region to be confirmed, e.g. an India region]' },
  { key: 'retention', label: 'Retention', demo: 'Until "Reset demo data" or the page is closed.', production: '[PLACEHOLDER: retention period to be confirmed for bill images, extracted fields and flags]' },
  { key: 'sharing', label: 'Third-party sharing', demo: 'None. No data is sent to any third party.', production: '[PLACEHOLDER: sub-processors and any training-data use to be confirmed in the contract]' },
  { key: 'cost', label: 'Licence / cost', demo: '₹0. No licence, no per-call charge in the demo.', production: '[PLACEHOLDER: per-document / per-call pricing to be quoted by the vendor]' },
  { key: 'audit', label: 'Audit', demo: 'Every scan, review, OCR validation and expense creation is written to the Audit Log with user and time.', production: 'Same audit trail; retention period [PLACEHOLDER].' },
  { key: 'override', label: 'Human override', demo: 'Every flag can be confirmed or overridden, with a mandatory note. OCR values must be validated by an authorised user. Nothing is auto-approved or auto-posted.', production: 'Same rule is a design requirement (AI-006).' },
]
