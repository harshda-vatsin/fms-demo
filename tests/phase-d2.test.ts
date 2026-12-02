import { beforeEach, describe, expect, it } from 'vitest'
import { setDemoDate } from '../src/lib/clock'
import { useStore } from '../src/store'
import { defaultSettings } from '../src/domain/seed'
import { advanceView, expenseMis } from '../src/domain/tex'
import { scanExpenses } from '../src/domain/ai'

// Phase (d2): DEMO-17 anomaly flags, DEMO-18 OCR gate, AI-006 switch, DEMO-19 expense entry and sync, DEMO-20 advances/MIS/reversal.
const T = '2027-03-15'
const S = () => useStore.getState()
const DB = () => S().db
beforeEach(() => {
  setDemoDate(T); S().setDemoDate(T)
  useStore.setState({ settings: { ...defaultSettings(), demoDate: T }, phone: { driverId: null, online: true, armedLoss: false }, sim: { erpFail: false, apiFail: false } })
  S().setRole('admin')
})
const fails = (fn: () => unknown, re: RegExp) => expect(fn).toThrow(re)

describe('DEMO-17 anomaly flags', () => {
  it('flags the loaded samples with reasons and source data, and changes nothing', () => {
    S().loadAnomalySamples()
    const before = DB().expenses.map(e => `${e.id}:${e.status}:${e.erpStatus}`)
    S().aiScan()
    const flags = DB().aiFlags
    expect(flags.length).toBeGreaterThanOrEqual(3)
    const rules = new Set(flags.flatMap(f => f.rules))
    expect(rules.has('FUEL_LITRES')).toBe(true); expect(rules.has('DATE_WINDOW')).toBe(true)
    for (const f of flags) { expect(f.reasons.length).toBeGreaterThan(0); expect(Object.keys(f.sourceData).length).toBeGreaterThan(0); expect(f.status).toBe('open') }
    expect(DB().expenses.map(e => `${e.id}:${e.status}:${e.erpStatus}`)).toEqual(before)
  })
  it('fresh seed: 5 to 8 clear flags including the seeded duplicate fuel entry; minor ones only in the full list', () => {
    S().aiScan()
    const clear = DB().aiFlags.filter(f => !f.minor), minor = DB().aiFlags.filter(f => f.minor)
    expect(clear.length).toBeGreaterThanOrEqual(5); expect(clear.length).toBeLessThanOrEqual(8)
    expect(minor.length).toBeGreaterThan(0)
    const dup = clear.find(f => f.rules.includes('DUPLICATE'))!
    expect(DB().expenses.find(e => e.id === dup.expenseId)!.head).toBe('Fuel / Diesel')
    expect(clear.some(f => DB().expenses.find(e => e.id === f.expenseId)!.head === 'FASTag / Toll')).toBe(false)
  })
  it('scanning twice does not duplicate flags', () => {
    S().loadAnomalySamples(); S().aiScan(); const n = DB().aiFlags.length; S().aiScan()
    expect(DB().aiFlags.length).toBe(n)
  })
  it('review needs a note; override records it and leaves the expense untouched', () => {
    S().loadAnomalySamples(); S().aiScan()
    const f = DB().aiFlags[0], ex = DB().expenses.find(e => e.id === f.expenseId)!, snap = JSON.stringify(ex)
    fails(() => S().aiReview(f.id, 'overridden', '  '), /note is mandatory/i)
    S().aiReview(f.id, 'overridden', 'Checked with driver, genuine')
    const g = DB().aiFlags.find(x => x.id === f.id)!
    expect(g.status).toBe('overridden'); expect(g.reviewNote).toBe('Checked with driver, genuine')
    expect(JSON.stringify(DB().expenses.find(e => e.id === ex.id))).toBe(snap)
    expect(DB().audit.some(a => a.action === 'ai_flag_overridden' && a.reason === 'Checked with driver, genuine')).toBe(true)
    fails(() => S().aiReview(f.id, 'confirmed', 'again'), /already been reviewed/i)
  })
  it('scanExpenses is deterministic', () => {
    S().loadAnomalySamples()
    const a = scanExpenses(DB(), S().settings).map(f => f.fingerprint), b = scanExpenses(DB(), S().settings).map(f => f.fingerprint)
    expect(a).toEqual(b)
  })
})

