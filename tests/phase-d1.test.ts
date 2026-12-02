import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setDemoDate } from '../src/lib/clock'
import { useStore } from '../src/store'
import { defaultSettings } from '../src/domain/seed'
import { NO_FILTERS, buildReport, canOpenReport, type ReportId } from '../src/domain/reports'
import { authorise } from '../src/domain/api'
import { crc32, toPdf, toXlsx } from '../src/lib/export'

const T = '2027-03-15'
const S = () => useStore.getState()
beforeEach(() => {
  setDemoDate(T); S().setDemoDate(T)
  useStore.setState({ settings: { ...defaultSettings(), demoDate: T }, phone: { driverId: null, online: true, armedLoss: false }, sim: { erpFail: false, apiFail: false } })
  S().setRole('admin')
})
afterEach(() => { vi.useRealTimers() })

const IDS: ReportId[] = ['R-02', 'R-10', 'R-20', 'R-21']
describe('DEMO-14 reports reconcile to transactions', () => {
  it.each(IDS)('%s: report total equals the ledger with no filters and with filters', id => {
    for (const f of [NO_FILTERS, { ...NO_FILTERS, ownership: 'own' as const }, { ...NO_FILTERS, ownership: 'hired' as const }, { ...NO_FILTERS, branch: 'JPR' }, { ...NO_FILTERS, vehicleId: 'VH-01' }]) {
      const r = buildReport(S().db, id, f)
      expect(r.recon.diff, `${id} ${JSON.stringify(f)}`).toBe(0)
    }
    expect(buildReport(S().db, id, NO_FILTERS).recon.n).toBeGreaterThan(0)
  })
  it('totals really come from live expenses: cancelling one lowers R-20 by exactly its amount', () => {
    S().setRole('accounts')
    const before = buildReport(S().db, 'R-20', NO_FILTERS)
    const e = S().db.expenses.find(x => x.tripId && x.status === 'submitted' && x.erpStatus === 'not_sent' && !x.flags.includes('DUPLICATE'))!
    S().cancelExpense(e.id, 'test')
    const after = buildReport(S().db, 'R-20', NO_FILTERS)
    expect(Number(before.totals.total) - Number(after.totals.total)).toBe(e.amount)
    expect(after.recon.diff).toBe(0)
  })
  it('own + hired in R-21 add up to the R-20 total', () => {
    const a = buildReport(S().db, 'R-20', NO_FILTERS), b = buildReport(S().db, 'R-21', NO_FILTERS)
    expect(b.totals.total).toBe(a.totals.total); expect(b.totals.km).toBe(a.totals.km)
  })
  it('date filter narrows the rows', () => {
    const all = buildReport(S().db, 'R-02', NO_FILTERS).rows.length
    expect(buildReport(S().db, 'R-02', { ...NO_FILTERS, from: '2099-01-01' }).rows.length).toBe(0); expect(all).toBeGreaterThan(0)
  })
  it('cost reports are restricted by role', () => {
    expect(canOpenReport('dispatcher', 'R-20')).toBe(false); expect(canOpenReport('dispatcher', 'R-21')).toBe(false)
    expect(canOpenReport('dispatcher', 'R-02')).toBe(true); expect(canOpenReport('workshop', 'R-10')).toBe(true)
    for (const r of ['approver', 'accounts', 'admin'] as const) expect(canOpenReport(r, 'R-20')).toBe(true)
  })
})

describe('exports are structurally valid', () => {
  const cols = [{ key: 'a', header: 'Trip' }, { key: 'b', header: 'KM', num: true }]
  const rows = [{ a: 'TR-1', b: 10 }, { a: 'A & B <x>', b: 32 }]
  it('xlsx is a ZIP whose entries have correct CRCs and carry the data and totals', () => {
    const z = toXlsx('R-20', 'R-20 Trip cost', cols, rows, { a: '2 trips', b: 42 })
    const dv = new DataView(z.buffer, z.byteOffset, z.byteLength)
    expect(dv.getUint32(0, true)).toBe(0x04034b50)
    const eocd = z.length - 22; expect(dv.getUint32(eocd, true)).toBe(0x06054b50)
    const n = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true); const names: string[] = []
    for (let i = 0; i < n; i++) {
      const crc = dv.getUint32(p + 16, true), size = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), off = dv.getUint32(p + 42, true)
      names.push(new TextDecoder().decode(z.subarray(p + 46, p + 46 + nl)))
      const lnl = dv.getUint16(off + 26, true), data = z.subarray(off + 30 + lnl, off + 30 + lnl + size)
      expect(crc32(data)).toBe(crc)
      if (names[i] === 'xl/worksheets/sheet1.xml') { const x = new TextDecoder().decode(data); expect(x).toContain('A &amp; B &lt;x&gt;'); expect(x).toContain('<v>42</v>'); expect(x).toContain('2 trips') }
      p += 46 + nl
    }
    expect(names).toEqual(expect.arrayContaining(['[Content_Types].xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml']))
  })
  it('pdf has header, xref offsets that point at objects, trailer, and the title and totals', () => {
    const s = new TextDecoder().decode(toPdf('R-20 Trip cost', 'sub (x)', cols, rows, { a: '2 trips', b: 42 }))
    expect(s.startsWith('%PDF-1.4')).toBe(true); expect(s.trimEnd().endsWith('%%EOF')).toBe(true)
    const xr = Number(/startxref\n(\d+)/.exec(s)![1]); expect(s.slice(xr, xr + 4)).toBe('xref')
    const offs = [...s.slice(xr).matchAll(/(\d{10}) 00000 n/g)].map(m => Number(m[1]))
    offs.forEach((o, i) => expect(s.slice(o, o + 8)).toMatch(new RegExp(`^${i + 1} 0 obj`)))
    expect(s).toContain('(R-20 Trip cost)'); expect(s).toContain('(2 trips)'); expect(s).toContain('(42)')
  })
})

