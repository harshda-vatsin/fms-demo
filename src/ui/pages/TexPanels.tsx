// DEMO-20 panels: advance reconciliation / settlement and TEX-008 MIS. Imported only by ExpensesPage.tsx.
import { useState } from 'react'
import { act, useScopedDb, useStore } from '../../store'
import { can } from '../../domain/permissions'
import { advanceView, expenseMis, type MisBy } from '../../domain/tex'
import { fmtDateTime, fmtINR } from '../../lib/clock'
import { Badge, Card, DataTable, Status } from '../components/ui'

export function AdvancesTab() {
  const db = useScopedDb(), user = useStore(s => s.user), S = useStore.getState()
  const [sel, setSel] = useState<string | null>(null)
  const [f, setF] = useState({ trip: '', amount: '', mode: 'cash', returned: '', paid: '', note: '' })
  const a = db.advances.find(x => x.id === sel) ?? null
  const v = a ? advanceView(db, a) : null
  const trip = (id: string) => db.trips.find(t => t.id === id)
  const mayPost = can(user.role, 'expense.post')
  const openTrips = db.trips.filter(t => t.driverId && ['started', 'in_transit', 'delivered', 'closed'].includes(t.status) && !db.advances.some(x => x.tripId === t.id))
  return (
    <div className="space-y-4" data-testid="adv-tab">
      {mayPost && (
        <Card title="Issue advance"><div className="p-3 flex flex-wrap gap-2 items-end text-sm">
          <select className="input w-auto" value={f.trip} onChange={e => setF({ ...f, trip: e.target.value })} data-testid="adv-new-trip" aria-label="Trip"><option value="">Select trip</option>{openTrips.map(t => <option key={t.id} value={t.id}>{t.tripNo}</option>)}</select>
          <input className="input w-28" placeholder="Amount" value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} data-testid="adv-new-amount" />
          <select className="input w-auto" value={f.mode} onChange={e => setF({ ...f, mode: e.target.value })} aria-label="Mode"><option value="cash">Cash</option><option value="bank">Bank</option><option value="upi">UPI</option></select>
          <button className="btn-primary" data-testid="adv-issue" onClick={() => act(() => S.issueAdvance(f.trip, Number(f.amount), f.mode as 'cash'))}>Issue advance</button>
        </div></Card>)}
      <Card><DataTable testid="adv-table" rows={db.advances} empty="No advances" onRow={x => { setSel(x.id); setF(p => ({ ...p, returned: '', paid: '', note: '' })) }}
        cols={[
          { key: 'trip', header: 'Trip', render: x => trip(x.tripId)?.tripNo },
          { key: 'drv', header: 'Driver', render: x => db.drivers.find(d => d.id === x.driverId)?.name },
          { key: 'amt', header: 'Advance', className: 'text-right', render: x => fmtINR(x.amount) },
          { key: 'bal', header: 'Balance', className: 'text-right', render: x => { const w = advanceView(db, x); return <span className={w.kind === 'nil' ? '' : w.kind === 'recoverable' ? 'text-amber-700' : 'text-blue-700'}>{fmtINR(Math.abs(w.balance))} {w.kind === 'recoverable' ? 'recoverable' : w.kind === 'payable' ? 'payable' : ''}</span> } },
          { key: 'ref', header: 'Payment ref', render: x => <span className="font-mono text-xs">{x.ref}</span> },
          { key: 'st', header: 'Status', render: x => <Status value={x.status} /> },
        ]} /></Card>
      {a && v && (
        <Card title={`${trip(a.tripId)?.tripNo} · advance reconciliation`}>
          <div className="p-4 grid lg:grid-cols-2 gap-4 text-sm" data-testid="adv-detail">
            <div>
              <table className="w-full text-sm" data-testid="adv-recon"><tbody>
                <tr><td className="py-0.5">Advance paid ({a.ref})</td><td className="text-right" data-testid="adv-r-advance">{fmtINR(v.advance)}</td></tr>
                <tr><td className="py-0.5">Less: approved expenses ({v.approved.length})</td><td className="text-right" data-testid="adv-r-expenses">− {fmtINR(v.expenses)}</td></tr>
                <tr><td className="py-0.5">Less: cash returned by driver</td><td className="text-right" data-testid="adv-r-returned">− {fmtINR(v.returned)}</td></tr>
                <tr><td className="py-0.5">Add: paid to driver</td><td className="text-right" data-testid="adv-r-paid">+ {fmtINR(v.paid)}</td></tr>
                <tr className="border-t font-semibold"><td className="py-1">{v.kind === 'recoverable' ? 'Balance recoverable from driver' : v.kind === 'payable' ? 'Balance payable to driver' : 'Balance'}</td><td className="text-right" data-testid="adv-r-balance">{fmtINR(Math.abs(v.balance))}</td></tr>
              </tbody></table>
              <div className="mt-2 text-xs text-slate-600" data-testid="adv-r-check">Check: {fmtINR(v.advance)} − {fmtINR(v.expenses)} − {fmtINR(v.returned)} + {fmtINR(v.paid)} = {fmtINR(v.balance)}</div>
              {v.awaiting.length > 0 && <div className="mt-2 text-xs text-amber-700" data-testid="adv-awaiting">{v.awaiting.length} advance-funded expense(s) ({fmtINR(v.awaiting.reduce((s, e) => s + e.amount, 0))}) are not approved yet and are not counted.</div>}
              <div className="label mt-3">Expenses on this advance</div>
              <ul className="text-xs space-y-0.5" data-testid="adv-expense-list">{[...v.approved, ...v.awaiting].map(e => <li key={e.id}><b className="font-mono">{e.expNo}</b> · {e.head} · {fmtINR(e.amount)} · <Status value={e.status} /></li>)}</ul>
            </div>
            <div className="space-y-3">
              <div className="label">Settlements</div>
              {a.settlements.length === 0 && <div className="text-xs text-slate-500">None yet.</div>}
              <ul className="space-y-1.5" data-testid="adv-settlements">{a.settlements.map(s => (
                <li key={s.id} className="border rounded p-2 text-xs" data-testid="adv-settlement">
                  <div className="flex items-center gap-2 flex-wrap"><Status value={s.status === 'pending' ? 'pending' : s.status === 'approved' ? 'approved' : 'rejected'} label={s.status} />
                    <span>{s.returned ? `Returned ${fmtINR(s.returned)}` : `Paid ${fmtINR(s.payable)}`}</span><span className="text-slate-500">{fmtDateTime(s.at)} · {s.by}</span></div>
                  {s.status === 'approved' && <div className="mt-1" data-testid="adv-s-erp">{s.erpStatus === 'posted' ? <>ERP document <b className="font-mono" data-testid="adv-s-doc">{s.erpDocNo}</b></> : <span className="text-red-700">ERP posting failed: {s.erpError}</span>}
                    {s.erpStatus === 'failed' && mayPost && <button className="btn-secondary ml-2" data-testid="adv-s-retry" onClick={() => act(() => S.retrySettlement(a.id, s.id))}>Retry ERP posting</button>}</div>}
                  {s.note && <div className="text-slate-500">“{s.note}”</div>}
                </li>))}</ul>
              {mayPost && v.kind !== 'nil' && v.pending.length === 0 && (
                <div className="space-y-1.5 border-t pt-2" data-testid="adv-settle-form">
                  <div className="text-xs">{v.kind === 'recoverable' ? `Driver owes ${fmtINR(v.balance)}. Partial amounts are allowed.` : `Company owes driver ${fmtINR(-v.balance)}. Partial amounts are allowed.`}</div>
                  <div className="flex gap-2">{v.kind === 'recoverable'
                    ? <input className="input" placeholder="Cash returned by driver" value={f.returned} onChange={e => setF({ ...f, returned: e.target.value })} data-testid="adv-returned" />
                    : <input className="input" placeholder="Amount paid to driver" value={f.paid} onChange={e => setF({ ...f, paid: e.target.value })} data-testid="adv-paid" />}</div>
                  <input className="input" placeholder="Note" value={f.note} onChange={e => setF({ ...f, note: e.target.value })} data-testid="adv-note" />
                  <button className="btn-primary" data-testid="adv-settle" onClick={() => act(() => S.requestSettlement(a.id, Number(f.returned) || 0, Number(f.paid) || 0, f.note))}>Request settlement approval</button>
                </div>)}
              {v.pending.length > 0 && <Badge tone="amber">Settlement waiting for Transport Manager approval</Badge>}
            </div>
          </div>
        </Card>)}
    </div>
  )
}

