import { useState } from 'react'
import { act, useScopedDb, useStore } from '../../store'
import { can } from '../../domain/permissions'
import { matchFeedToTrip } from '../../domain/rules'
import { EXPENSE_HEADS } from '../../domain/seed'
import { fmtDateTime, fmtINR, nowISO } from '../../lib/clock'
import { Badge, Card, DataTable, PageHeader, Ribbon, Status, Tabs } from '../components/ui'
import { go } from '../router'
import { AdvancesTab, MisTab } from './TexPanels'
import type { Db, Expense } from '../../domain/types'

const sum = (xs: { amount: number }[]) => xs.reduce((s, x) => s + x.amount, 0)
const TRIP_HEADS = EXPENSE_HEADS.filter(h => h !== 'Fuel / Diesel' && h !== 'FASTag / Toll')
const blankForm = () => ({ kind: 'fuel' as 'fuel' | 'fastag' | 'trip', vehicleId: '', tripId: '', dateTime: nowISO().slice(0, 16), head: TRIP_HEADS[0], litres: '', rate: '', amount: '', odometer: '', station: '', invoiceNo: '', plaza: '', txnId: '', description: '', mode: 'cash' as Expense['mode'], evidence: [] as string[] })

/** The five fields the duplicate check (BR-08) compares. Shown on screen so the evaluator can see the keys. */
function keysOf(e: Expense, db: Db) {
  const v = db.vehicles.find(x => x.id === e.vehicleId)?.regNo ?? '?'
  return `${v} | ${e.dateTime.slice(0, 10)} | ₹${e.amount} | ${e.head} | ${(e.txnId || e.invoiceNo || '').trim() || '(no reference)'}`   // compared case-insensitively, shown as entered
}

