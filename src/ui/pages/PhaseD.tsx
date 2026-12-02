import { useMemo, useState } from 'react'
import { act, useScopedDb, useStore } from '../../store'
import { can } from '../../domain/permissions'
import { ENDPOINTS, API_VERSION } from '../../domain/api'
import { NO_FILTERS, REPORT_META, buildReport, canOpenReport, drillExpenses, filterTrips, type ReportFilters, type ReportId } from '../../domain/reports'
import { fmtDateTime, fmtINR, today } from '../../lib/clock'
import { XLSX_MIME, download, toPdf, toXlsx } from '../../lib/export'
import { Badge, Card, DataTable, PageHeader, Ribbon, Status, Tabs } from '../components/ui'
import { go, useRoute } from '../router'
import { ReportR08 } from './Control'

const LIVE: ReportId[] = ['R-02', 'R-10', 'R-20', 'R-21']
const REPORTS: [string, string][] = [
  ['R-01', 'Daily transport dashboard'], ['R-02', 'Trip sheet register'], ['R-03', 'Trip edit / amendment report'], ['R-04', 'Driver attendance and availability'],
  ['R-05', 'Vehicle attendance / availability'], ['R-06', 'Driver performance'], ['R-07', 'Vehicle utilisation'], ['R-08', 'Kilometre variance and extension'], ['R-09', 'FASTag MIS'],
  ['R-10', 'Fuel MIS'], ['R-11', 'Vehicle expense MIS'], ['R-12', 'Statutory compliance dashboard'], ['R-13', 'Maintenance and downtime'], ['R-14', 'Accident / incident report'],
  ['R-15', 'Tyre lifecycle report'], ['R-16', 'Workshop job card report'], ['R-17', 'Inventory stock report'], ['R-18', 'Inventory consumption report'],
  ['R-19', 'Stock adjustment and clearance report'], ['R-20', 'Trip cost / fleet cost MIS'], ['R-21', 'Own vs hired comparison'], ['R-22', 'Exception and pending action report'], ['R-23', 'Management MIS'],
]

export function ReportsPage() {
  const route = useRoute(), role = useStore(s => s.user.role)
  if (route.startsWith('/reports/R-08')) return <ReportR08 />
  const m = route.match(/^\/reports\/(R-\d\d)/)
  if (m && (LIVE as string[]).includes(m[1])) return <ReportView id={m[1] as ReportId} />
  return (
    <div>
      <PageHeader title="Reports" subtitle="Role-based standard reports with filters, drill-down and Excel/PDF export." reqs="RPT-001 · R-01..R-23" />
      <Ribbon real="R-01, R-02, R-08, R-10, R-20 and R-21 are working reports on live data (R-02/10/20/21 export to real .xlsx and .pdf files)" mocked="the other 17 reports are defined in the catalogue but not built: mock-only" />
      <Card><DataTable testid="reports-table" rows={REPORTS.map(([id, name]) => ({ id, name }))} pageSize={25}
        cols={[
          { key: 'id', header: 'ID', render: r => <b className="font-mono">{r.id}</b> }, { key: 'n', header: 'Report', render: r => r.name },
          { key: 's', header: 'Demo status', render: r => {
            if (r.id === 'R-01') return <Badge tone="green">Live on Dashboard</Badge>
            if (r.id === 'R-08') return <Badge tone="green">Live</Badge>
            if ((LIVE as string[]).includes(r.id)) return canOpenReport(role, r.id as ReportId) ? <Badge tone="green">Live, export Excel / PDF</Badge> : <Badge tone="red">Access restricted</Badge>
            return <Badge tone="gray">Defined, mock-only</Badge>
          } },
          { key: 'a', header: '', render: r => (r.id === 'R-01' ? <button className="btn-secondary btn-sm" onClick={() => go('/dashboard')}>Open</button>
            : r.id === 'R-08' || (LIVE as string[]).includes(r.id) ? <button className="btn-secondary btn-sm" data-testid={`open-${r.id}`} onClick={() => go(`/reports/${r.id}`)}>Open</button> : null) },
        ]} /></Card>
    </div>
  )
}

