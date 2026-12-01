import { useState } from 'react'
import { act, useScopedDb, useStore } from '../../store'
import { can } from '../../domain/permissions'
import { fmtDateTime, fmtINR, fmtNum, today } from '../../lib/clock'
import { kmStatus } from '../../domain/rules'
import { Badge, Card, DataTable, PageHeader, Ribbon, Status } from '../components/ui'
import { go, useRoute } from '../router'

const TYPE_LABEL: Record<string, string> = {
  km_extension: 'KM extension', trip_edit: 'Trip-sheet edit', stop_sequence: 'Stop-sequence change', allocation_exception: 'Allocation exception',
  expense_over_limit: 'Over-limit expense', expense_reversal: 'Expense reversal', stock_adjustment: 'Stock adjustment', stock_clearance: 'Stock clearance',
  job_card_estimate: 'Job-card estimate', advance_settlement: 'Advance settlement', closure_exception: 'Closure exception',
}

export function ApprovalsPage() {
  const db = useScopedDb()
  const user = useStore(s => s.user), decide = useStore(s => s.decideApproval)
  const [sel, setSel] = useState<string | null>(null)
  const [comment, setComment] = useState('')
  const rows = [...db.approvals].sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || b.requestedAt.localeCompare(a.requestedAt))
  const cur = db.approvals.find(a => a.id === sel)
  const mayDecide = can(user.role, 'approval.decide')
  return (
    <div>
      <PageHeader title="Approvals Inbox" subtitle="Every request with its pending approver, comments and full decision history." reqs="APR-001 · APR-002 · TRP-013 · TRP-017 · BR-12" />
      <Ribbon real="decision rights are enforced in the store: only roles with approval.decide can approve, reject or return" mocked="approver hierarchy is a single Transport Manager role in this demo" />
      {!mayDecide && <div className="mb-3 text-sm bg-amber-50 border border-amber-200 text-amber-800 rounded-md px-3 py-2" data-testid="no-decide-note">You are signed in as <b>{user.role}</b>. You can view requests and their history but cannot approve or reject them.</div>}
      <div className="grid lg:grid-cols-5 gap-4">
        <Card className="lg:col-span-3"><DataTable testid="apr-table" rows={rows} pageSize={10} onRow={a => { setSel(a.id); setComment('') }}
          cols={[
            { key: 't', header: 'Type', render: a => <b>{TYPE_LABEL[a.type]}</b> }, { key: 'r', header: 'Reference', render: a => a.refLabel },
            { key: 'by', header: 'Requested by', render: a => a.requestedBy }, { key: 'at', header: 'When', render: a => fmtDateTime(a.requestedAt) },
            { key: 's', header: 'Status', render: a => <Status value={a.status} /> },
            { key: 'p', header: 'Pending with', render: a => (a.status === 'pending' ? a.approverRole : '-') },
          ]} /></Card>
        <Card className="lg:col-span-2" title={cur ? `${TYPE_LABEL[cur.type]} · ${cur.refLabel}` : 'Select a request'}>
          {!cur ? <div className="p-4 text-slate-500 text-sm">Click a request to see its details and decision history.</div> : (
            <div className="p-4 space-y-3 text-sm" data-testid="apr-detail">
              <div><div className="label">Reason</div>{cur.reason}</div>
              <div><div className="label">Details</div>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1">{Object.entries(cur.details).map(([k, v]) => <div key={k} className="contents"><dt className="text-slate-500">{k}</dt><dd className="font-medium">{typeof v === 'number' && k.match(/amount|limit/i) ? fmtINR(v) : String(v)}</dd></div>)}</dl></div>
              <div><div className="label">Decision history</div>
                <ol className="border-l-2 border-slate-200 ml-1 space-y-2" data-testid="apr-history">{cur.history.map((h, i) => (
                  <li key={i} className="pl-3"><div className="flex items-center gap-2"><Status value={h.action === 'submitted' ? 'pending' : h.action} label={h.action} /><span className="text-xs text-slate-500">{h.by} · {fmtDateTime(h.at)}</span></div>{h.comment && <div className="text-slate-700 mt-0.5">{h.comment}</div>}</li>))}</ol></div>
              {cur.status === 'pending' && mayDecide && (
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <textarea className="input" rows={2} placeholder="Comment (mandatory to reject or return)" value={comment} onChange={e => setComment(e.target.value)} data-testid="apr-comment" />
                  <div className="flex gap-2">
                    <button className="btn-primary" data-testid="apr-approve" onClick={() => { act(() => decide(cur.id, 'approved', comment)); setComment('') }}>Approve</button>
                    <button className="btn-secondary" data-testid="apr-return" onClick={() => { act(() => decide(cur.id, 'returned', comment)) }}>Return</button>
                    <button className="btn-danger" data-testid="apr-reject" onClick={() => { act(() => decide(cur.id, 'rejected', comment)) }}>Reject</button>
                  </div>
                </div>)}
            </div>)}
        </Card>
      </div>
    </div>
  )
}