export function MisTab() {
  const db = useScopedDb(), settings = useStore(s => s.settings)
  const [by, setBy] = useState<MisBy>('head')
  const m = expenseMis(db, settings, by)
  const BYS: [MisBy, string][] = [['head', 'Head'], ['vehicle', 'Vehicle'], ['driver', 'Driver'], ['route', 'Route'], ['branch', 'Branch'], ['trip', 'Trip']]
  return (
    <div className="space-y-3" data-testid="mis-tab">
      <Card><div className="p-3 flex flex-wrap gap-2 items-center text-sm">
        <span className="label m-0">Group by</span>
        {BYS.map(([k, l]) => <button key={k} className={by === k ? 'btn-primary' : 'btn-secondary'} data-testid={`mis-by-${k}`} onClick={() => setBy(k)}>{l}</button>)}
        <span className="text-xs text-slate-500 ml-2">Planned = planned KM × ₹{m.plannedRate}/KM (a demo setting, not a tariff). Cost/KM = actual cost ÷ actual KM.</span>
      </div></Card>
      <Card><DataTable testid="mis-table" rows={m.rows} empty="No trip expenses" pageSize={15}
        cols={[
          { key: 'l', header: BYS.find(b => b[0] === by)![1], render: r => r.label },
          { key: 'n', header: 'Expenses', className: 'text-right', render: r => r.n },
          { key: 'a', header: 'Actual', className: 'text-right', sort: r => r.amount, render: r => fmtINR(r.amount) },
          { key: 's', header: 'Share', className: 'text-right', render: r => `${r.share}%` },
          { key: 'k', header: 'Actual KM', className: 'text-right', render: r => r.km || '-' },
          { key: 'pk', header: 'Cost / KM', className: 'text-right', render: r => r.perKm ? `₹${r.perKm}` : '-' },
          { key: 'p', header: 'Planned', className: 'text-right', render: r => r.planned === undefined ? 'n/a' : fmtINR(r.planned) },
          { key: 'v', header: 'Variance', className: 'text-right', render: r => r.variance === undefined ? 'n/a' : <span className={r.variance > 0 ? 'text-red-700' : 'text-emerald-700'}>{r.variance > 0 ? '+' : ''}{fmtINR(r.variance)}</span> },
        ]} /></Card>
      <div className="text-sm bg-emerald-50 border border-emerald-200 rounded-md px-3 py-2" data-testid="mis-recon">
        Reconciliation: MIS total <b data-testid="mis-total">{fmtINR(m.total)}</b> = sum of {m.n} source expense(s) {fmtINR(m.ledger)}, difference <b data-testid="mis-diff">{fmtINR(m.diff)}</b>.
        {m.unlinked > 0 && <span className="text-slate-600"> {m.unlinked} expense(s) without a trip are outside this trip MIS.</span>}
      </div>
      <div className="text-[11px] text-slate-500">Cancelled, rejected and reversed expenses are excluded. Exportable MIS is on the Reports page.</div>
    </div>
  )
}