export function ExpensesPage() {
  const db = useScopedDb()
  const user = useStore(s => s.user), erpFail = useStore(s => s.sim.erpFail)
  const S = useStore.getState()
  const [tab, setTab] = useState('all')
  const [onlyEx, setOnlyEx] = useState(false)
  const [selId, setSelId] = useState<string | null>(null)
  const [reason, setReason] = useState(''), [feedReason, setFeedReason] = useState('')
  const [cf, setCf] = useState(blankForm())
  const [ed, setEd] = useState({ amount: '', head: '', description: '', corr: '' })

  const veh = (id?: string) => db.vehicles.find(v => v.id === id)
  const trip = (id?: string) => db.trips.find(t => t.id === id)
  const all = [...db.expenses].sort((a, b) => b.dateTime.localeCompare(a.dateTime) || b.id.localeCompare(a.id))
  const rows = all.filter(e => !onlyEx || e.flags.length > 0 || e.erpStatus === 'failed')
  const sel = db.expenses.find(e => e.id === selId)
  const selDup = sel?.duplicateOfId ? db.expenses.find(e => e.id === sel.duplicateOfId) : undefined
  const selEvent = sel ? db.integrationEvents.find(e => e.idempotencyKey === `ERP-expense_posting-${sel.expNo}`) : undefined
  const selAudit = sel ? db.audit.filter(a => a.entityId === sel.id) : []
  const mayEnter = can(user.role, 'expense.enter')

  const tripsOfVehicle = db.trips.filter(t => t.vehicleId === cf.vehicleId).sort((a, b) => b.plannedStart.localeCompare(a.plannedStart)).slice(0, 8)
  const setNum = (k: 'litres' | 'rate', v: string) => {
    const n = { ...cf, [k]: v }
    const l = Number(n.litres), r = Number(n.rate)
    setCf(l > 0 && r > 0 ? { ...n, amount: String(Math.round(l * r)) } : n)
  }
  const sample = () => {
    const t = db.trips.find(x => x.status === 'started' || x.status === 'in_transit')
    if (!t) return
    setCf({ ...blankForm(), kind: 'fuel', vehicleId: t.vehicleId!, tripId: t.id, litres: '100', rate: '91.5', amount: '9150', odometer: String((t.openingKm ?? 0) + 120), station: 'HPCL Shahpura Pump', invoiceNo: 'INV-90417', mode: 'cash', evidence: [] })
  }
  const submit = () => {
    const r = act(() => S.addExpense({
      kind: cf.kind, head: cf.kind === 'trip' ? cf.head : undefined, vehicleId: cf.vehicleId, tripId: cf.tripId, dateTime: cf.dateTime.length === 16 ? `${cf.dateTime}:00` : cf.dateTime,
      amount: Number(cf.amount), mode: cf.kind === 'fastag' ? 'fastag' : cf.mode, litres: cf.litres ? Number(cf.litres) : undefined, rate: cf.rate ? Number(cf.rate) : undefined,
      odometer: cf.odometer ? Number(cf.odometer) : undefined, station: cf.station || undefined, plaza: cf.plaza || undefined, txnId: cf.txnId || undefined,
      invoiceNo: cf.invoiceNo || undefined, description: cf.description || undefined, evidence: cf.evidence,
    }))
    if (r) { setSelId(r.expense.id); setTab('all'); setCf(blankForm()) }
  }
  const submitDuplicate = () => {
    const base = sel ?? db.expenses[db.expenses.length - 1]
    if (!base || !base.vehicleId || !base.tripId) { S.notify('error', 'Select an expense linked to a vehicle and trip first'); return }
    const r = act(() => S.addExpense({ kind: base.kind, head: base.head, vehicleId: base.vehicleId!, tripId: base.tripId!, dateTime: base.dateTime, amount: base.amount, mode: base.mode, litres: base.litres, rate: base.rate, odometer: base.odometer, station: base.station, plaza: base.plaza, txnId: base.txnId, invoiceNo: base.invoiceNo, description: base.description, evidence: base.evidence.length ? base.evidence : ['copy.jpg'] }))
    if (r) setSelId(r.expense.id)
  }

  const stmt = (type: 'fastag' | 'fuel') => {
    const lines = db.feed.filter(f => f.type === type), imp = lines.filter(f => f.matchedExpenseId)
    return { n: lines.length, total: sum(lines), impN: imp.length, impTotal: sum(imp), openN: lines.length - imp.length, openTotal: sum(lines) - sum(imp) }
  }

  return (
    <div>
      <PageHeader title="Expenses" subtitle="FASTag, fuel and trip expenses: capture, validate, verify, approve and post to ERP, with reconciliation." reqs="FLT-007 · FLT-008 · FLT-010 · ERP-003 · BR-08 · BR-09 · BR-10"
        actions={<>
          {mayEnter && <button className="btn-secondary" data-testid="dup-btn" onClick={submitDuplicate}>Submit duplicate</button>}
          {(can(user.role, 'expense.post') || user.role === 'admin') && <button className={erpFail ? 'btn-danger' : 'btn-secondary'} data-testid="erp-fail-btn" onClick={() => S.setErpFail(!erpFail)}>{erpFail ? 'ERP failure FORCED (click to clear)' : 'Force ERP failure'}</button>}
        </>} />
      <Ribbon real="validation, duplicate keys, linkage rules, approval flow, posting idempotency and reconciliation totals" mocked="FASTag / fuel-card statements and ERP (Oracle) responses: the failure and document numbers are produced locally" />
      {erpFail && <div className="mb-3 text-sm bg-red-50 border border-red-200 text-red-700 rounded-md px-3 py-2" data-testid="erp-fail-banner">ERP failure is forced (simulated). The next posting will fail with ERP-503 and can be retried after clearing it.</div>}
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'all', label: 'Expense register', count: all.length }, { id: 'capture', label: 'Capture expense' },
        { id: 'feed', label: 'Statement feed & reconciliation', count: db.feed.filter(f => !f.matchedExpenseId).length || undefined }, { id: 'adv', label: 'Advances', count: db.advances.length }, { id: 'mis', label: 'Trip cost MIS' }]} />

      {tab === 'all' && (
        <div className="space-y-4">
          <Card>
            <label className="flex items-center gap-2 px-3 pt-3 text-sm"><input type="checkbox" checked={onlyEx} onChange={e => setOnlyEx(e.target.checked)} data-testid="only-exceptions" /> Show exceptions only (duplicate, over limit, ERP failed)</label>
            <DataTable testid="exp-table" rows={rows} pageSize={10} onRow={e => { setSelId(e.id); setReason(''); setEd({ amount: String(e.amount), head: e.head, description: e.description ?? '', corr: '' }) }} searchText={e => `${e.expNo} ${e.head} ${veh(e.vehicleId)?.regNo} ${trip(e.tripId)?.tripNo} ${e.txnId} ${e.invoiceNo} ${e.erpDocNo ?? ''}`}
              cols={[
                { key: 'no', header: 'Exp. no.', render: e => <b className="font-mono text-xs">{e.expNo}</b> },
                { key: 'dt', header: 'Date', sort: e => e.dateTime, render: e => fmtDateTime(e.dateTime) },
                { key: 'head', header: 'Head', render: e => e.head },
                { key: 'veh', header: 'Vehicle', className: 'whitespace-nowrap', render: e => veh(e.vehicleId)?.regNo ?? '-' },
                { key: 'trip', header: 'Trip', render: e => trip(e.tripId)?.tripNo ?? <Badge tone="red">unlinked</Badge> },
                { key: 'amt', header: 'Amount', sort: e => e.amount, className: 'text-right', render: e => fmtINR(e.amount) },
                { key: 'st', header: 'Status', render: e => <Status value={e.status} /> },
                { key: 'erp', header: 'ERP', render: e => <div><Status value={e.erpStatus} />{e.erpDocNo && <span className="ml-1 text-[10px] text-slate-500 font-mono">{e.erpDocNo}</span>}{e.erpError && <div className="text-[11px] text-red-700 mt-0.5 max-w-[220px]">{e.erpError}</div>}</div> },
                { key: 'fl', header: 'Flags', render: e => <span className="flex gap-1 flex-wrap">{e.flags.map(f => <Badge key={f} tone={f === 'DUPLICATE' ? 'red' : 'amber'}>{f.replace(/_/g, ' ').toLowerCase()}</Badge>)}</span> },
              ]} />
          </Card>

          {sel && (
            <Card title={`${sel.expNo} · ${sel.head}`} right={<span className="flex gap-1"><Status value={sel.status} /><Status value={sel.erpStatus} label={`ERP ${sel.erpStatus.replace('_', ' ')}`} /></span>}>
              <div className="p-4 grid lg:grid-cols-3 gap-4 text-sm" data-testid="exp-detail">
                <div className="space-y-2">
                  <div className="label">Linkage (BR-10)</div>
                  <div>Vehicle <b data-testid="exp-vehicle">{veh(sel.vehicleId)?.regNo ?? 'none'}</b></div>
                  <div>Trip {sel.tripId ? <button className="font-semibold text-brand-700 hover:underline" data-testid="exp-trip" onClick={() => go(`/trips/${sel.tripId}`)}>{trip(sel.tripId)?.tripNo}</button> : <Badge tone="red">not linked to a trip{sel.description ? `: ${sel.description}` : ''}</Badge>}</div>
                  <div>Driver {db.drivers.find(d => d.id === sel.driverId)?.name ?? '-'}</div>
                  <div>Amount <b>{fmtINR(sel.amount)}</b>{sel.litres != null && <> · {sel.litres} L @ ₹{sel.rate}</>}{sel.odometer != null && <> · odometer {sel.odometer}</>}</div>
                  <div>{sel.station ?? sel.plaza ?? '-'} · {sel.mode.replace('_', ' ')} · source {sel.source.replace('_', ' ')}</div>
                  <div><span className="label">Evidence</span><div className="flex gap-1 flex-wrap" data-testid="exp-evidence">{sel.evidence.length ? sel.evidence.map(f => <Badge key={f} tone="blue">📎 {f}</Badge>) : <Badge tone="gray">none</Badge>}</div></div>
                </div>
                <div className="space-y-2">
                  <div className="label">Duplicate check keys (BR-08)</div>
                  <div className="font-mono text-xs bg-slate-50 border border-slate-200 rounded px-2 py-1.5" data-testid="exp-keys">{keysOf(sel, db)}</div>
                  <div className="text-xs" data-testid="exp-dup-result">
                    {selDup ? <span className="text-red-700"><b>Duplicate of {selDup.expNo}</b>: vehicle, date, amount, head and reference all match. Held for review: cannot be verified, approved or posted.</span>
                      : sel.flags.includes('POSSIBLE_DUPLICATE') ? <span className="text-amber-700">Possible duplicate: same vehicle, date, amount and head with a different reference. Check the bill.</span>
                        : <span className="text-emerald-700">No other live expense matches these keys.</span>}
                  </div>
                  <div className="label pt-1">ERP posting (ERP-003)</div>
                  <div data-testid="exp-erp">{sel.erpDocNo ? <>ERP document <b className="font-mono">{sel.erpDocNo}</b></> : sel.erpError ? <span className="text-red-700">{sel.erpError}</span> : <span className="text-slate-500">Not posted yet</span>}</div>
                  {selEvent && <div className="text-xs text-slate-500" data-testid="exp-attempts">Attempts {selEvent.attempts} · HTTP {selEvent.httpStatus ?? '-'} · idempotency key <span className="font-mono">{selEvent.idempotencyKey}</span></div>}
                  <div className="text-xs text-slate-500">Cost centre {sel.costCentre ?? '-'}</div>
                </div>
                <div className="space-y-2">
                  <div className="label">Actions</div>
                  <input className="input" placeholder="Reason / comment" value={reason} onChange={e => setReason(e.target.value)} data-testid="exp-reason" />
                  <div className="flex flex-wrap gap-2">
                    {can(user.role, 'expense.verify') && sel.status === 'submitted' && <button className="btn-primary" data-testid="exp-verify" onClick={() => act(() => S.verifyExpense(sel.id))}>Verify</button>}
                    {can(user.role, 'approval.decide') && sel.status === 'verified' && <button className="btn-primary" data-testid="exp-approve" onClick={() => act(() => S.approveExpense(sel.id, reason))}>Approve</button>}
                    {can(user.role, 'expense.post') && sel.status === 'approved' && sel.erpStatus !== 'posted' && <button className="btn-primary" data-testid="exp-post" onClick={() => act(() => S.postExpense(sel.id))}>{sel.erpStatus === 'failed' ? 'Retry posting' : 'Post to ERP'}</button>}
                    {can(user.role, 'expense.verify') && sel.flags.includes('DUPLICATE') && <button className="btn-secondary" data-testid="exp-clear-dup" onClick={() => act(() => S.clearDuplicate(sel.id, reason))}>Not a duplicate</button>}
                    {can(user.role, 'expense.amend') && !['cancelled', 'reversed', 'rejected'].includes(sel.status) && <button className="btn-secondary" data-testid="exp-cancel" onClick={() => act(() => S.cancelExpense(sel.id, reason))}>Cancel (no delete)</button>}
                    <button className="btn-secondary" data-testid="exp-delete" onClick={() => act(() => S.attemptDelete('Expense'))}>Delete</button>
                  </div>
                  <div className="text-[11px] text-slate-500">Flow: submitted → verified (Accounts) → approved (Transport Manager) → posted (Accounts). Records are never deleted.</div>
                  {(mayEnter || can(user.role, 'expense.amend')) && sel.erpStatus !== 'posted' && !['cancelled', 'reversed', 'rejected'].includes(sel.status) && (
                    <div className="border-t border-slate-100 pt-2 space-y-1.5" data-testid="exp-edit">
                      <div className="label">Edit (reason above is mandatory; before/after is audited)</div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input className="input" value={ed.amount} onChange={e => setEd({ ...ed, amount: e.target.value })} data-testid="exp-edit-amount" aria-label="Amount" />
                        <select className="input" value={ed.head} onChange={e => setEd({ ...ed, head: e.target.value })} data-testid="exp-edit-head" aria-label="Head">{EXPENSE_HEADS.map(h => <option key={h}>{h}</option>)}</select>
                        <input className="input col-span-2" placeholder="Description" value={ed.description} onChange={e => setEd({ ...ed, description: e.target.value })} data-testid="exp-edit-desc" />
                      </div>
                      <button className="btn-secondary" data-testid="exp-edit-save" onClick={() => act(() => S.amendExpense(sel.id, { amount: Number(ed.amount), head: ed.head, description: ed.description }, reason))}>Save edit</button>
                    </div>)}
                  {sel.erpStatus === 'posted' && sel.status !== 'reversed' && can(user.role, 'expense.amend') && (
                    <div className="border-t border-slate-100 pt-2 space-y-1.5" data-testid="exp-reversal">
                      <div className="label">Posted to ERP: controlled reversal (TEX-009)</div>
                      <input className="input" placeholder="Corrected amount (optional: re-enter as a new expense)" value={ed.corr} onChange={e => setEd({ ...ed, corr: e.target.value })} data-testid="exp-corr-amount" />
                      <button className="btn-secondary" data-testid="exp-reverse" onClick={() => act(() => S.requestExpenseReversal(sel.id, reason, ed.corr ? Number(ed.corr) : undefined))}>Request reversal / amendment</button>
                    </div>)}
                  {sel.flags.includes('REVERSAL_ERP_FAILED') && can(user.role, 'expense.amend') && <button className="btn-primary" data-testid="exp-retry-reversal" onClick={() => act(() => S.retryReversal(sel.id))}>Retry ERP reversal</button>}
                  {sel.erpReversalDocNo && <div className="text-xs" data-testid="exp-reversal-doc">Reversed in ERP as <b className="font-mono">{sel.erpReversalDocNo}</b>{db.expenses.find(x => x.amendOfId === sel.id) && <> · corrected entry {db.expenses.find(x => x.amendOfId === sel.id)!.expNo}</>}</div>}
                  {sel.amendOfId && <div className="text-xs" data-testid="exp-amend-of">Corrects {db.expenses.find(x => x.id === sel.amendOfId)?.expNo} (reversed)</div>}
                </div>
                <div className="lg:col-span-3" data-testid="exp-history"><div className="label">History</div>
                  {!selAudit.length && <div className="text-xs text-slate-500">No history entries.</div>}
                  {selAudit.map(a => <div key={a.id} className="text-xs border-t border-slate-100 py-1">{fmtDateTime(a.ts)} · <b>{a.action.replace(/_/g, ' ')}</b> · {a.user} ({a.role}){a.newValue ? ` · ${a.action === 'edited' && a.field ? `${a.field}: ` : ''}${a.oldValue ? `${a.oldValue} → ` : ''}${a.newValue}` : ''}{a.reason ? ` · ${a.reason}` : ''}</div>)}</div>
              </div>
            </Card>)}
        </div>
      )}

      {tab === 'capture' && (
        <Card title="Capture an expense (office entry)">
          {!mayEnter ? <div className="p-4 text-sm text-slate-500">Your role cannot enter expenses.</div> : (
            <div className="p-4 space-y-3 text-sm" data-testid="capture-form">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <div><label className="label">Type</label><select className="input" value={cf.kind} onChange={e => setCf({ ...cf, kind: e.target.value as 'fuel' | 'fastag' | 'trip' })} data-testid="cap-kind"><option value="fuel">Fuel</option><option value="fastag">FASTag / toll</option><option value="trip">Other trip expense</option></select></div>
                <div><label className="label">Vehicle</label><select className="input" value={cf.vehicleId} onChange={e => setCf({ ...cf, vehicleId: e.target.value, tripId: '' })} data-testid="cap-vehicle"><option value="">Select…</option>{db.vehicles.map(v => <option key={v.id} value={v.id}>{v.regNo}</option>)}</select></div>
                <div className="col-span-2"><label className="label">Trip (mandatory link)</label><select className="input" value={cf.tripId} onChange={e => setCf({ ...cf, tripId: e.target.value })} data-testid="cap-trip"><option value="">Select…</option>{tripsOfVehicle.map(t => <option key={t.id} value={t.id}>{t.tripNo} · {fmtDateTime(t.plannedStart)} · {t.destinationSummary}</option>)}</select></div>
                <div><label className="label">Date and time</label><input type="datetime-local" className="input" value={cf.dateTime} onChange={e => setCf({ ...cf, dateTime: e.target.value })} data-testid="cap-datetime" /></div>
                {cf.kind === 'trip' && <div><label className="label">Expense head</label><select className="input" value={cf.head} onChange={e => setCf({ ...cf, head: e.target.value })} data-testid="cap-head">{TRIP_HEADS.map(h => <option key={h}>{h}</option>)}</select></div>}
                {cf.kind === 'fuel' && <>
                  <div><label className="label">Litres</label><input className="input" value={cf.litres} onChange={e => setNum('litres', e.target.value)} data-testid="cap-litres" /></div>
                  <div><label className="label">Rate / litre (₹)</label><input className="input" value={cf.rate} onChange={e => setNum('rate', e.target.value)} data-testid="cap-rate" /></div>
                  <div><label className="label">Odometer</label><input className="input" value={cf.odometer} onChange={e => setCf({ ...cf, odometer: e.target.value })} data-testid="cap-odometer" /></div>
                  <div><label className="label">Station / vendor</label><input className="input" value={cf.station} onChange={e => setCf({ ...cf, station: e.target.value })} data-testid="cap-station" /></div>
                  <div><label className="label">Bill / invoice no.</label><input className="input" value={cf.invoiceNo} onChange={e => setCf({ ...cf, invoiceNo: e.target.value })} data-testid="cap-invoice" /></div></>}
                {cf.kind === 'fastag' && <>
                  <div><label className="label">Toll plaza</label><input className="input" value={cf.plaza} onChange={e => setCf({ ...cf, plaza: e.target.value })} data-testid="cap-plaza" /></div>
                  <div><label className="label">FASTag transaction ID</label><input className="input" value={cf.txnId} onChange={e => setCf({ ...cf, txnId: e.target.value })} data-testid="cap-txn" /></div></>}
                <div><label className="label">Amount (₹)</label><input className="input" value={cf.amount} onChange={e => setCf({ ...cf, amount: e.target.value })} data-testid="cap-amount" /></div>
                {cf.kind !== 'fastag' && <div><label className="label">Payment mode</label><select className="input" value={cf.mode} onChange={e => setCf({ ...cf, mode: e.target.value as Expense['mode'] })} data-testid="cap-mode"><option value="cash">Cash</option><option value="card">Card</option><option value="fuel_card">Fuel card</option><option value="upi">UPI</option><option value="advance">From advance</option></select></div>}
                {cf.kind === 'trip' && <div className="col-span-2"><label className="label">Description</label><input className="input" value={cf.description} onChange={e => setCf({ ...cf, description: e.target.value })} data-testid="cap-desc" /></div>}
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button className="btn-secondary" data-testid="cap-attach" onClick={() => setCf({ ...cf, evidence: [...cf.evidence, `${cf.kind === 'fuel' ? 'fuel_bill' : 'receipt'}_${cf.evidence.length + 1}.jpg`] })}>📎 Attach bill (simulated)</button>
                <span className="flex gap-1" data-testid="cap-evidence">{cf.evidence.map(f => <Badge key={f} tone="blue">{f}</Badge>)}</span>
                <span className="flex-1" /><button className="btn-secondary" data-testid="cap-sample" onClick={sample}>Fill a sample fuel bill</button>
                <button className="btn-primary" data-testid="cap-submit" onClick={submit}>Submit expense</button>
              </div>
              <div className="text-[11px] text-slate-500">Validated on submit: vehicle and trip linkage, amount = litres × rate, mandatory bill, over-limit approval, duplicate keys.</div>
            </div>)}
        </Card>
      )}

      {tab === 'feed' && (
        <div className="space-y-4">
          <Card title="Statement reconciliation: provider statement vs expenses in the app">
            <div className="p-3" data-testid="recon-summary">
              <table className="w-full text-sm"><thead><tr>{['Source', 'Statement lines', 'Statement ₹', 'Imported lines', 'Imported ₹', 'Open lines', 'Open ₹', 'Status'].map(h => <th key={h} className="th">{h}</th>)}</tr></thead>
                <tbody>{(['fastag', 'fuel'] as const).map(t => { const s = stmt(t); return (
                  <tr key={t} data-testid={`recon-${t}`}><td className="td font-semibold">{t === 'fastag' ? 'FASTag statement' : 'Fuel-card statement'}</td><td className="td">{s.n}</td><td className="td">{fmtINR(s.total)}</td><td className="td">{s.impN}</td><td className="td">{fmtINR(s.impTotal)}</td><td className="td">{s.openN}</td><td className="td">{fmtINR(s.openTotal)}</td>
                    <td className="td">{s.openN === 0 ? <Badge tone="green">Reconciled</Badge> : <Badge tone="amber">{s.openN} open, {fmtINR(s.openTotal)} difference</Badge>}</td></tr>) })}</tbody></table>
            </div>
          </Card>
          <Card title="Statement lines">
            {can(user.role, 'expense.verify') && <div className="p-3 border-b border-slate-100"><input className="input max-w-lg" placeholder="Reason to book an unmatched line to the vehicle only (no trip)" value={feedReason} onChange={e => setFeedReason(e.target.value)} data-testid="feed-reason" /></div>}
            <DataTable testid="feed-table" rows={[...db.feed].sort((a, b) => b.dateTime.localeCompare(a.dateTime))} pageSize={12}
              cols={[
                { key: 'type', header: 'Source', render: f => (f.type === 'fastag' ? 'FASTag' : 'Fuel card') },
                { key: 'ref', header: 'Provider ref', render: f => <span className="font-mono text-xs">{f.ref}</span> },
                { key: 'dt', header: 'Date', render: f => fmtDateTime(f.dateTime) },
                { key: 'reg', header: 'Vehicle', className: 'whitespace-nowrap', render: f => f.regNo },
                { key: 'where', header: 'Plaza / station', render: f => f.where },
                { key: 'amt', header: 'Amount', className: 'text-right', render: f => fmtINR(f.amount) },
                {
                  key: 'match', header: 'Reconciliation', render: f => {
                    if (f.matchedExpenseId) return <span><Status value="posted" label="imported" /> <span className="text-xs text-slate-500">{db.expenses.find(e => e.id === f.matchedExpenseId)?.expNo}</span></span>
                    const m = matchFeedToTrip(db, f)
                    return m.trip ? <Badge tone="blue">matches {m.trip.tripNo}</Badge> : <Badge tone="red" title={f.note}>unmatched{!m.vehicle ? ' (unknown tag)' : ' (no trip)'}</Badge>
                  },
                },
                {
                  key: 'act', header: '', render: f => {
                    if (f.matchedExpenseId || !can(user.role, 'expense.verify')) return null
                    const m = matchFeedToTrip(db, f)
                    return <button className="btn-secondary btn-sm whitespace-nowrap" data-testid={`feed-import-${f.ref}`} onClick={() => act(() => S.importFeed(f.id, undefined, feedReason))}>{m.trip ? 'Import' : m.vehicle ? 'Import (vehicle only)' : 'Import'}</button>
                  },
                },
              ]} />
          </Card>
        </div>
      )}

      {tab === 'adv' && <AdvancesTab />}
      {tab === 'mis' && <MisTab />}
    </div>
  )
}