const REPORTS: [string, string, 'dashboard' | 'live' | 'phase-d' | 'defined'][] = [
  ['R-01', 'Daily transport dashboard', 'dashboard'], ['R-02', 'Trip sheet register', 'phase-d'], ['R-03', 'Trip edit / amendment report', 'defined'],
  ['R-04', 'Driver attendance and availability', 'defined'], ['R-05', 'Vehicle attendance / availability', 'defined'], ['R-06', 'Driver performance', 'defined'],
  ['R-07', 'Vehicle utilisation', 'defined'], ['R-08', 'Kilometre variance and extension', 'live'], ['R-09', 'FASTag MIS', 'defined'], ['R-10', 'Fuel MIS', 'phase-d'],
  ['R-11', 'Vehicle expense MIS', 'defined'], ['R-12', 'Statutory compliance dashboard', 'defined'], ['R-13', 'Maintenance and downtime', 'defined'],
  ['R-14', 'Accident / incident report', 'defined'], ['R-15', 'Tyre lifecycle report', 'defined'], ['R-16', 'Workshop job card report', 'defined'],
  ['R-17', 'Inventory stock report', 'defined'], ['R-18', 'Inventory consumption report', 'defined'], ['R-19', 'Stock adjustment and clearance report', 'defined'],
  ['R-20', 'Trip cost / fleet cost MIS', 'phase-d'], ['R-21', 'Own vs hired comparison', 'phase-d'], ['R-22', 'Exception and pending action report', 'defined'], ['R-23', 'Management MIS', 'defined'],
]
/** R-08 Kilometre variance and extension: target vs actual vs approved, with the approval trail. */
function ReportR08() {
  const db = useScopedDb()
  const rows = db.trips.filter(t => t.vehicleId && (t.approvedExtraKm > 0 || db.approvals.some(a => a.refId === t.id && a.type === 'km_extension') || kmStatus(t, false).excess > 0))
    .map(t => {
      const reqs = db.approvals.filter(a => a.refId === t.id && a.type === 'km_extension')
      const last = reqs[0]
      const pend = reqs.some(a => a.status === 'pending')
      const k = kmStatus(t, pend)
      return { id: t.id, trip: t, k, last, reqs }
    }).sort((a, b) => b.k.excess - a.k.excess)
  const tot = rows.reduce((s, r) => ({ target: s.target + r.trip.targetKm, extra: s.extra + r.trip.approvedExtraKm, actual: s.actual + (r.k.actual ?? 0), excess: s.excess + r.k.excess }), { target: 0, extra: 0, actual: 0, excess: 0 })
  return (
    <div>
      <button className="text-xs text-brand-600 mb-2" onClick={() => go('/reports')} data-testid="back-reports">‹ All reports</button>
      <PageHeader title="R-08 Kilometre variance and extension" subtitle="Target KM vs actual KM, excess KM, extension requests, reasons, approvers and pending approvals." reqs="R-08 · TRP-017 · BR-06" />
      <Ribbon real="every figure is computed from trips and approvals" mocked="none" phase="filters and Excel/PDF export arrive in Phase (d)" />
      <Card><DataTable testid="r08-table" rows={rows} pageSize={15} empty="No trips with KM variance or extension requests"
        cols={[
          { key: 'trip', header: 'Trip', render: r => <button className="font-semibold text-brand-700 hover:underline" onClick={() => go(`/trips/${r.trip.id}`)}>{r.trip.tripNo}</button> },
          { key: 'veh', header: 'Vehicle', className: 'whitespace-nowrap', render: r => db.vehicles.find(v => v.id === r.trip.vehicleId)?.regNo },
          { key: 'tg', header: 'Target KM', className: 'text-right', render: r => fmtNum(r.trip.targetKm) },
          { key: 'ap', header: 'Approved extra KM', className: 'text-right', render: r => fmtNum(r.trip.approvedExtraKm) },
          { key: 'al', header: 'Allowed KM', className: 'text-right', render: r => fmtNum(r.k.allowed) },
          { key: 'ac', header: 'Actual KM', className: 'text-right', render: r => (r.k.actual != null ? fmtNum(r.k.actual) : '-') },
          { key: 'ex', header: 'Excess over allowed', className: 'text-right', render: r => (r.k.excess ? <b className="text-red-700">{fmtNum(r.k.excess)}</b> : '0') },
          { key: 'st', header: 'KM status', render: r => (r.k.state === 'overrun' ? <Badge tone="red">overrun, no extension</Badge> : r.k.state === 'extension_pending' ? <Badge tone="amber">extension pending</Badge> : r.k.state === 'extension_approved' ? <Badge tone="green">within approved extension</Badge> : <Badge tone="green">within target</Badge>) },
          { key: 'rq', header: 'Requested KM', className: 'text-right', render: r => (r.last ? `+${String(r.last.details['Requested additional KM'])}` : '-') },
          { key: 'rs', header: 'Reason', render: r => r.last?.reason ?? '-' },
          { key: 'by', header: 'Requested by', render: r => r.last?.requestedBy ?? '-' },
          { key: 'dc', header: 'Approver decision', render: r => { const h = r.last?.history.at(-1); return r.last ? (r.last.status === 'pending' ? <Badge tone="amber">pending with Transport Manager</Badge> : <span><Status value={r.last.status} /> <span className="text-xs text-slate-500">{h?.by} · {fmtDateTime(h?.at)}{h?.comment ? ` · "${h.comment}"` : ''}</span></span>) : '-' } },
        ]} /></Card>
      <div className="mt-3 text-sm text-slate-600" data-testid="r08-totals">Totals: target {fmtNum(tot.target)} · approved extra {fmtNum(tot.extra)} · actual {fmtNum(tot.actual)} · excess over allowed <b>{fmtNum(tot.excess)}</b></div>
    </div>
  )
}