describe('DEMO-15/16 simulated API gateway', () => {
  const trip = () => S().db.trips.find(t => t.status === 'started' || t.status === 'in_transit')!
  const post = (key: string, token = 'cli_erp_7f31', amount = 450) => S().callApi({ method: 'POST', path: `/api/v1/trips/${trip().tripNo}/expenses`, token, idempotencyKey: key, body: JSON.stringify({ head: 'Loading / Unloading', amount }) })
  it('scope matrix: 200 / 401 / 403 / 404', () => {
    const c = S().db.apiClients
    expect(authorise(c, 'cli_erp_7f31', 'POST', '/api/v1/trips/TR-1/expenses').status).toBe(200)
    expect(authorise(c, 'cli_vnd_2c08', 'POST', '/api/v1/trips/TR-1/expenses').status).toBe(403)
    expect(authorise(c, 'nope', 'GET', '/api/v1/trips').status).toBe(401)
    expect(authorise(c, '', 'GET', '/api/v1/trips').status).toBe(401)
    expect(authorise(c, 'cli_erp_7f31', 'GET', '/api/v1/unknown').status).toBe(404)
  })
  it('authorised call creates one expense and a webhook event; out-of-scope is 403 and creates nothing', () => {
    const n = S().db.expenses.length
    const ok = post('K1'); expect(ok.status).toBe(201); expect(ok.createdExpNo).toMatch(/^EX-/)
    expect(S().db.expenses.length).toBe(n + 1)
    const bad = post('K2', 'cli_vnd_2c08'); expect(bad.status).toBe(403); expect(S().db.expenses.length).toBe(n + 1)
    expect(bad.refId).toMatch(/^REQ-API-/); expect(S().db.apiCalls[0].refId).toBe(bad.refId)
    expect(S().db.integrationEvents.filter(e => e.entity === 'webhook:expense.created').length).toBe(1)
    expect(S().db.audit.some(a => a.action === 'submitted_via_api')).toBe(true)
  })
  it('same Idempotency-Key never creates a second expense', () => {
    const a = post('K9'), n = S().db.expenses.length
    const b = post('K9'); expect(b.status).toBe(200); expect(b.outcome).toBe('replayed'); expect(b.createdExpNo).toBe(a.createdExpNo)
    expect(S().db.expenses.length).toBe(n)
  })
  it('POST without a key is rejected; invalid head / over-limit are 422', () => {
    expect(S().callApi({ method: 'POST', path: `/api/v1/trips/${trip().tripNo}/expenses`, token: 'cli_erp_7f31', body: '{"head":"Food","amount":10}' }).status).toBe(400)
    expect(S().callApi({ method: 'POST', path: `/api/v1/trips/${trip().tripNo}/expenses`, token: 'cli_erp_7f31', idempotencyKey: 'x', body: '{"head":"Nope","amount":10}' }).status).toBe(422)
    expect(post('K-over', 'cli_erp_7f31', 99999).status).toBe(422)
  })
  it('forced failure is traceable, replay after clearing creates exactly one expense, replaying again adds none', () => {
    const n = S().db.expenses.length
    S().setApiFail(true)
    const f = post('KF'); expect(f.status).toBe(503); expect(f.outcome).toBe('failed'); expect(S().db.expenses.length).toBe(n)
    expect(S().db.webhooks.find(w => w.event === 'sync.failed')!.lastDelivery).toBeTruthy()
    S().setApiFail(false)
    const r = S().replayApi(f.id); expect(r.status).toBe(201); expect(r.replayOf).toBe(f.id); expect(S().db.expenses.length).toBe(n + 1)
    const r2 = S().replayApi(f.id); expect(r2.outcome).toBe('replayed'); expect(S().db.expenses.length).toBe(n + 1)
    const created = S().db.apiCalls.filter(c => c.outcome === 'created').length
    expect(created).toBe(S().db.expenses.filter(e => e.createdBy.startsWith('API:')).length)
    expect(created).toBe(S().db.integrationEvents.filter(e => e.entity === 'webhook:expense.created').length)
  })
  it('only roles with api.console can call', () => {
    S().setRole('dispatcher'); expect(() => post('KD')).toThrow(/not permitted/)
  })
})