describe('AI-006 global switch', () => {
  it('only the admin can switch it, and when off every AI action refuses', () => {
    S().setRole('accounts')
    fails(() => S().setAiEnabled(false), /.+/)
    S().setRole('admin'); S().setAiEnabled(false)
    expect(S().settings.aiEnabled).toBe(false)
    S().setRole('accounts')
    fails(() => S().aiScan(), /switched off/i)
    fails(() => S().ocrUpload(), /switched off/i)
    S().setRole('admin'); S().setAiEnabled(true)
    S().setRole('accounts'); expect(() => S().aiScan()).not.toThrow()
  })
  it('toggling is audited', () => {
    S().setAiEnabled(false)
    expect(DB().audit.some(a => a.action === 'ai_disabled')).toBe(true)
  })
})

describe('DEMO-18 OCR validation gate', () => {
  it('blocks confirm until validated; low-confidence field must be corrected; original retained', () => {
    S().setRole('accounts')
    const doc = S().ocrUpload()
    expect(doc.originalLines.length).toBeGreaterThan(3)
    expect(Object.values(doc.confidence).some(c => c < 0.8)).toBe(true)
    fails(() => S().ocrConfirm(doc.id), /blocked/i)
    fails(() => S().ocrValidate(doc.id, { ...doc.extracted }, []), /.+/)
    S().ocrValidate(doc.id, { ...doc.extracted, amount: '9150' }, ['amount'])
    expect(DB().ocrDocs.find(d => d.id === doc.id)!.status).toBe('validated')
    const ex = S().ocrConfirm(doc.id)
    expect(ex.source).toBe('ocr'); expect(ex.amount).toBe(9150); expect(ex.status).toBe('submitted'); expect(ex.erpStatus).toBe('not_sent')
    const after = DB().ocrDocs.find(d => d.id === doc.id)!
    expect(after.status).toBe('posted'); expect(after.originalLines).toEqual(doc.originalLines); expect(after.extracted).toEqual(doc.extracted)
    expect(DB().audit.some(a => a.action === 'ocr_field_corrected' && a.oldValue === doc.extracted.amount && a.newValue === '9150')).toBe(true)
  })
  it('a dispatcher cannot upload or validate', () => {
    S().setRole('dispatcher')
    fails(() => S().ocrUpload(), /.+/)
  })
})