export function ReportsPage() {
  const route = useRoute()
  if (route.startsWith('/reports/R-08')) return <ReportR08 />
  return (
    <div>
      <PageHeader title="Reports" subtitle="Role-based standard reports with filters, drill-down and Excel/PDF export." reqs="RPT-001 · R-01..R-23" />
      <Ribbon real="R-01 (Dashboard) and R-08 are live" phase="R-02, R-10, R-20, R-21 become working reports and export is added in Phase (d); the rest stay listed as defined, not built" />
      <Card><DataTable testid="reports-table" rows={REPORTS.map(([id, name, state]) => ({ id, name, state }))} pageSize={25}
        cols={[
          { key: 'id', header: 'ID', render: r => <b className="font-mono">{r.id}</b> }, { key: 'n', header: 'Report', render: r => r.name },
          { key: 's', header: 'Demo status', render: r => (r.state === 'dashboard' ? <Badge tone="green">Live on Dashboard</Badge> : r.state === 'live' ? <Badge tone="green">Live (export in Phase d)</Badge> : r.state === 'phase-d' ? <Badge tone="blue">Working report, Phase (d)</Badge> : <Badge tone="gray">Defined, not built in demo</Badge>) },
          { key: 'a', header: '', render: r => (r.state === 'dashboard' ? <button className="btn-secondary btn-sm" onClick={() => go('/dashboard')}>Open</button> : r.state === 'live' ? <button className="btn-secondary btn-sm" data-testid={`open-${r.id}`} onClick={() => go(`/reports/${r.id}`)}>Open</button> : null) },
        ]} /></Card>
    </div>
  )
}