function ReportView({ id }: { id: ReportId }) {
  const db = useScopedDb(), user = useStore(s => s.user)
  const [f, setF] = useState<ReportFilters>(NO_FILTERS)
  const [sel, setSel] = useState<string | null>(null)
  const allowed = canOpenReport(user.role, id)
  const rep = useMemo(() => (allowed ? buildReport(db, id, f) : null), [db, id, f, allowed])
  const back = <button className="text-xs text-brand-600 mb-2" onClick={() => go('/reports')} data-testid="back-reports">‹ All reports</button>
  if (!allowed || !rep) {
    return (
      <div>{back}
        <PageHeader title={`${id} ${REPORT_META[id].name}`} reqs="RPT-001 · R-20 · R-21 · SEC-001" />
        <div className="card p-6" data-testid="access-restricted"><Badge tone="red">Access restricted</Badge>
          <p className="mt-2 text-sm text-slate-600">Cost reports are limited to roles with cost-report access (Transport Manager, Accounts, System Admin). You are signed in as <b>{user.role}</b>.</p></div>
      </div>)
  }
  const set = (p: Partial<ReportFilters>) => { setF({ ...f, ...p }); setSel(null) }
  const fmt = (v: unknown, num?: boolean) => (v === undefined || v === '' ? '-' : num && typeof v === 'number' ? v.toLocaleString('en-IN') : String(v))
  const subtitle = `Generated ${fmtDateTime(new Date().toISOString())} by ${user.name} (${user.role}). Filters: ${[f.from && `from ${f.from}`, f.to && `to ${f.to}`, f.branch && `branch ${f.branch}`, f.ownership && f.ownership, f.vehicleId && db.vehicles.find(v => v.id === f.vehicleId)?.regNo].filter(Boolean).join(', ') || 'none'}`
  const base = `${id}_${REPORT_META[id].name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')}_${today()}`
  const title = `${id} ${rep.name}`
  const rc = rep.recon
  const reconText = `Report total ${fmtINR(rc.reportTotal)} = sum of ${rc.n} source transactions (${fmtINR(rc.sourceTotal)}), difference ${rc.diff}`
  const totalsRow = { ...rep.totals }
  const exportX = () => { download(`${base}.xlsx`, toXlsx(id, title, rep.cols, rep.rows, totalsRow), XLSX_MIME); useStore.getState().notify('success', `${base}.xlsx downloaded`) }
  const exportP = () => { download(`${base}.pdf`, toPdf(title, `${subtitle}. ${reconText}`, rep.cols, rep.rows, totalsRow), 'application/pdf'); useStore.getState().notify('success', `${base}.pdf downloaded`) }
  const selRow = rep.rows.find(r => r.id === sel)
  const ids = new Set(filterTrips(db, f).map(t => t.id))
  const drill = !selRow ? [] : id === 'R-10' ? db.expenses.filter(e => e.vehicleId === sel && e.head === 'Fuel / Diesel' && e.tripId && ids.has(e.tripId) && !['cancelled', 'reversed', 'rejected'].includes(e.status))
    : id === 'R-21' ? [] : drillExpenses(db, sel!)
  const r21Trips = id === 'R-21' && sel ? buildReport(db, 'R-20', { ...f, ownership: sel as 'own' | 'hired' }).rows : []
  return (
    <div>{back}
      <PageHeader title={`${id} ${rep.name}`} subtitle={rep.basis} reqs={`${id} · RPT-001 · R-01..R-23`}
        actions={<><button className="btn-primary" data-testid="export-xlsx" onClick={exportX}>Export Excel</button><button className="btn-secondary" data-testid="export-pdf" onClick={exportP}>Export PDF</button></>} />
      <Ribbon real="filters, drill-down, totals and both exports are computed from live trips and expenses; vendor users only ever see their own fleet" mocked="none" />
      <Card className="mb-3"><div className="p-3 grid grid-cols-2 md:grid-cols-5 gap-2 text-sm" data-testid="report-filters">
        <div><label className="label">From</label><input type="date" className="input" value={f.from} onChange={e => set({ from: e.target.value })} data-testid="f-from" /></div>
        <div><label className="label">To</label><input type="date" className="input" value={f.to} onChange={e => set({ to: e.target.value })} data-testid="f-to" /></div>
        <div><label className="label">Branch</label><select className="input" value={f.branch} onChange={e => set({ branch: e.target.value })} data-testid="f-branch"><option value="">All</option>{db.branches.map(b => <option key={b.code} value={b.code}>{b.code}</option>)}</select></div>
        <div><label className="label">Fleet</label><select className="input" value={f.ownership} onChange={e => set({ ownership: e.target.value as ReportFilters['ownership'] })} data-testid="f-own"><option value="">Own + hired</option><option value="own">Own</option><option value="hired">Hired</option></select></div>
        <div><label className="label">Vehicle</label><select className="input" value={f.vehicleId} onChange={e => set({ vehicleId: e.target.value })} data-testid="f-vehicle"><option value="">All</option>{db.vehicles.map(v => <option key={v.id} value={v.id}>{v.regNo}</option>)}</select></div>
      </div></Card>
      <Card>
        <DataTable testid="report-table" rows={rep.rows} pageSize={12} empty="No records for these filters" onRow={r => setSel(r.id)}
          cols={rep.cols.map(c => ({ key: c.key, header: c.header, className: c.num ? 'text-right' : '', sort: (r: typeof rep.rows[number]) => (r[c.key] ?? '') as string | number, render: (r: typeof rep.rows[number]) => fmt(r[c.key], c.num) }))} />
        <div className="px-4 py-2 border-t border-slate-200 bg-slate-50 text-sm flex flex-wrap gap-x-5 gap-y-1" data-testid="report-totals">
          <b>Totals</b>{rep.cols.filter(c => rep.totals[c.key] !== undefined).map(c => <span key={c.key}>{c.header}: <b data-testid={`tot-${c.key}`}>{fmt(rep.totals[c.key], true)}</b></span>)}
        </div>
      </Card>
      <div className={`mt-3 text-sm rounded-md px-3 py-2 border ${rc.diff === 0 ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-700'}`} data-testid="recon-line">{reconText}</div>
      {selRow && (
        <Card className="mt-3" title={`Drill-down: ${String(selRow.trip ?? selRow.vehicle ?? selRow.group)}`} right={<button className="text-xs text-brand-600" onClick={() => setSel(null)}>close</button>}>
          <div className="p-3 text-sm" data-testid="drill">
            {id === 'R-21' ? (r21Trips.length ? <ul className="space-y-1">{r21Trips.map(t => <li key={t.id}><button className="font-semibold text-brand-700 hover:underline" onClick={() => go(`/trips/${t.id}`)}>{String(t.trip)}</button> · {fmtINR(Number(t.total))} over {String(t.km)} KM</li>)}</ul> : <span className="text-slate-500">No trips</span>)
              : drill.length ? (<><table className="w-full"><thead><tr>{['Expense', 'Date', 'Head', 'Amount', 'Status', 'ERP'].map(h => <th key={h} className="th">{h}</th>)}</tr></thead>
                <tbody>{drill.map(e => <tr key={e.id}><td className="td font-mono text-xs">{e.expNo}</td><td className="td">{fmtDateTime(e.dateTime)}</td><td className="td">{e.head}</td><td className="td text-right">{fmtINR(e.amount)}</td><td className="td"><Status value={e.status} /></td><td className="td">{e.erpDocNo ?? '-'}</td></tr>)}</tbody></table>
                <div className="mt-2 text-xs text-slate-500" data-testid="drill-sum">{drill.length} transactions, {fmtINR(drill.reduce((s, e) => s + e.amount, 0))}{selRow.tripId && <> · <button className="text-brand-700 hover:underline" onClick={() => go(`/trips/${selRow.tripId}`)}>open trip</button></>}</div></>)
                : <span className="text-slate-500">No expenses behind this row.</span>}
          </div>
        </Card>)}
    </div>
  )
}