describe('DEMO-19 expense entry, edit audit, offline sync', () => {
  const login = () => {
    const t = DB().trips.find(x => x.driverId && ['started', 'in_transit'].includes(x.status))!
    const d = DB().drivers.find(x => x.id === t.driverId)!
    S().driverLogin(d.empNo, (d as { pin?: string }).pin ?? '1234'); return t
  }
  it('offline expense is queued, syncs once, and a repeated sync adds no duplicate', () => {
    const t = login()
    S().setOnline(false)
    const n0 = DB().expenses.length
    S().driverAddExpense(t.id, { head: 'Food', amount: 120, photo: 'b.jpg', clientRef: 'r1' })
    expect(DB().expenses.length).toBe(n0)
    fails(() => S().driverAddExpense(t.id, { head: 'Food', amount: 120, photo: 'b.jpg', clientRef: 'r1' }), /already saved/i)   // same entry twice is refused on the phone
    S().setOnline(true)
    expect(DB().expenses.length).toBe(n0 + 1)
    const e = DB().expenses.at(-1)!
    expect(e.source).toBe('driver_app'); expect(e.tripId).toBe(t.id); expect(e.vehicleId).toBe(t.vehicleId); expect(e.driverId).toBe(t.driverId)
    S().syncNow(); S().syncNow()
    expect(DB().expenses.length).toBe(n0 + 1)
  })
  it('validates head, photo and over-limit reason on the phone', () => {
    const t = login()
    fails(() => S().driverAddExpense(t.id, { head: 'Made up', amount: 10, photo: 'b.jpg', clientRef: 'a' }), /configured/i)
    fails(() => S().driverAddExpense(t.id, { head: 'Food', amount: 10, photo: '', clientRef: 'b' }), /photo/i)
    fails(() => S().driverAddExpense(t.id, { head: 'Food', amount: 999999, photo: 'b.jpg', clientRef: 'c' }), /reason/i)
  })
  it('over-limit driver expense creates an approval on sync', () => {
    const t = login()
    S().driverAddExpense(t.id, { head: 'Food', amount: 99999, description: 'Breakdown meals for crew', photo: 'b.jpg', clientRef: 'o1' })
    const e = DB().expenses.at(-1)!
    expect(e.flags).toContain('OVER_LIMIT')
    expect(DB().approvals.some(a => a.type === 'expense_over_limit' && a.refId === e.id && a.status === 'pending')).toBe(true)
  })
  it('office edit needs a reason, audits before/after, and returns a verified expense to submitted', () => {
    S().setRole('accounts')
    const e = DB().expenses.find(x => x.kind === 'trip' && x.status === 'submitted' && x.erpStatus === 'not_sent' && x.amount > 100)!
    fails(() => S().amendExpense(e.id, { amount: e.amount - 10 }, ' '), /reason/i)
    S().amendExpense(e.id, { amount: e.amount - 10 }, 'Receipt shows lower amount')
    const x = DB().expenses.find(q => q.id === e.id)!
    expect(x.amount).toBe(e.amount - 10); expect(x.version).toBeGreaterThan(e.version)
    expect(DB().audit.some(a => a.entityId === e.id && a.action === 'edited' && a.field === 'Amount' && a.oldValue === String(e.amount) && a.newValue === String(e.amount - 10) && a.reason === 'Receipt shows lower amount')).toBe(true)
  })
  it('a posted expense cannot be edited, only reversed', () => {
    S().setRole('accounts')
    const e = DB().expenses.find(x => x.erpStatus === 'posted')!
    fails(() => S().amendExpense(e.id, { amount: 1 }, 'x'), /reversal/i)
  })
  it('office edit that crosses the limit requires approval', () => {
    S().setRole('accounts')
    const e = DB().expenses.find(x => x.kind === 'trip' && x.head !== 'Driver Bata / Allowance' && ['submitted', 'verified'].includes(x.status) && x.erpStatus !== 'posted')!
    S().amendExpense(e.id, { amount: 99999 }, 'Corrected amount')
    expect(DB().expenses.find(q => q.id === e.id)!.flags).toContain('OVER_LIMIT')
    expect(DB().approvals.some(a => a.refId === e.id && a.type === 'expense_over_limit' && a.status === 'pending')).toBe(true)
  })
})