export function AuditPage() {
  const db = useScopedDb()
  return (
    <div>
      <PageHeader title="Audit Log" subtitle="Who changed what, when and why. Entries are append-only." reqs="NFR-06 · SEC-001 · BR-13" />
      <Card><DataTable testid="audit-table" rows={db.audit} pageSize={15} empty="No audit entries yet" searchText={a => `${a.entity} ${a.entityLabel} ${a.user} ${a.action} ${a.field}`}
        cols={[
          { key: 'ts', header: 'Time', render: a => fmtDateTime(a.ts) }, { key: 'u', header: 'User', render: a => <span>{a.user} <span className="text-[11px] text-slate-400">{a.role}</span></span> },
          { key: 'e', header: 'Record', render: a => <span><b>{a.entity}</b> {a.entityLabel}</span> }, { key: 'a', header: 'Action', render: a => a.action.replace(/_/g, ' ') },
          { key: 'f', header: 'Field', render: a => a.field ?? '-' }, { key: 'o', header: 'Old value', render: a => a.oldValue ?? '-' }, { key: 'n', header: 'New value', render: a => a.newValue ?? '-' },
          { key: 'r', header: 'Reason', render: a => a.reason ?? '-' },
        ]} /></Card>
    </div>
  )
}

export function IntegrationsPage() {
  const db = useScopedDb()
  return (
    <div>
      <PageHeader title="Integrations & API" subtitle="Interface health, error queue and API clients." reqs="ERP-001..004 · INT-* · API-001..005" />
      <Ribbon real="status, error queue and idempotency keys are modelled in the data" mocked="every external system here (ERP/Oracle, GPS, FASTag, fuel card, HR, Finance) is SIMULATED. No live connection exists" phase="retry/replay, Swagger docs and sandbox calls: Phase (d)" />
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3 mb-4" data-testid="health">
        {db.integrationHealth.map(h => (
          <div key={h.system} className="card p-3"><div className="text-xs text-slate-500">{h.system}</div><div className="mt-1"><Status value={h.status} /></div><div className="text-[10px] text-slate-400 mt-1">simulated · {fmtDateTime(h.lastSync)}</div></div>))}
      </div>
      <Card title="Interface events and error queue"><DataTable testid="int-table" rows={[...db.integrationEvents].sort((a, b) => b.ts.localeCompare(a.ts))} pageSize={12}
        cols={[
          { key: 'ts', header: 'Time', render: e => fmtDateTime(e.ts) }, { key: 's', header: 'System', render: e => e.system },
          { key: 'd', header: 'Dir.', render: e => (e.direction === 'in' ? '← in' : 'out →') }, { key: 'e', header: 'Entity', render: e => e.entity }, { key: 'r', header: 'Reference', render: e => <span className="font-mono text-xs">{e.refId}</span> },
          { key: 'st', header: 'Status', render: e => <Status value={e.status} /> }, { key: 'a', header: 'Attempts', render: e => e.attempts },
          { key: 'err', header: 'Error', render: e => <span className="text-red-700 text-xs">{e.error ?? ''}</span> },
        ]} /></Card>
      <Card title="API clients" className="mt-4"><DataTable rows={db.apiClients} empty="No API clients"
        cols={[{ key: 'n', header: 'Client', render: c => <b>{c.name}</b> }, { key: 'id', header: 'Client ID', render: c => <span className="font-mono text-xs">{c.clientId}</span> },
          { key: 'sc', header: 'Scopes', render: c => <span className="flex gap-1 flex-wrap">{c.scopes.map(s => <Badge key={s} tone="blue">{s}</Badge>)}</span> }, { key: 'st', header: 'Status', render: c => <Status value={c.status} /> }]} /></Card>
    </div>
  )
}