// ---------------- Integrations & API gateway (DEMO-15 / DEMO-16) ----------------
const SAMPLE_BODY = '{"head":"Loading / Unloading","amount":450,"description":"Sandbox call"}'

export function IntegrationsPage() {
  const db = useScopedDb()
  const user = useStore(s => s.user), apiFail = useStore(s => s.sim.apiFail)
  const S = useStore.getState()
  const mayCall = can(user.role, 'api.console')
  const [tab, setTab] = useState('events')
  const started = db.trips.find(t => t.status === 'started' || t.status === 'in_transit')
  const [token, setToken] = useState('cli_erp_7f31')
  const [method, setMethod] = useState<'GET' | 'POST'>('POST')
  const [path, setPath] = useState(`/api/v1/trips/${started?.tripNo ?? 'TR-0001'}/expenses`)
  const [key, setKey] = useState('ERP-9001')
  const [body, setBody] = useState(SAMPLE_BODY)
  const [last, setLast] = useState<typeof db.apiCalls[number] | null>(null)
  const [selLog, setSelLog] = useState<string | null>(null)
  const pick = (ep: typeof ENDPOINTS[number]) => { setMethod(ep.method); setPath(ep.path.replace('{tripNo}', started?.tripNo ?? 'TR-0001')); setBody(ep.method === 'POST' ? SAMPLE_BODY : ''); setKey(ep.idempotent ? 'ERP-9001' : '') }
  const send = () => { const r = act(() => S.callApi({ method, path, token, idempotencyKey: key, body })); if (r) setLast(r) }

  const posts = db.apiCalls.filter(c => c.method === 'POST' && c.path.endsWith('/expenses'))
  const created = posts.filter(c => c.outcome === 'created').length
  const apiExp = db.expenses.filter(e => e.createdBy.startsWith('API:')).length
  const hooks = db.integrationEvents.filter(e => e.entity === 'webhook:expense.created').length
  const logSel = db.apiCalls.find(c => c.id === selLog)

  return (
    <div>
      <PageHeader title="Integrations & API" subtitle="Interface health, API catalogue, sandbox, request log and webhooks." reqs="ERP-001..004 · INT-* · API-001..005 · NFR-09"
        actions={mayCall ? <button className={apiFail ? 'btn-danger' : 'btn-secondary'} data-testid="api-fail-btn" onClick={() => act(() => S.setApiFail(!apiFail))}>{apiFail ? 'API failure FORCED (click to clear)' : 'Force API failure'}</button> : undefined} />
      <Ribbon real="catalogue, token and scope checks, status codes, reference IDs, idempotency, retry/replay and request logging run inside the demo" mocked="the API gateway is SIMULATED: calls run in the browser against the demo store, not over HTTP. Webhooks are recorded, not delivered to any external endpoint. ERP/GPS/FASTag/fuel-card/HR/Finance links are simulated" />
      {apiFail && <div className="mb-3 text-sm bg-red-50 border border-red-200 text-red-700 rounded-md px-3 py-2" data-testid="api-fail-banner">API failure is forced (simulated). Authorised calls return 503 until it is cleared; then Replay them with the same Idempotency-Key.</div>}
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'events', label: 'Health & events' }, { id: 'docs', label: 'API documentation', count: ENDPOINTS.length }, { id: 'sandbox', label: 'Sandbox' }, { id: 'log', label: 'Request log', count: db.apiCalls.length || undefined }, { id: 'hooks', label: 'Webhooks & reconciliation' }]} />

      {tab === 'events' && (<>
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3 mb-4" data-testid="health">
          {db.integrationHealth.map(h => <div key={h.system} className="card p-3"><div className="text-xs text-slate-500">{h.system}</div><div className="mt-1"><Status value={h.status} /></div><div className="text-[10px] text-slate-400 mt-1">simulated · {fmtDateTime(h.lastSync)}</div></div>)}
        </div>
        <Card title="Interface events and error queue"><DataTable testid="int-table" rows={[...db.integrationEvents].sort((a, b) => b.ts.localeCompare(a.ts))} pageSize={12}
          cols={[
            { key: 'ts', header: 'Time', render: e => fmtDateTime(e.ts) }, { key: 's', header: 'System', render: e => e.system },
            { key: 'd', header: 'Dir.', render: e => (e.direction === 'in' ? '← in' : 'out →') }, { key: 'e', header: 'Entity', render: e => e.entity }, { key: 'r', header: 'Reference', render: e => <span className="font-mono text-xs">{e.refId}</span> },
            { key: 'st', header: 'Status', render: e => <Status value={e.status} /> }, { key: 'a', header: 'Attempts', render: e => e.attempts },
            { key: 'err', header: 'Error', render: e => <span className="text-red-700 text-xs">{e.error ?? ''}</span> },
          ]} /></Card>
      </>)}

      {tab === 'docs' && (
        <div className="space-y-3" data-testid="api-docs">
          <Card title={`SFPL TMS Integration API · version ${API_VERSION}`}>
            <div className="p-4 text-sm space-y-2">
              <p>Authentication: <code>Authorization: Bearer &lt;client id&gt;</code>. Each client holds scopes; a valid token without the endpoint's scope gets <b>403</b>, an unknown or revoked token gets <b>401</b>. Every response carries a <code>referenceId</code> that appears in the request log. Writes require an <code>Idempotency-Key</code> header.</p>
              <div className="flex gap-2 flex-wrap">{db.apiClients.map(c => <span key={c.id} className="text-xs border border-slate-200 rounded px-2 py-1"><b>{c.name}</b> <span className="font-mono">{c.clientId}</span> {c.scopes.map(s => <Badge key={s} tone="blue">{s}</Badge>)} <Status value={c.status} /></span>)}</div>
              <div className="text-xs text-slate-500">Versioning: the version is part of the path (<code>/api/v1/…</code>). A breaking change ships as <code>/api/v2</code> alongside v1. This catalogue is the demo's own documentation, not a generated OpenAPI/Swagger server.</div>
            </div>
          </Card>
          {ENDPOINTS.map(ep => (
            <Card key={ep.id} title={`${ep.method} ${ep.path}`} right={<span className="flex gap-1"><Badge tone="gray">{ep.version}</Badge><Badge tone="blue">{ep.scope}</Badge></span>}>
              <div className="p-4 grid md:grid-cols-2 gap-4 text-sm" data-testid={`ep-${ep.id}`}>
                <div className="md:col-span-2 text-slate-600">{ep.summary}</div>
                <div><div className="label">Request schema</div>{Object.keys(ep.requestSchema).length ? <dl className="text-xs space-y-0.5">{Object.entries(ep.requestSchema).map(([k, v]) => <div key={k}><code className="font-semibold">{k}</code>: {v}</div>)}</dl> : <span className="text-xs text-slate-500">none</span>}
                  <div className="label mt-2">Response schema</div><dl className="text-xs space-y-0.5">{Object.entries(ep.responseSchema).map(([k, v]) => <div key={k}><code className="font-semibold">{k}</code>: {v}</div>)}</dl></div>
                <div><div className="label">Sample request</div><pre className="bg-slate-50 border border-slate-200 rounded p-2 text-xs whitespace-pre-wrap">{ep.sampleRequest}</pre>
                  <div className="label mt-2">Sample response</div><pre className="bg-slate-50 border border-slate-200 rounded p-2 text-xs whitespace-pre-wrap">{ep.sampleResponse}</pre>
                  {mayCall && <button className="btn-secondary btn-sm mt-2" onClick={() => { pick(ep); setTab('sandbox') }}>Try in sandbox</button>}</div>
              </div>
            </Card>))}
        </div>
      )}

      {tab === 'sandbox' && (
        <div className="grid lg:grid-cols-2 gap-4">
          <Card title="Sandbox request (simulated gateway)">
            {!mayCall ? <div className="p-4 text-sm text-slate-500" data-testid="sandbox-denied">Your role can view the API log but cannot place sandbox calls (needs api.console).</div> : (
              <div className="p-4 space-y-3 text-sm" data-testid="sandbox">
                <div className="flex flex-wrap gap-2 items-center"><span className="label m-0">Token</span>
                  {([['ERP connector (trips:read, expenses:write)', 'cli_erp_7f31'], ['Vendor portal (trips:read only)', 'cli_vnd_2c08'], ['Wrong token', 'cli_unknown_0000']] as const).map(([l, t]) => <button key={t} className="btn-secondary btn-sm" data-testid={`tok-${t}`} onClick={() => setToken(t)}>{l}</button>)}</div>
                <input className="input font-mono" value={token} onChange={e => setToken(e.target.value)} data-testid="api-token" aria-label="Bearer token" />
                <div className="flex gap-2"><select className="input w-24" value={method} onChange={e => setMethod(e.target.value as 'GET' | 'POST')} data-testid="api-method"><option>GET</option><option>POST</option></select><input className="input font-mono" value={path} onChange={e => setPath(e.target.value)} data-testid="api-path" aria-label="Path" /></div>
                <div className="flex gap-2 flex-wrap">{ENDPOINTS.map(ep => <button key={ep.id} className="text-xs text-brand-700 hover:underline" onClick={() => pick(ep)}>{ep.method} {ep.path.replace('/api/v1', '')}</button>)}</div>
                <div><label className="label">Idempotency-Key</label><input className="input font-mono" value={key} onChange={e => setKey(e.target.value)} data-testid="api-key" /></div>
                <div><label className="label">Body (JSON)</label><textarea className="input font-mono" rows={3} value={body} onChange={e => setBody(e.target.value)} data-testid="api-body" /></div>
                <button className="btn-primary" data-testid="api-send" onClick={send}>Send request</button>
              </div>)}
          </Card>
          <Card title="Response">
            {!last ? <div className="p-4 text-sm text-slate-500">Send a request to see the status, body and reference ID.</div> : (
              <div className="p-4 text-sm space-y-2" data-testid="api-response">
                <div className="flex items-center gap-2"><Badge tone={last.status < 300 ? 'green' : last.status < 500 ? 'amber' : 'red'}><span data-testid="api-status">{last.status}</span></Badge><span className="text-xs">reference <b className="font-mono" data-testid="api-ref">{last.refId}</b></span><span className="text-xs text-slate-500">{last.latencyMs} ms · {last.outcome}</span></div>
                <pre className="bg-slate-50 border border-slate-200 rounded p-2 text-xs whitespace-pre-wrap" data-testid="api-resp-body">{last.response}</pre>
              </div>)}
          </Card>
        </div>
      )}

      {tab === 'log' && (
        <div className="space-y-3">
          <Card title="API request log"><DataTable testid="api-log" rows={db.apiCalls} empty="No API calls yet. Place one in the Sandbox tab." pageSize={10} onRow={c => setSelLog(c.id)}
            cols={[
              { key: 'ref', header: 'Reference', render: c => <b className="font-mono text-xs" data-testid="log-ref">{c.refId}</b> }, { key: 'ts', header: 'Time', render: c => fmtDateTime(c.ts) },
              { key: 'req', header: 'Request', render: c => <span className="font-mono text-xs">{c.method} {c.path}</span> }, { key: 'cl', header: 'Client', render: c => <span className="font-mono text-xs">{c.clientId}</span> },
              { key: 'st', header: 'Status', render: c => <Badge tone={c.status < 300 ? 'green' : c.status < 500 ? 'amber' : 'red'}>{c.status}</Badge> },
              { key: 'oc', header: 'Outcome', render: c => <span data-testid="log-outcome">{c.outcome}{c.replayOf ? ` (replay of ${c.replayOf})` : ''}</span> },
              { key: 'k', header: 'Idempotency key', render: c => <span className="font-mono text-xs">{c.idempotencyKey ?? '-'}</span> },
              { key: 'x', header: 'Expense', render: c => c.createdExpNo ?? '-' },
              { key: 'a', header: '', render: c => (mayCall && c.method === 'POST' && c.status >= 500 ? <button className="btn-secondary btn-sm" data-testid={`replay-${c.id}`} onClick={e => { e.stopPropagation(); act(() => S.replayApi(c.id)) }}>Replay</button> : null) },
            ]} /></Card>
          {logSel && <Card title={`${logSel.refId} detail`}><div className="p-3 grid md:grid-cols-2 gap-3 text-xs" data-testid="log-detail"><div><div className="label">Request</div><pre className="bg-slate-50 border border-slate-200 rounded p-2 whitespace-pre-wrap">{logSel.request}</pre></div><div><div className="label">Response</div><pre className="bg-slate-50 border border-slate-200 rounded p-2 whitespace-pre-wrap">{logSel.response}</pre></div></div></Card>}
        </div>
      )}

      {tab === 'hooks' && (
        <div className="space-y-4">
          <Card title="Webhook subscriptions (simulated delivery)"><DataTable testid="hooks-table" rows={db.webhooks}
            cols={[
              { key: 'e', header: 'Event', render: w => <b className="font-mono text-xs">{w.event}</b> }, { key: 'u', header: 'Target URL (not contacted)', render: w => <span className="font-mono text-xs">{w.url}</span> },
              { key: 's', header: 'Status', render: w => <Status value={w.status} /> }, { key: 'l', header: 'Last delivery', render: w => (w.lastDelivery ? `${fmtDateTime(w.lastDelivery)} · HTTP ${w.lastStatus}` : 'never') },
              { key: 'a', header: '', render: w => (mayCall ? <button className="btn-secondary btn-sm" data-testid={`test-${w.id}`} onClick={() => act(() => S.testWebhook(w.id))}>Send test event</button> : null) },
            ]} /></Card>
          <Card title="Reconciliation: API requests vs ledger vs webhook events"><div className="p-4 text-sm space-y-1" data-testid="api-recon">
            <div>POST expense requests: <b>{posts.length}</b> · created <b data-testid="rc-created">{created}</b> · replayed with no duplicate <b data-testid="rc-replayed">{posts.filter(c => c.outcome === 'replayed').length}</b> · rejected <b>{posts.filter(c => c.outcome === 'rejected').length}</b> · failed (503) <b data-testid="rc-failed">{posts.filter(c => c.outcome === 'failed').length}</b></div>
            <div>Expenses in the ledger created through the API: <b data-testid="rc-ledger">{apiExp}</b> · <code>expense.created</code> webhook events: <b data-testid="rc-hooks">{hooks}</b></div>
            <div data-testid="rc-verdict">{created === apiExp && apiExp === hooks ? <Badge tone="green">Reconciled: {created} created = {apiExp} in ledger = {hooks} webhook events</Badge> : <Badge tone="red">Mismatch: created {created}, ledger {apiExp}, webhooks {hooks}</Badge>}</div>
          </div></Card>
        </div>
      )}
    </div>
  )
}