describe('DEMO-20 advance, settlement, MIS, reversal', () => {
  const setup = () => {
    S().setRole('accounts')
    const t = DB().trips.find(x => x.driverId && x.vehicleId && !DB().advances.some(a => a.tripId === x.id) && ['started', 'in_transit', 'delivered', 'closed'].includes(x.status))!
    S().issueAdvance(t.id, 50000, 'cash')
    return { t, adv: DB().advances.find(a => a.tripId === t.id)! }
  }
  const addApproved = (tripId: string, amount: number) => {
    S().setRole('admin')
    const t = DB().trips.find(x => x.id === tripId)!
    const r = S().addExpense({ kind: 'trip', head: 'Loading / Unloading', vehicleId: t.vehicleId!, tripId, dateTime: `${T}T10:00:00`, amount, mode: 'cash', evidence: ['r.jpg'], description: 'unloading' })
    S().verifyExpense(r.expense.id)
    S().approveExpense(r.expense.id, 'ok')
    return r.expense.id
  }
  it('balance reconciles: advance − approved expenses − returned + paid', () => {
    const { t, adv } = setup()
    const base = advanceView(DB(), adv)
    expect(base.balance).toBe(50000 - base.expenses)
    addApproved(t.id, 1200)
    const v = advanceView(DB(), DB().advances.find(a => a.id === adv.id)!)
    expect(v.expenses).toBe(base.expenses + 1200); expect(v.balance).toBe(50000 - v.expenses - v.returned + v.paid)
  })
  it('partial settlement needs approval; balance moves only on approval; ERP doc issued', () => {
    const { t, adv } = setup(); addApproved(t.id, 1200)
    const bal = () => advanceView(DB(), DB().advances.find(a => a.id === adv.id)!).balance
    const b0 = bal()
    S().setRole('accounts')
    fails(() => S().requestSettlement(adv.id, b0 + 1, 0, ''), /owes/i)
    S().requestSettlement(adv.id, 1000, 0, 'part return')
    expect(bal()).toBe(b0)
    S().setRole('approver')
    S().decideApproval(DB().approvals.find(a => a.type === 'advance_settlement' && a.status === 'pending')!.id, 'approved', 'ok')
    const a2 = DB().advances.find(a => a.id === adv.id)!
    expect(bal()).toBe(b0 - 1000); expect(a2.status).toBe('partially_settled')
    expect(a2.settlements[0].erpDocNo).toMatch(/^ERP-AS-/)
    S().setRole('accounts'); S().requestSettlement(adv.id, b0 - 1000, 0, 'rest')
    S().setRole('approver'); S().decideApproval(DB().approvals.find(a => a.type === 'advance_settlement' && a.status === 'pending')!.id, 'approved', 'ok')
    expect(bal()).toBe(0); expect(DB().advances.find(a => a.id === adv.id)!.status).toBe('settled')
  })
  it('forced ERP failure leaves the settlement unposted; retry posts it exactly once', () => {
    const { t, adv } = setup(); addApproved(t.id, 1000)
    S().setRole('accounts'); S().requestSettlement(adv.id, 500, 0, '')
    S().setErpFail(true)
    S().setRole('approver'); S().decideApproval(DB().approvals.find(a => a.type === 'advance_settlement' && a.status === 'pending')!.id, 'approved', 'ok')
    const st = () => DB().advances.find(a => a.id === adv.id)!.settlements[0]
    expect(st().erpStatus).toBe('failed'); expect(st().erpDocNo).toBeUndefined()
    S().setErpFail(false); S().setRole('accounts'); S().retrySettlement(adv.id, st().id)
    expect(st().erpStatus).toBe('posted'); const doc = st().erpDocNo
    fails(() => S().retrySettlement(adv.id, st().id), /not yet posted/i)
    expect(st().erpDocNo).toBe(doc)
  })
  it('MIS groups reconcile to the ledger for every grouping and carry planned vs actual and cost/KM', () => {
    for (const by of ['head', 'vehicle', 'driver', 'route', 'branch', 'trip'] as const) {
      const m = expenseMis(DB(), S().settings, by)
      expect(m.diff, by).toBe(0); expect(m.rows.length).toBeGreaterThan(0)
      if (by !== 'head') expect(m.rows.some(r => r.planned !== undefined && r.perKm > 0), by).toBe(true)
    }
  })
  it('reversal of a posted expense: approval, ERP failure and retry, ERP reversal doc, corrected entry', () => {
    S().setRole('accounts')
    const e = DB().expenses.find(x => x.erpStatus === 'posted' && x.status === 'approved' && x.tripId)!
    const total0 = expenseMis(DB(), S().settings, 'head').total
    fails(() => S().requestExpenseReversal(e.id, '', 100), /reason/i)
    S().requestExpenseReversal(e.id, 'Wrong amount booked', 100)
    S().setErpFail(true)
    S().setRole('approver'); S().decideApproval(DB().approvals.find(a => a.type === 'expense_reversal' && a.status === 'pending')!.id, 'approved', 'ok')
    expect(DB().expenses.find(x => x.id === e.id)!.erpStatus).toBe('posted')
    expect(DB().expenses.find(x => x.id === e.id)!.flags).toContain('REVERSAL_ERP_FAILED')
    S().setErpFail(false); S().setRole('accounts'); S().retryReversal(e.id)
    const r = DB().expenses.find(x => x.id === e.id)!
    expect(r.status).toBe('reversed'); expect(r.erpReversalDocNo).toMatch(/^ERP-RV-/)
    const fix = DB().expenses.find(x => x.amendOfId === e.id)!
    expect(fix.amount).toBe(100); expect(fix.status).toBe('submitted')
    expect(expenseMis(DB(), S().settings, 'head').total).toBe(total0 - e.amount + 100)
    expect(expenseMis(DB(), S().settings, 'head').diff).toBe(0)
  })
})