export function SettingsPage() {
  const s = useStore(x => x.settings), setDemoDate = useStore(x => x.setDemoDate), update = useStore(x => x.updateSettings), reset = useStore(x => x.reset)
  const [date, setDate] = useState(s.demoDate ?? '')
  const advance = useStore(x => x.advanceClock)
  const [rem, setRem] = useState(s.reminderDays.join(', '))
  return (
    <div className="max-w-3xl">
      <PageHeader title="Settings" subtitle="Demo controls and policy configuration." reqs="BR-01 · FLT-005 · TEX-004" />
      <Card title="Demo date override">
        <div className="p-4 space-y-2">
          <p className="text-sm text-slate-600">Every seeded date (document expiry, trips, attendance, feeds) is relative to the demo date, so “expiring in 20 days” stays true. Applying a date re-seeds the demo data.</p>
          <div className="flex items-end gap-2">
            <div><label className="label" htmlFor="demo-date">Demo date</label><input id="demo-date" data-testid="demo-date-input" type="date" className="input" value={date} onChange={e => setDate(e.target.value)} /></div>
            <button className="btn-primary" data-testid="demo-date-apply" onClick={() => setDemoDate(date || null)}>Apply &amp; re-seed</button>
            <button className="btn-secondary" onClick={() => { setDate(''); setDemoDate(null) }}>Use system date</button>
          </div>
          <div className="text-xs text-slate-500">Effective today: <b data-testid="effective-date">{today()}</b></div>
        </div>
      </Card>
      <Card title="Allocation policy" className="mt-4">
        <div className="p-4 grid sm:grid-cols-3 gap-3 text-sm">
          <div><label className="label">Expiring documents (within N days)</label><input type="number" className="input" min={1} value={s.docWarnDays} data-testid="warn-days" onChange={e => update({ docWarnDays: Math.max(1, Number(e.target.value)) })} /></div>
          <div><label className="label">Expiring document policy</label>
            <select className="input" value={s.expiringDocPolicy} data-testid="expiring-policy" onChange={e => update({ expiringDocPolicy: e.target.value as 'warn' | 'block' })}><option value="warn">Warn</option><option value="block">Block</option></select></div>
          <div><label className="label">Expired documents</label><div className="py-1.5"><Badge tone="red">Always block</Badge></div></div>
        </div>
      </Card>
      <Card title="Move the clock without re-seeding" className="mt-4">
        <div className="p-4 space-y-2 text-sm">
          <p className="text-slate-600">Applying a demo date re-seeds everything relative to it. These buttons instead keep the data and move time forward, so documents genuinely expire and reminders fire.</p>
          <div className="flex gap-2"><button className="btn-secondary" data-testid="advance-7" onClick={() => advance(7)}>+7 days</button><button className="btn-secondary" data-testid="advance-30" onClick={() => advance(30)}>+30 days</button><button className="btn-secondary" data-testid="advance-90" onClick={() => advance(90)}>+90 days</button></div>
        </div>
      </Card>
      <Card title="Reminders, approval limits and driver-flow policy" className="mt-4">
        <div className="p-4 grid sm:grid-cols-2 gap-4 text-sm">
          <div><label className="label">Document reminder thresholds (days, comma separated)</label><div className="flex gap-2"><input className="input" value={rem} onChange={e => setRem(e.target.value)} data-testid="reminder-days" /><button className="btn-secondary" data-testid="reminder-save" onClick={() => { const n = rem.split(',').map(x => Number(x.trim())).filter(x => x > 0); if (n.length) update({ reminderDays: n.sort((a, b) => b - a) }) }}>Save</button></div></div>
          <div><label className="label">Job-card estimate needing approval above (₹)</label><input type="number" className="input" value={s.jobCardApprovalLimit} onChange={e => update({ jobCardApprovalLimit: Math.max(0, Number(e.target.value)) })} data-testid="jc-limit" /></div>
          <div><label className="label">Stock adjustment needing approval above (₹)</label><input type="number" className="input" value={s.approvalThresholds.stockAdjustment} onChange={e => update({ approvalThresholds: { ...s.approvalThresholds, stockAdjustment: Math.max(0, Number(e.target.value)) } })} data-testid="adj-limit" /></div>
          <div><label className="label">Stock clearance needing approval above (₹)</label><input type="number" className="input" value={s.approvalThresholds.stockClearance} onChange={e => update({ approvalThresholds: { ...s.approvalThresholds, stockClearance: Math.max(0, Number(e.target.value)) } })} data-testid="clr-limit" /></div>
          <label className="flex items-center gap-2 sm:col-span-2"><input type="checkbox" checked={s.requireLoadingMilestones} onChange={e => update({ requireLoadingMilestones: e.target.checked })} data-testid="req-loading" /> Require loading and dispatch before the first delivery and before closure (TRP-011)</label>
        </div>
      </Card>
      <Card title="Expense limits (per head)" className="mt-4">
        <div className="p-4 grid sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">{Object.entries(s.expenseLimits).map(([h, v]) => <div key={h} className="flex justify-between"><span>{h}</span><b>{fmtINR(v)}</b></div>)}</div>
      </Card>
      <div className="mt-4"><button className="btn-secondary" onClick={() => reset()}>Reset demo data</button></div>
    </div>
  )
}
