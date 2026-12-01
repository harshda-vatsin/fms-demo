import { useState, type ReactNode } from 'react'
import { act, useScopedDb, useStore } from '../../store'
import { can } from '../../domain/permissions'
import { TYRE_POSITIONS, checkAllocation, currentVersion, docState, stockOf, tyreKmRun } from '../../domain/rules'
import { addDays, fmtDate, fmtDateTime, fmtINR, fmtNum, today } from '../../lib/clock'
import { Badge, Card, DataTable, OwnershipBadge, PageHeader, Ribbon, Status, Tabs } from '../components/ui'
import { go, useRoute } from '../router'
import type { DocOwner, JobCard, Trip } from '../../domain/types'

const F = ({ label, children, span = 1 }: { label: string; children: ReactNode; span?: number }) => <div style={{ gridColumn: `span ${span}` }}><label className="label">{label}</label>{children}</div>
const jcLabour = (j: JobCard) => j.labour.reduce((s, l) => s + l.hrs * l.rate, 0)
const jcParts = (j: JobCard) => j.parts.reduce((s, p) => s + p.qty * p.rate, 0)

// ======================= DEMO-09: statutory documents =======================
const DOC_KINDS: Record<DocOwner, string[]> = {
  vehicle: ['RC', 'Insurance', 'Permit', 'Fitness', 'PUC', 'Road Tax'], driver: ['Driving Licence', 'Medical Certificate', 'ID Proof'], vendor: ['GST Certificate', 'PAN', 'Contract', 'KYC'],
}

export function DocumentsPanel() {
  const db = useScopedDb()
  const settings = useStore(s => s.settings), user = useStore(s => s.user)
  const S = useStore.getState()
  const T = today()
  const [selId, setSelId] = useState<string | null>(null)
  const [f, setF] = useState({ ownerType: 'vehicle' as DocOwner, ownerId: '', kind: 'Insurance', number: '', issueDate: T, expiryDate: addDays(T, 365) as string | null, fileName: '' })
  const [probe, setProbe] = useState({ vehicleId: '', driverId: '', date: addDays(T, 1) })

  const owners = f.ownerType === 'vehicle' ? db.vehicles.map(v => ({ id: v.id, label: v.regNo })) : f.ownerType === 'driver' ? db.drivers.map(d => ({ id: d.id, label: d.name })) : db.vendors.map(v => ({ id: v.id, label: v.name }))
  const label = (type: string, id: string) => (type === 'vehicle' ? db.vehicles.find(v => v.id === id)?.regNo : type === 'driver' ? db.drivers.find(d => d.id === id)?.name : db.vendors.find(v => v.id === id)?.name) ?? id
  const rows = db.docs.map(d => { const { state, daysLeft } = docState(d, T, settings.docWarnDays); return { ...d, state, daysLeft, v: currentVersion(d)! } }).sort((a, b) => (a.daysLeft ?? 99999) - (b.daysLeft ?? 99999))
  const maxR = Math.max(...settings.reminderDays)
  const alerts = rows.filter(d => d.state === 'expired' || (d.state === 'expiring' && d.daysLeft! <= maxR) || (d.daysLeft != null && d.daysLeft <= maxR && d.state !== 'missing'))
  const sel = db.docs.find(d => d.id === selId)

  const pv = db.vehicles.find(v => v.id === probe.vehicleId)
  const pdrivers = db.drivers.filter(d => (pv ? (pv.ownership === 'own' ? !d.vendorId : d.vendorId === pv.vendorId) : true))
  const pd = db.drivers.find(d => d.id === probe.driverId)
  const probeResult = pv && pd && db.trips[0]
    ? checkAllocation(db, settings, { ...(db.trips[0] as Trip), id: 'PROBE', tripNo: 'probe', plannedStart: `${probe.date}T06:00:00`, plannedEnd: `${probe.date}T12:00:00`, loadT: 1, vehicleType: pv.type, ownership: pv.ownership } as Trip, pv.id, pd.id, T)
    : null

  const attach = () => setF({ ...f, fileName: `${f.kind.replace(/\s+/g, '_')}_${label(f.ownerType, f.ownerId).replace(/\s+/g, '')}_v${(db.docs.find(d => d.ownerType === f.ownerType && d.ownerId === f.ownerId && d.kind === f.kind)?.versions.length ?? 0) + 1}.pdf` })

  return (
    <div className="space-y-4">
      <Card title={`Expiry alerts and reminders (thresholds: ${settings.reminderDays.join(', ')} days)`} right={<span className="text-[11px] text-slate-400">reminders are queued, not sent: simulated</span>}>
        <div className="p-3 space-y-1" data-testid="doc-alerts">
          {!alerts.length && <div className="text-sm text-slate-500">No documents inside a reminder window.</div>}
          {alerts.map(d => {
            const th = d.daysLeft! >= 0 ? Math.min(...settings.reminderDays.filter(r => r >= d.daysLeft!)) : null
            return (
              <div key={d.id} className="flex items-center justify-between text-sm border-t border-slate-100 pt-1" data-testid="doc-alert">
                <span><b>{label(d.ownerType, d.ownerId)}</b> · {d.kind} · {d.daysLeft! < 0 ? <span className="text-red-700 font-semibold">EXPIRED {-d.daysLeft!} day(s) ago: allocation blocked</span> : <>expires in <b>{d.daysLeft}</b> day(s) <span className="text-slate-500">({th}-day reminder crossed)</span></>}</span>
                <Badge tone={d.daysLeft! < 0 ? 'red' : 'amber'}>{d.daysLeft! < 0 ? 'escalated to Transport Manager (queued)' : 'reminder queued (simulated)'}</Badge>
              </div>)
          })}
        </div>
      </Card>

      <Card title="Allocation check: what the dispatcher would see (BR-01 / BR-02)">
        <div className="p-4 space-y-2 text-sm" data-testid="probe">
          <div className="grid grid-cols-3 gap-2">
            <F label="Vehicle"><select className="input" value={probe.vehicleId} onChange={e => setProbe({ ...probe, vehicleId: e.target.value, driverId: '' })} data-testid="probe-vehicle"><option value="">Select…</option>{db.vehicles.map(v => <option key={v.id} value={v.id}>{v.regNo}</option>)}</select></F>
            <F label="Driver"><select className="input" value={probe.driverId} onChange={e => setProbe({ ...probe, driverId: e.target.value })} data-testid="probe-driver"><option value="">Select…</option>{pdrivers.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></F>
            <F label="Trip date"><input type="date" className="input" value={probe.date} onChange={e => setProbe({ ...probe, date: e.target.value })} data-testid="probe-date" /></F>
          </div>
          {probeResult && (
            <div className="space-y-1" data-testid="probe-result">
              {probeResult.blocks.map((b, i) => <div key={i} className="text-xs rounded px-2 py-1 bg-red-50 text-red-700">⛔ <b>{b.code}</b> {b.message}</div>)}
              {probeResult.warns.map((b, i) => <div key={i} className="text-xs rounded px-2 py-1 bg-amber-50 text-amber-800">⚠ <b>{b.code}</b> {b.message}</div>)}
              {probeResult.ok && !probeResult.warns.length && <div className="text-xs rounded px-2 py-1 bg-emerald-50 text-emerald-700">✓ Eligible on {probe.date}</div>}
            </div>)}
          <div className="text-[11px] text-slate-500">Expired documents block allocation; documents expiring within {settings.docWarnDays} days {settings.expiringDocPolicy === 'block' ? 'also block' : 'raise a warning'} (policy in Settings). Expiry is judged on the trip date.</div>
        </div>
      </Card>

      {can(user.role, 'doc.upload') && (
        <Card title="Upload a document or a new version">
          <div className="p-4 space-y-2 text-sm" data-testid="doc-form">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <F label="Owner type"><select className="input" value={f.ownerType} onChange={e => setF({ ...f, ownerType: e.target.value as DocOwner, ownerId: '', kind: DOC_KINDS[e.target.value as DocOwner][0] })} data-testid="doc-owner-type"><option value="vehicle">Vehicle</option><option value="driver">Driver</option><option value="vendor">Vendor</option></select></F>
              <F label="Owner"><select className="input" value={f.ownerId} onChange={e => setF({ ...f, ownerId: e.target.value })} data-testid="doc-owner"><option value="">Select…</option>{owners.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}</select></F>
              <F label="Document"><select className="input" value={f.kind} onChange={e => setF({ ...f, kind: e.target.value })} data-testid="doc-kind">{DOC_KINDS[f.ownerType].map(k => <option key={k}>{k}</option>)}</select></F>
              <F label="Number"><input className="input" value={f.number} onChange={e => setF({ ...f, number: e.target.value })} data-testid="doc-number" /></F>
              <F label="Issue date"><input type="date" className="input" value={f.issueDate} onChange={e => setF({ ...f, issueDate: e.target.value })} data-testid="doc-issue" /></F>
              <F label="Expiry date"><input type="date" className="input" value={f.expiryDate ?? ''} onChange={e => setF({ ...f, expiryDate: e.target.value || null })} data-testid="doc-expiry" /></F>
              <F label="File" span={2}><button className="btn-secondary w-full" data-testid="doc-attach" onClick={attach}>{f.fileName ? `📎 ${f.fileName}` : '📎 Attach file (simulated)'}</button></F>
            </div>
            <button className="btn-primary" data-testid="doc-save" onClick={() => { const before = useStore.getState().db.audit.length; act(() => S.uploadDoc(f)); if (useStore.getState().db.audit.length > before) setF({ ...f, number: '', fileName: '' }) }}>Save document / new version</button>
          </div>
        </Card>)}

      <Card title="All documents (versioned)">
        <DataTable testid="doc-table" rows={rows} pageSize={12} onRow={d => setSelId(d.id)} searchText={d => `${label(d.ownerType, d.ownerId)} ${d.kind}`}
          cols={[
            { key: 'o', header: 'Owner', render: d => <span><b>{label(d.ownerType, d.ownerId)}</b> <span className="text-[11px] text-slate-400">{d.ownerType}</span></span> },
            { key: 'k', header: 'Document', render: d => d.kind },
            { key: 'no', header: 'Number', render: d => <span className="font-mono text-xs">{d.v.number}</span> },
            { key: 'ex', header: 'Expiry', sort: d => d.v.expiryDate ?? '9999', render: d => (d.v.expiryDate ? `${fmtDate(d.v.expiryDate)} (${d.daysLeft! < 0 ? `${-d.daysLeft!} d ago` : `in ${d.daysLeft} d`})` : 'No expiry') },
            { key: 'st', header: 'State', render: d => <Status value={d.state} /> },
            { key: 'ver', header: 'Versions', render: d => `v${d.v.version} of ${d.versions.length}` },
            { key: 'al', header: 'Allocation effect', render: d => (d.state === 'expired' ? <Badge tone="red">BLOCKED</Badge> : d.state === 'expiring' ? (settings.expiringDocPolicy === 'block' ? <Badge tone="red">BLOCKED</Badge> : <Badge tone="amber">WARN</Badge>) : <span className="text-slate-400">none</span>) },
          ]} />
      </Card>
      {sel && (
        <Card title={`Version history: ${label(sel.ownerType, sel.ownerId)} · ${sel.kind}`}>
          <div className="p-3" data-testid="doc-versions">
            <table className="w-full text-xs"><thead><tr>{['Version', 'Number', 'Issued', 'Expires', 'Uploaded by', 'Uploaded', 'File'].map(h => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody>{[...sel.versions].reverse().map((v, i) => <tr key={v.version} data-testid="doc-version-row"><td className="td font-semibold">v{v.version}{i === 0 && <Badge tone="green"> current</Badge>}</td><td className="td font-mono">{v.number}</td><td className="td">{fmtDate(v.issueDate)}</td><td className="td">{v.expiryDate ? fmtDate(v.expiryDate) : 'none'}</td><td className="td">{v.uploadedBy}</td><td className="td">{fmtDateTime(v.uploadedAt)}</td><td className="td">{v.fileName}</td></tr>)}</tbody></table>
          </div>
        </Card>)}
    </div>
  )
}

// ======================= DEMO-10 / DEMO-11: maintenance, accidents, tyres =======================
export function MaintenancePage() {
  const db = useScopedDb()
  const user = useStore(s => s.user)
  const S = useStore.getState()
  const T = today()
  const [tab, setTab] = useState('pm')
  const veh = (id?: string) => db.vehicles.find(v => v.id === id)
  const mayEdit = can(user.role, 'maint.edit'), mayTyre = can(user.role, 'tyre.edit')

  // PM schedule
  const pmRows = db.pmSchedules.map(p => {
    const v = veh(p.vehicleId)!
    const nextDate = p.intervalDays ? addDays(p.lastDate, p.intervalDays) : undefined, nextKm = p.intervalKm ? p.lastKm + p.intervalKm : undefined
    const overdue = (nextDate && nextDate < T) || (nextKm != null && v.odometer >= nextKm)
    const due = !overdue && ((nextDate && nextDate <= addDays(T, 15)) || (nextKm != null && v.odometer >= nextKm - 1000))
    return { ...p, v, nextDate, nextKm, state: overdue ? 'expired' : due ? 'expiring' : 'valid', label: overdue ? 'overdue' : due ? 'due soon' : 'ok' }
  })

  // maintenance form
  const [mf, setMf] = useState({ vehicleId: '', kind: 'repair' as 'repair' | 'preventive', date: T, odometer: '', workshop: 'SFPL Jaipur Workshop', description: '', labour: '', parts: '', downtime: '', invoiceNo: '', attachments: [] as string[] })
  const [showM, setShowM] = useState(false)
  // accident form
  const [af, setAf] = useState({ vehicleId: '', driverId: '', dateTime: `${T}T10:00`, location: '', type: 'Collision', severity: 'minor' as 'minor' | 'major' | 'critical', description: '', thirdParty: '', policeRef: '', insuranceRef: '', estimate: '', photos: [] as string[], invoices: [] as string[] })
  const [showA, setShowA] = useState(false)
  // history
  const [hv, setHv] = useState('')
  // tyres
  const [tr, setTr] = useState({ tyreNo: '', brand: 'MRF', size: '295/80 R22.5', purchaseDate: T, cost: '' })
  const [selTyre, setSelTyre] = useState<string | null>(null)
  const [fit, setFit] = useState({ vehicleId: '', position: '' })
  const [mv, setMv] = useState({ vehicleId: '', position: '', reason: '' })
  const [rm, setRm] = useState({ dest: 'in_store' as 'in_store' | 'retreading' | 'scrapped', note: '' })
  const tyre = db.tyres.find(t => t.id === selTyre)
  const fitVeh = veh(fit.vehicleId), mvVeh = veh(mv.vehicleId)

  const cost = (m: { labour: number; parts: number }) => m.labour + m.parts
  const histVeh = veh(hv)
  const hm = db.maintenance.filter(m => m.vehicleId === hv), ha = db.accidents.filter(a => a.vehicleId === hv), hj = db.jobCards.filter(j => j.vehicleId === hv)
  const ht = db.tyres.filter(t => t.vehicleId === hv && t.status === 'fitted'), hd = db.docs.filter(d => d.ownerType === 'vehicle' && d.ownerId === hv)
  const mCost = hm.reduce((s, m) => s + cost(m), 0), aCost = ha.reduce((s, a) => s + a.estimate, 0)
  const lifecycle = (t: typeof db.tyres[number]) => (t.status === 'scrapped' ? 'Scrapped' : t.status === 'retreading' ? 'Out for retread' : t.status === 'in_store' ? (t.kmRunPrior ? 'In store (used)' : 'New, in store') : t.treadMm <= 4 ? 'In service, worn' : 'In service')

  return (
    <div>
      <PageHeader title="Maintenance, Accidents & Tyres" subtitle="Preventive schedule, repair history, incident records, tyre lifecycle and the per-vehicle history." reqs="FLT-011..015 · BR-11 · R-13 · R-14 · R-15" />
      <Ribbon real="records, search, vehicle history, cost roll-ups, tyre uniqueness/position/KM rules" mocked="photographs and invoices are file names only: no files are stored" />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'pm', label: 'PM schedule', count: pmRows.length }, { id: 'rec', label: 'Maintenance records', count: db.maintenance.length }, { id: 'acc', label: 'Accidents', count: db.accidents.length }, { id: 'hist', label: 'Vehicle history' }, { id: 'tyre', label: 'Tyres', count: db.tyres.length }]} />

      {tab === 'pm' && <Card><DataTable testid="pm-table" rows={pmRows} pageSize={12}
        cols={[
          { key: 'v', header: 'Vehicle', render: p => <b>{p.v.regNo}</b> }, { key: 't', header: 'Task', render: p => p.task },
          { key: 'l', header: 'Last done', render: p => `${fmtDate(p.lastDate)} @ ${fmtNum(p.lastKm)} km` },
          { key: 'n', header: 'Next due', render: p => `${p.nextDate ? fmtDate(p.nextDate) : '-'} / ${p.nextKm ? fmtNum(p.nextKm) + ' km' : '-'}` },
          { key: 's', header: 'State', render: p => <Status value={p.state} label={p.label} /> },
        ]} /></Card>}

      {tab === 'rec' && (
        <div className="space-y-4">
          {mayEdit && <div><button className="btn-primary" data-testid="mnt-new" onClick={() => setShowM(!showM)}>{showM ? 'Close form' : 'Add maintenance record'}</button></div>}
          {showM && mayEdit && (
            <Card title="New maintenance record"><div className="p-4 space-y-2 text-sm" data-testid="mnt-form">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <F label="Vehicle"><select className="input" value={mf.vehicleId} onChange={e => setMf({ ...mf, vehicleId: e.target.value, odometer: String(veh(e.target.value)?.odometer ?? '') })} data-testid="mnt-vehicle"><option value="">Select…</option>{db.vehicles.map(v => <option key={v.id} value={v.id}>{v.regNo}</option>)}</select></F>
                <F label="Type"><select className="input" value={mf.kind} onChange={e => setMf({ ...mf, kind: e.target.value as 'repair' | 'preventive' })} data-testid="mnt-kind"><option value="repair">Repair</option><option value="preventive">Preventive</option></select></F>
                <F label="Date"><input type="date" className="input" value={mf.date} onChange={e => setMf({ ...mf, date: e.target.value })} data-testid="mnt-date" /></F>
                <F label="Odometer"><input className="input" value={mf.odometer} onChange={e => setMf({ ...mf, odometer: e.target.value })} data-testid="mnt-odo" /></F>
                <F label="Workshop"><input className="input" value={mf.workshop} onChange={e => setMf({ ...mf, workshop: e.target.value })} data-testid="mnt-workshop" /></F>
                <F label="Work description" span={2}><input className="input" value={mf.description} onChange={e => setMf({ ...mf, description: e.target.value })} data-testid="mnt-desc" /></F>
                <F label="Invoice no."><input className="input" value={mf.invoiceNo} onChange={e => setMf({ ...mf, invoiceNo: e.target.value })} data-testid="mnt-invoice" /></F>
                <F label="Labour (₹)"><input className="input" value={mf.labour} onChange={e => setMf({ ...mf, labour: e.target.value })} data-testid="mnt-labour" /></F>
                <F label="Parts (₹)"><input className="input" value={mf.parts} onChange={e => setMf({ ...mf, parts: e.target.value })} data-testid="mnt-parts" /></F>
                <F label="Downtime (h)"><input className="input" value={mf.downtime} onChange={e => setMf({ ...mf, downtime: e.target.value })} data-testid="mnt-downtime" /></F>
              </div>
              <div className="flex items-center gap-2"><button className="btn-secondary" data-testid="mnt-attach" onClick={() => setMf({ ...mf, attachments: [...mf.attachments, `invoice_${mf.attachments.length + 1}.pdf`] })}>📎 Attach invoice / photo (simulated)</button><span className="flex gap-1" data-testid="mnt-files">{mf.attachments.map(a => <Badge key={a} tone="blue">{a}</Badge>)}</span><span className="flex-1" />
                <button className="btn-primary" data-testid="mnt-submit" onClick={() => { const n = useStore.getState().db.maintenance.length; act(() => S.addMaintenance({ vehicleId: mf.vehicleId, kind: mf.kind, date: mf.date, odometer: Number(mf.odometer), workshop: mf.workshop, description: mf.description, labour: Number(mf.labour) || 0, parts: Number(mf.parts) || 0, downtimeHrs: Number(mf.downtime) || 0, invoiceNo: mf.invoiceNo, attachments: mf.attachments })); if (useStore.getState().db.maintenance.length > n) { setHv(mf.vehicleId); setMf({ ...mf, description: '', labour: '', parts: '', downtime: '', invoiceNo: '', attachments: [] }); setShowM(false) } }}>Save record</button></div>
            </div></Card>)}
          <Card><DataTable testid="mnt-table" rows={[...db.maintenance].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))} pageSize={10} searchText={m => `${veh(m.vehicleId)?.regNo} ${m.description} ${m.workshop} ${m.invoiceNo}`}
            cols={[
              { key: 'd', header: 'Date', render: m => fmtDate(m.date) }, { key: 'v', header: 'Vehicle', className: 'whitespace-nowrap', render: m => <b>{veh(m.vehicleId)?.regNo}</b> },
              { key: 'k', header: 'Type', render: m => <Badge tone={m.kind === 'repair' ? 'amber' : 'blue'}>{m.kind}</Badge> }, { key: 'w', header: 'Workshop', render: m => m.workshop },
              { key: 'desc', header: 'Work', render: m => m.description }, { key: 'c', header: 'Cost', className: 'text-right', render: m => fmtINR(cost(m)) },
              { key: 'dt', header: 'Downtime', render: m => `${m.downtimeHrs} h` }, { key: 'i', header: 'Invoice', render: m => m.invoiceNo },
              { key: 'a', header: 'Files', render: m => (m.attachments.length ? m.attachments.join(', ') : '-') },
            ]} /></Card>
        </div>)}

      {tab === 'acc' && (
        <div className="space-y-4">
          {mayEdit && <div><button className="btn-primary" data-testid="acc-new" onClick={() => setShowA(!showA)}>{showA ? 'Close form' : 'Record an accident / incident'}</button></div>}
          {showA && mayEdit && (
            <Card title="New accident / incident record"><div className="p-4 space-y-2 text-sm" data-testid="acc-form">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <F label="Vehicle"><select className="input" value={af.vehicleId} onChange={e => setAf({ ...af, vehicleId: e.target.value })} data-testid="acc-vehicle"><option value="">Select…</option>{db.vehicles.map(v => <option key={v.id} value={v.id}>{v.regNo}</option>)}</select></F>
                <F label="Driver"><select className="input" value={af.driverId} onChange={e => setAf({ ...af, driverId: e.target.value })} data-testid="acc-driver"><option value="">Select…</option>{db.drivers.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></F>
                <F label="Date and time"><input type="datetime-local" className="input" value={af.dateTime} onChange={e => setAf({ ...af, dateTime: e.target.value })} data-testid="acc-datetime" /></F>
                <F label="Location"><input className="input" value={af.location} onChange={e => setAf({ ...af, location: e.target.value })} data-testid="acc-location" /></F>
                <F label="Type"><input className="input" value={af.type} onChange={e => setAf({ ...af, type: e.target.value })} data-testid="acc-type" /></F>
                <F label="Severity"><select className="input" value={af.severity} onChange={e => setAf({ ...af, severity: e.target.value as 'minor' | 'major' | 'critical' })} data-testid="acc-severity"><option>minor</option><option>major</option><option>critical</option></select></F>
                <F label="Repair estimate (₹)"><input className="input" value={af.estimate} onChange={e => setAf({ ...af, estimate: e.target.value })} data-testid="acc-estimate" /></F>
                <F label="Third party"><input className="input" value={af.thirdParty} onChange={e => setAf({ ...af, thirdParty: e.target.value })} data-testid="acc-third" /></F>
                <F label="Police ref"><input className="input" value={af.policeRef} onChange={e => setAf({ ...af, policeRef: e.target.value })} data-testid="acc-police" /></F>
                <F label="Insurance claim ref"><input className="input" value={af.insuranceRef} onChange={e => setAf({ ...af, insuranceRef: e.target.value })} data-testid="acc-claim" /></F>
                <F label="Description" span={2}><input className="input" value={af.description} onChange={e => setAf({ ...af, description: e.target.value })} data-testid="acc-desc" /></F>
              </div>
              <div className="flex items-center gap-2 flex-wrap"><button className="btn-secondary" data-testid="acc-photo" onClick={() => setAf({ ...af, photos: [...af.photos, `photo_${af.photos.length + 1}.jpg`] })}>📷 Add photo (simulated)</button><button className="btn-secondary" data-testid="acc-invoice" onClick={() => setAf({ ...af, invoices: [...af.invoices, `estimate_${af.invoices.length + 1}.pdf`] })}>📎 Add invoice / estimate (simulated)</button>
                <span className="flex gap-1" data-testid="acc-files">{[...af.photos, ...af.invoices].map(a => <Badge key={a} tone="blue">{a}</Badge>)}</span><span className="flex-1" />
                <button className="btn-primary" data-testid="acc-submit" onClick={() => { const n = useStore.getState().db.accidents.length; act(() => S.addAccident({ vehicleId: af.vehicleId, driverId: af.driverId, dateTime: af.dateTime.length === 16 ? `${af.dateTime}:00` : af.dateTime, location: af.location, type: af.type, severity: af.severity, description: af.description, thirdParty: af.thirdParty || undefined, policeRef: af.policeRef || undefined, insuranceRef: af.insuranceRef || undefined, estimate: Number(af.estimate) || 0, photos: af.photos, invoices: af.invoices })); if (useStore.getState().db.accidents.length > n) { setHv(af.vehicleId); setAf({ ...af, location: '', description: '', thirdParty: '', policeRef: '', insuranceRef: '', estimate: '', photos: [], invoices: [] }); setShowA(false) } }}>Save incident</button></div>
            </div></Card>)}
          <Card><DataTable testid="acc-table" rows={[...db.accidents].sort((a, b) => b.dateTime.localeCompare(a.dateTime))} empty="No incidents recorded" searchText={a => `${veh(a.vehicleId)?.regNo} ${a.location} ${a.type}`}
            cols={[
              { key: 'd', header: 'Date', render: a => fmtDate(a.dateTime) }, { key: 'v', header: 'Vehicle', className: 'whitespace-nowrap', render: a => <b>{veh(a.vehicleId)?.regNo}</b> },
              { key: 'dr', header: 'Driver', render: a => db.drivers.find(d => d.id === a.driverId)?.name }, { key: 'l', header: 'Location', render: a => a.location },
              { key: 't', header: 'Type', render: a => a.type }, { key: 's', header: 'Severity', render: a => <Badge tone={a.severity === 'minor' ? 'amber' : 'red'}>{a.severity}</Badge> },
              { key: 'c', header: 'Claim ref', render: a => a.insuranceRef ?? '-' }, { key: 'e', header: 'Estimate', className: 'text-right', render: a => fmtINR(a.estimate) },
              { key: 'f', header: 'Photos / invoices', render: a => `${a.photos.length} / ${a.invoices.length}` }, { key: 'st', header: 'Status', render: a => <Status value={a.status} /> },
            ]} /></Card>
        </div>)}

      {tab === 'hist' && (
        <div className="space-y-4">
          <Card><div className="p-3 flex items-end gap-3"><F label="Vehicle"><select className="input w-64" value={hv} onChange={e => setHv(e.target.value)} data-testid="hist-vehicle"><option value="">Select a vehicle…</option>{db.vehicles.map(v => <option key={v.id} value={v.id}>{v.regNo}</option>)}</select></F>
            {histVeh && <span className="text-sm text-slate-600 pb-2"><OwnershipBadge o={histVeh.ownership} /> {histVeh.make} {histVeh.model} · odometer {fmtNum(histVeh.odometer)} km</span>}</div></Card>
          {histVeh ? (
            <div className="space-y-4" data-testid="hist-panel">
              <div className="grid grid-cols-3 gap-3" data-testid="hist-costs">
                <div className="card p-3"><div className="text-xs text-slate-500">Maintenance cost</div><div className="text-xl font-semibold" data-testid="hist-mcost">{fmtINR(mCost)}</div></div>
                <div className="card p-3"><div className="text-xs text-slate-500">Accident repair estimates</div><div className="text-xl font-semibold" data-testid="hist-acost">{fmtINR(aCost)}</div></div>
                <div className="card p-3"><div className="text-xs text-slate-500">Total on this vehicle</div><div className="text-xl font-semibold" data-testid="hist-total">{fmtINR(mCost + aCost)}</div></div>
              </div>
              <Card title={`Maintenance (${hm.length})`}><div className="p-3 text-sm" data-testid="hist-maint">{!hm.length && <span className="text-slate-500">None</span>}{[...hm].sort((a, b) => b.date.localeCompare(a.date)).map(m => <div key={m.id} className="border-t border-slate-100 py-1" data-testid="hist-maint-row">{fmtDate(m.date)} · <Badge tone={m.kind === 'repair' ? 'amber' : 'blue'}>{m.kind}</Badge> {m.description} · <b>{fmtINR(cost(m))}</b> · invoice {m.invoiceNo}{m.attachments.length ? ` · 📎 ${m.attachments.join(', ')}` : ''}</div>)}</div></Card>
              <Card title={`Accidents and incidents (${ha.length})`}><div className="p-3 text-sm" data-testid="hist-acc">{!ha.length && <span className="text-slate-500">None</span>}{ha.map(a => <div key={a.id} className="border-t border-slate-100 py-1" data-testid="hist-acc-row">{fmtDate(a.dateTime)} · <Badge tone={a.severity === 'minor' ? 'amber' : 'red'}>{a.severity}</Badge> {a.type} at {a.location} · est. <b>{fmtINR(a.estimate)}</b> · 📷 {a.photos.length} photo(s) · 📎 {a.invoices.join(', ') || 'no invoice'}{a.insuranceRef ? ` · claim ${a.insuranceRef}` : ''}</div>)}</div></Card>
              <Card title={`Workshop job cards (${hj.length})`}><div className="p-3 text-sm" data-testid="hist-jc">{!hj.length && <span className="text-slate-500">None</span>}{hj.map(j => <div key={j.id} className="border-t border-slate-100 py-1">{j.jcNo} · <Status value={j.status} /> {j.complaint} · {fmtINR(jcLabour(j) + jcParts(j))}</div>)}</div></Card>
              <Card title="Fitted tyres and documents"><div className="p-3 text-sm grid md:grid-cols-2 gap-4"><div data-testid="hist-tyres"><div className="label">Tyres ({ht.length})</div>{ht.map(t => <div key={t.id}>{t.position} · <span className="font-mono text-xs">{t.tyreNo}</span> · {fmtNum(tyreKmRun(t, histVeh.odometer))} km</div>)}{!ht.length && <span className="text-slate-500">None fitted</span>}</div>
                <div data-testid="hist-docs"><div className="label">Statutory documents</div>{hd.map(d => { const v = currentVersion(d)!; return <div key={d.id}>{d.kind} · {v.expiryDate ? `exp ${fmtDate(v.expiryDate)}` : 'no expiry'} · v{v.version}</div> })}</div></div></Card>
            </div>) : <Card><div className="p-6 text-sm text-slate-500">Select a vehicle to see its maintenance, accident, job card, tyre and document history with costs.</div></Card>}
        </div>)}

      {tab === 'tyre' && (
        <div className="space-y-4">
          {mayTyre && (
            <Card title="Register a new tyre (unique tyre number)"><div className="p-4 grid grid-cols-2 md:grid-cols-6 gap-2 items-end text-sm" data-testid="tyre-reg">
              <F label="Tyre number"><input className="input" value={tr.tyreNo} onChange={e => setTr({ ...tr, tyreNo: e.target.value })} data-testid="tyre-no" /></F>
              <F label="Brand"><input className="input" value={tr.brand} onChange={e => setTr({ ...tr, brand: e.target.value })} data-testid="tyre-brand" /></F>
              <F label="Size"><input className="input" value={tr.size} onChange={e => setTr({ ...tr, size: e.target.value })} data-testid="tyre-size" /></F>
              <F label="Purchase date"><input type="date" className="input" value={tr.purchaseDate} onChange={e => setTr({ ...tr, purchaseDate: e.target.value })} data-testid="tyre-date" /></F>
              <F label="Cost (₹)"><input className="input" value={tr.cost} onChange={e => setTr({ ...tr, cost: e.target.value })} data-testid="tyre-cost" /></F>
              <button className="btn-primary" data-testid="tyre-register" onClick={() => { const n = useStore.getState().db.tyres.length; act(() => S.registerTyre({ ...tr, cost: Number(tr.cost) })); if (useStore.getState().db.tyres.length > n) { const t = useStore.getState().db.tyres.at(-1)!; setSelTyre(t.id); setTr({ ...tr, tyreNo: '', cost: '' }) } }}>Register</button>
            </div></Card>)}
          <Card><DataTable testid="tyre-table" rows={db.tyres} pageSize={10} onRow={t => { setSelTyre(t.id); setFit({ vehicleId: '', position: '' }); setMv({ vehicleId: '', position: '', reason: '' }) }} searchText={t => `${t.tyreNo} ${t.brand} ${veh(t.vehicleId)?.regNo}`}
            cols={[
              { key: 'n', header: 'Tyre no. (unique)', render: t => <b className="font-mono text-xs">{t.tyreNo}</b> }, { key: 'b', header: 'Brand / size', render: t => `${t.brand} ${t.size}` },
              { key: 's', header: 'Status', render: t => <Status value={t.status} /> },
              { key: 'p', header: 'Active position', render: t => (t.status === 'fitted' ? `${veh(t.vehicleId)?.regNo} · ${t.position}` : '-') },
              { key: 'k', header: 'KM run', className: 'text-right', render: t => fmtNum(tyreKmRun(t, t.vehicleId ? veh(t.vehicleId)?.odometer : undefined)) },
              { key: 'cpk', header: '₹ / km', className: 'text-right', render: t => { const k = tyreKmRun(t, t.vehicleId ? veh(t.vehicleId)?.odometer : undefined); return k > 0 ? (t.cost / k).toFixed(2) : '-' } },
              { key: 'm', header: 'Tread', render: t => `${t.treadMm} mm` }, { key: 'lc', header: 'Lifecycle', render: t => lifecycle(t) }, { key: 'h', header: 'History', render: t => `${t.history.length} events` },
            ]} /></Card>
          {tyre ? (
            <div className="grid lg:grid-cols-2 gap-4">
              <Card title={`${tyre.tyreNo}: actions`}><div className="p-4 space-y-3 text-sm" data-testid="tyre-actions">
                <div>Status <Status value={tyre.status} /> {tyre.status === 'fitted' && <span>at <b data-testid="tyre-active">{veh(tyre.vehicleId)?.regNo} · {tyre.position}</b></span>} · {lifecycle(tyre)} · KM run <b>{fmtNum(tyreKmRun(tyre, tyre.vehicleId ? veh(tyre.vehicleId)?.odometer : undefined))}</b></div>
                {mayTyre && <>
                  <div className="border-t border-slate-100 pt-2"><div className="label">Fit to a vehicle position</div>
                    <div className="grid grid-cols-3 gap-2"><select className="input" value={fit.vehicleId} onChange={e => setFit({ vehicleId: e.target.value, position: '' })} data-testid="tyre-fit-vehicle"><option value="">Vehicle…</option>{db.vehicles.map(v => <option key={v.id} value={v.id}>{v.regNo}</option>)}</select>
                      <select className="input" value={fit.position} onChange={e => setFit({ ...fit, position: e.target.value })} data-testid="tyre-fit-pos"><option value="">Position…</option>{fitVeh && TYRE_POSITIONS[fitVeh.wheels].map(p => <option key={p}>{p}</option>)}</select>
                      <button className="btn-primary" data-testid="tyre-fit" onClick={() => act(() => S.fitTyre(tyre.id, fit.vehicleId, fit.position))}>Fit</button></div></div>
                  {tyre.status === 'fitted' && <>
                    <div className="border-t border-slate-100 pt-2"><div className="label">Move to another position / vehicle</div>
                      <div className="grid grid-cols-3 gap-2"><select className="input" value={mv.vehicleId} onChange={e => setMv({ ...mv, vehicleId: e.target.value, position: '' })} data-testid="tyre-move-vehicle"><option value="">Vehicle…</option>{db.vehicles.map(v => <option key={v.id} value={v.id}>{v.regNo}</option>)}</select>
                        <select className="input" value={mv.position} onChange={e => setMv({ ...mv, position: e.target.value })} data-testid="tyre-move-pos"><option value="">Position…</option>{mvVeh && TYRE_POSITIONS[mvVeh.wheels].map(p => <option key={p}>{p}</option>)}</select>
                        <input className="input" placeholder="Reason" value={mv.reason} onChange={e => setMv({ ...mv, reason: e.target.value })} data-testid="tyre-move-reason" /></div>
                      <button className="btn-secondary mt-2" data-testid="tyre-move" onClick={() => act(() => S.moveTyre(tyre.id, mv.vehicleId, mv.position, mv.reason))}>Move</button></div>
                    <div className="border-t border-slate-100 pt-2"><div className="label">Remove from vehicle</div>
                      <div className="grid grid-cols-3 gap-2"><select className="input" value={rm.dest} onChange={e => setRm({ ...rm, dest: e.target.value as typeof rm.dest })} data-testid="tyre-remove-dest"><option value="in_store">Back to store</option><option value="retreading">Send for retread</option><option value="scrapped">Scrap</option></select>
                        <input className="input col-span-2" placeholder="Note (mandatory)" value={rm.note} onChange={e => setRm({ ...rm, note: e.target.value })} data-testid="tyre-remove-note" /></div>
                      <button className="btn-secondary mt-2" data-testid="tyre-remove" onClick={() => act(() => S.removeTyre(tyre.id, rm.dest, rm.note))}>Remove</button></div></>}
                </>}
              </div></Card>
              <Card title="Tyre history (traceable lifecycle)"><div className="p-3 text-xs" data-testid="tyre-history">
                <table className="w-full"><thead><tr>{['Date', 'Event', 'Vehicle / position', 'Odometer', 'Note', 'By'].map(h => <th key={h} className="th">{h}</th>)}</tr></thead>
                  <tbody>{[...tyre.history].reverse().map(h => <tr key={h.id} data-testid="tyre-event"><td className="td whitespace-nowrap">{fmtDate(h.date)}</td><td className="td font-semibold">{h.type}</td><td className="td whitespace-nowrap">{h.vehicleId ? `${veh(h.vehicleId)?.regNo} · ${h.position}` : '-'}</td><td className="td">{h.odometer != null ? fmtNum(h.odometer) : '-'}</td><td className="td">{h.note}</td><td className="td">{h.by}</td></tr>)}</tbody></table>
              </div></Card>
            </div>) : <Card><div className="p-5 text-sm text-slate-500">Select a tyre in the table to fit, move or remove it and to see its history.</div></Card>}
        </div>)}
    </div>
  )
}

// ======================= DEMO-12: workshop job cards =======================
export function WorkshopPage() {
  const route = useRoute()
  const id = route.split('/').filter(Boolean)[1]
  return id ? <JobCardDetail id={id} /> : <JobCardList />
}

function JobCardList() {
  const db = useScopedDb()
  const user = useStore(s => s.user)
  const S = useStore.getState()
  const T = today()
  const [show, setShow] = useState(false)
  const [f, setF] = useState({ vehicleId: '', complaint: '', inspection: '', odometer: '', technician: 'Gopal Sharma', expectedAt: `${addDays(T, 1)}T17:00`, estimate: '' })
  const veh = (id: string) => db.vehicles.find(v => v.id === id)
  return (
    <div>
      <PageHeader title="Workshop Job Cards" subtitle="Own-vehicle workshop jobs: estimate and approval, labour, parts from stock, quality check and closure." reqs="WS-001 · WS-002 · WS-003 · INV-002 · R-16"
        actions={can(user.role, 'jobcard.edit') && <button className="btn-primary" data-testid="jc-new" onClick={() => setShow(!show)}>{show ? 'Close form' : 'New job card'}</button>} />
      <Ribbon real="job-card lifecycle, stock issue/return, cost reconciliation, vehicle availability effect" mocked="technician list and labour rates are seeded values" />
      {show && can(user.role, 'jobcard.edit') && (
        <Card title="Open a job card" className="mb-4"><div className="p-4 space-y-2 text-sm" data-testid="jc-form">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <F label="Own vehicle"><select className="input" value={f.vehicleId} onChange={e => setF({ ...f, vehicleId: e.target.value, odometer: String(veh(e.target.value)?.odometer ?? '') })} data-testid="jc-vehicle"><option value="">Select…</option>{db.vehicles.filter(v => v.ownership === 'own').map(v => <option key={v.id} value={v.id}>{v.regNo}</option>)}</select></F>
            <F label="Odometer"><input className="input" value={f.odometer} onChange={e => setF({ ...f, odometer: e.target.value })} data-testid="jc-odo" /></F>
            <F label="Technician"><input className="input" value={f.technician} onChange={e => setF({ ...f, technician: e.target.value })} data-testid="jc-tech" /></F>
            <F label="Expected completion"><input type="datetime-local" className="input" value={f.expectedAt} onChange={e => setF({ ...f, expectedAt: e.target.value })} data-testid="jc-expected" /></F>
            <F label="Complaint" span={2}><input className="input" value={f.complaint} onChange={e => setF({ ...f, complaint: e.target.value })} data-testid="jc-complaint" /></F>
            <F label="Inspection findings" span={1}><input className="input" value={f.inspection} onChange={e => setF({ ...f, inspection: e.target.value })} data-testid="jc-inspection" /></F>
            <F label="Estimate (₹)"><input className="input" value={f.estimate} onChange={e => setF({ ...f, estimate: e.target.value })} data-testid="jc-estimate-in" /></F>
          </div>
          <button className="btn-primary" data-testid="jc-create" onClick={() => { const jid = act(() => S.createJobCard({ vehicleId: f.vehicleId, complaint: f.complaint, inspection: f.inspection, odometer: Number(f.odometer), technician: f.technician, expectedAt: f.expectedAt, estimate: Number(f.estimate) || 0 })); if (jid) go(`/workshop/${jid}`) }}>Open job card</button>
        </div></Card>)}
      <Card><DataTable testid="jc-table" rows={[...db.jobCards].sort((a, b) => b.openedAt.localeCompare(a.openedAt))} empty="No job cards" onRow={j => go(`/workshop/${j.id}`)}
        cols={[
          { key: 'n', header: 'Job card', render: j => <b>{j.jcNo}</b> }, { key: 'v', header: 'Vehicle', className: 'whitespace-nowrap', render: j => veh(j.vehicleId)?.regNo },
          { key: 'c', header: 'Complaint', render: j => j.complaint }, { key: 't', header: 'Technician', render: j => j.technician },
          { key: 's', header: 'Status', render: j => <Status value={j.status} /> },
          { key: 'e', header: 'Estimate', className: 'text-right', render: j => fmtINR(j.estimate) },
          { key: 'a', header: 'Actual (labour + parts)', className: 'text-right', render: j => fmtINR(jcLabour(j) + jcParts(j)) },
        ]} /></Card>
    </div>
  )
}

function JobCardDetail({ id }: { id: string }) {
  const db = useScopedDb()
  const user = useStore(s => s.user), settings = useStore(s => s.settings)
  const S = useStore.getState()
  const [lb, setLb] = useState({ op: '', hrs: '', rate: '450' })
  const [pt, setPt] = useState({ itemId: '', qty: '' })
  const [rq, setRq] = useState('1')
  const jc = db.jobCards.find(j => j.id === id)
  if (!jc) return <div className="card p-8 text-center" data-testid="jc-missing">Job card not found. <button className="text-brand-600 underline" onClick={() => go('/workshop')}>Back</button></div>
  const v = db.vehicles.find(x => x.id === jc.vehicleId)
  const mayEdit = can(user.role, 'jobcard.edit')
  const labour = jcLabour(jc), parts = jcParts(jc), total = labour + parts
  const moves = db.stock.filter(t => t.jobCardId === jc.id).sort((a, b) => a.id.localeCompare(b.id))
  const stockValue = moves.reduce((s, t) => s + (t.type === 'return' ? -1 : 1) * t.qty * t.rate, 0)
  const mnt = db.maintenance.find(m => m.id === jc.maintenanceId)
  const histCost = db.maintenance.filter(m => m.vehicleId === jc.vehicleId && m.invoiceNo === jc.jcNo).reduce((s, m) => s + m.labour + m.parts, 0)
  const reconciles = jc.status === 'closed' && mnt != null && total === stockValue + labour && histCost === total && parts === stockValue
  const apr = db.approvals.find(a => a.id === jc.approvalId)
  const steps: [string, string][] = [['open', 'Open'], ['estimate_pending', 'Estimate approval'], ['wip', 'In progress'], ['qc', 'Quality check'], ['closed', 'Closed']]
  const itemName = (iid: string) => db.items.find(i => i.id === iid)?.name ?? iid

  return (
    <div>
      <button className="text-xs text-brand-600 mb-2" onClick={() => go('/workshop')} data-testid="jc-back">‹ All job cards</button>
      <PageHeader title={jc.jcNo} subtitle={`${v?.regNo} · ${jc.complaint}`} reqs="WS-001 · WS-002 · WS-003 · INV-002" />
      <div className="flex gap-1 mb-4" data-testid="jc-steps">{steps.map(([k, l]) => <span key={k} className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${jc.status === k ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-slate-500 border-slate-200'}`}>{l}</span>)}</div>
      <div className="grid xl:grid-cols-2 gap-4">
        <Card title="Job details"><div className="p-4 text-sm space-y-1" data-testid="jc-info">
          <div>Status <b data-testid="jc-status">{jc.status.replace('_', ' ')}</b> · technician {jc.technician} · opened {fmtDateTime(jc.openedAt)} · expected {fmtDateTime(jc.expectedAt)}</div>
          <div>Odometer {fmtNum(jc.odometer)} km · inspection: {jc.inspection || '-'}</div>
          <div>Estimate <b>{fmtINR(jc.estimate)}</b> (approval needed above {fmtINR(settings.jobCardApprovalLimit)})</div>
          {apr && <div className="text-xs rounded px-2 py-1 bg-slate-50 border border-slate-200" data-testid="jc-approval">Estimate approval {apr.id}: <Status value={apr.status} />{apr.status === 'pending' ? ' pending with the Transport Manager' : ` by ${apr.history.at(-1)?.by}`}</div>}
          {mayEdit && jc.status === 'open' && <button className="btn-primary mt-2" data-testid="jc-submit-estimate" onClick={() => act(() => S.submitEstimate(jc.id))}>Submit estimate / start work</button>}
          {mayEdit && jc.status === 'wip' && <button className="btn-primary mt-2" data-testid="jc-qc" onClick={() => act(() => S.toQc(jc.id))}>Send to quality check</button>}
          {mayEdit && jc.status === 'qc' && <button className="btn-primary mt-2" data-testid="jc-close" onClick={() => act(() => S.closeJobCard(jc.id))}>Quality passed: release vehicle and close</button>}
          {!mayEdit && <div className="text-xs text-slate-500">Your role cannot change job cards.</div>}
        </div></Card>

        <Card title="Reconciliation: job card, stock and vehicle history"><div className="p-4 text-sm" data-testid="jc-recon">
          <table className="w-full"><tbody>
            <tr><td className="td">Labour</td><td className="td text-right" data-testid="recon-labour">{fmtINR(labour)}</td></tr>
            <tr><td className="td">Parts issued from stock</td><td className="td text-right" data-testid="recon-parts">{fmtINR(parts)}</td></tr>
            <tr className="font-semibold"><td className="td">Job card cost</td><td className="td text-right" data-testid="recon-total">{fmtINR(total)}</td></tr>
            <tr><td className="td">Net stock movement value (issues less returns)</td><td className="td text-right" data-testid="recon-stock">{fmtINR(stockValue)}</td></tr>
            <tr><td className="td">Vehicle maintenance history entry</td><td className="td text-right" data-testid="recon-history">{jc.status === 'closed' ? fmtINR(histCost) : 'created on closure'}</td></tr>
          </tbody></table>
          <div className="mt-2" data-testid="recon-ok">{jc.status === 'closed' ? (reconciles ? <Badge tone="green">Reconciles: job card = stock movement + labour = vehicle history</Badge> : <Badge tone="red">Does not reconcile</Badge>) : <Badge tone="gray">Final reconciliation on closure; stock value already matches parts: {parts === stockValue ? 'yes' : 'NO'}</Badge>}</div>
          {mnt && <div className="text-xs text-slate-500 mt-1">History entry {mnt.id} · downtime {mnt.downtimeHrs} h · invoice {mnt.invoiceNo}</div>}
        </div></Card>

        <Card title="Labour"><div className="p-4 space-y-2 text-sm" data-testid="jc-labour">
          <table className="w-full text-xs"><thead><tr>{['Operation', 'Hours', 'Rate', 'Cost'].map(h => <th key={h} className="th">{h}</th>)}</tr></thead><tbody>{jc.labour.map(l => <tr key={l.id} data-testid="labour-row"><td className="td">{l.op}</td><td className="td">{l.hrs}</td><td className="td">{fmtINR(l.rate)}</td><td className="td">{fmtINR(l.hrs * l.rate)}</td></tr>)}{!jc.labour.length && <tr><td className="td text-slate-500" colSpan={4}>No labour recorded</td></tr>}</tbody></table>
          {mayEdit && jc.status === 'wip' && <div className="grid grid-cols-4 gap-2"><input className="input col-span-2" placeholder="Operation" value={lb.op} onChange={e => setLb({ ...lb, op: e.target.value })} data-testid="lb-op" /><input className="input" placeholder="Hours" value={lb.hrs} onChange={e => setLb({ ...lb, hrs: e.target.value })} data-testid="lb-hrs" /><input className="input" placeholder="Rate" value={lb.rate} onChange={e => setLb({ ...lb, rate: e.target.value })} data-testid="lb-rate" />
            <button className="btn-secondary col-span-4" data-testid="lb-add" onClick={() => { const n = useStore.getState().db.jobCards.find(j => j.id === jc.id)!.labour.length; act(() => S.addLabour(jc.id, lb.op, Number(lb.hrs), Number(lb.rate))); if (useStore.getState().db.jobCards.find(j => j.id === jc.id)!.labour.length > n) setLb({ ...lb, op: '', hrs: '' }) }}>Add labour</button></div>}
        </div></Card>

        <Card title="Parts and consumables (issued from Jaipur Main Store)"><div className="p-4 space-y-2 text-sm" data-testid="jc-parts">
          <table className="w-full text-xs"><thead><tr>{['Item', 'Qty', 'Rate', 'Cost', ''].map(h => <th key={h} className="th">{h}</th>)}</tr></thead><tbody>{jc.parts.map(p => <tr key={p.id} data-testid="part-row"><td className="td">{itemName(p.itemId)}</td><td className="td">{p.qty}</td><td className="td">{fmtINR(p.rate)}</td><td className="td">{fmtINR(p.qty * p.rate)}</td><td className="td">{mayEdit && jc.status === 'wip' && <button className="btn-secondary btn-sm" data-testid="part-return" onClick={() => act(() => S.returnPart(jc.id, p.id, Number(rq)))}>Return {rq}</button>}</td></tr>)}{!jc.parts.length && <tr><td className="td text-slate-500" colSpan={5}>No parts issued</td></tr>}</tbody></table>
          {mayEdit && jc.status === 'wip' && <div className="grid grid-cols-4 gap-2"><select className="input col-span-2" value={pt.itemId} onChange={e => setPt({ ...pt, itemId: e.target.value })} data-testid="pt-item"><option value="">Item…</option>{db.items.map(i => <option key={i.id} value={i.id}>{i.name} (on hand {stockOf(db, i.id)})</option>)}</select><input className="input" placeholder="Qty" value={pt.qty} onChange={e => setPt({ ...pt, qty: e.target.value })} data-testid="pt-qty" /><input className="input" title="Quantity to return" value={rq} onChange={e => setRq(e.target.value)} data-testid="pt-return-qty" />
            <button className="btn-secondary col-span-4" data-testid="pt-issue" onClick={() => { const n = useStore.getState().db.jobCards.find(j => j.id === jc.id)!.parts.length; act(() => S.issuePart(jc.id, pt.itemId, Number(pt.qty))); if (useStore.getState().db.jobCards.find(j => j.id === jc.id)!.parts.length > n) setPt({ ...pt, qty: '' }) }}>Issue part</button></div>}
        </div></Card>

        <div className="xl:col-span-2"><Card title="Stock movements for this job card"><div className="p-3" data-testid="jc-moves">
          <table className="w-full text-xs"><thead><tr>{['Reference', 'Item', 'Type', 'Qty', 'Rate', 'Value', 'By'].map(h => <th key={h} className="th">{h}</th>)}</tr></thead><tbody>{moves.map(t => <tr key={t.id} data-testid="move-row"><td className="td">{t.ref}</td><td className="td">{itemName(t.itemId)}</td><td className="td">{t.type}</td><td className="td">{t.qty}</td><td className="td">{fmtINR(t.rate)}</td><td className="td">{fmtINR(t.qty * t.rate)}</td><td className="td">{t.by}</td></tr>)}{!moves.length && <tr><td className="td text-slate-500" colSpan={7}>No stock movement yet</td></tr>}</tbody></table>
        </div></Card></div>
      </div>
    </div>
  )
}

// ======================= DEMO-13: inventory =======================
const ADJ_CODES = ['Count variance', 'Damaged in store', 'Found stock', 'Data correction']
const CLR_CODES = ['Obsolete', 'Expired', 'Damaged beyond use', 'Scrap sale']

export function InventoryPage() {
  const db = useScopedDb()
  const user = useStore(s => s.user), settings = useStore(s => s.settings)
  const S = useStore.getState()
  const [tab, setTab] = useState('stock')
  const [af, setAf] = useState({ itemId: '', direction: 'out' as 'in' | 'out', qty: '', reasonCode: ADJ_CODES[0], notes: '', evidence: [] as string[] })
  const [cf, setCf] = useState({ itemId: '', qty: '', reasonCode: CLR_CODES[0], notes: '', evidence: [] as string[] })
  const item = (id: string) => db.items.find(i => i.id === id)
  const rows = db.items.map(i => ({ ...i, onHand: stockOf(db, i.id), pending: db.stock.filter(t => t.itemId === i.id && t.status === 'pending_approval').length }))
  const totalValue = rows.reduce((s, r) => s + r.onHand * r.rate, 0)
  const mayRequest = can(user.role, 'inventory.request') || can(user.role, 'inventory.approve')
  const audit = db.audit.filter(a => a.entity === 'Stock').sort((a, b) => b.ts.localeCompare(a.ts) || b.id.localeCompare(a.id))
  const sendAdj = () => { const n = useStore.getState().db.stock.length; act(() => S.adjustStock({ itemId: af.itemId, direction: af.direction, qty: Number(af.qty), reasonCode: af.reasonCode, notes: af.notes, evidence: af.evidence })); if (useStore.getState().db.stock.length > n) setAf({ ...af, qty: '', notes: '', evidence: [] }) }
  const sendClr = () => { const n = useStore.getState().db.stock.length; act(() => S.clearStock({ itemId: cf.itemId, direction: 'out', qty: Number(cf.qty), reasonCode: cf.reasonCode, notes: cf.notes, evidence: cf.evidence })); if (useStore.getState().db.stock.length > n) setCf({ ...cf, qty: '', notes: '', evidence: [] }) }
  const sel = item(af.itemId), selC = item(cf.itemId)
  return (
    <div>
      <PageHeader title="Inventory" subtitle="Workshop spares and consumables: balance, movements, adjustment and clearance with reason, approval and audit." reqs="INV-001..005 · BR-12 · R-17..R-19" />
      <Ribbon real="stock balance = posted movements; adjustment/clearance limits, approval, balance and value update, audit" mocked="the ERP posting reference is generated locally; supporting documents are file names only" />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'stock', label: 'Stock balance', count: rows.length }, { id: 'txn', label: 'Transactions', count: db.stock.length }, { id: 'adjust', label: 'Adjust / clear stock' }, { id: 'audit', label: 'Audit trail', count: audit.length || undefined }]} />
      {tab === 'stock' && <Card><DataTable testid="stock-table" rows={rows} pageSize={12}
        cols={[
          { key: 'c', header: 'Item code', render: i => <span className="font-mono text-xs">{i.code}</span> }, { key: 'n', header: 'Item', render: i => <b>{i.name}</b> },
          { key: 'cat', header: 'Category', render: i => i.category }, { key: 'oh', header: 'On hand', className: 'text-right', render: i => <span data-testid={`onhand-${i.code}`}>{fmtNum(i.onHand)} {i.uom}</span> },
          { key: 'ro', header: 'Reorder level', className: 'text-right', render: i => fmtNum(i.reorderLevel) }, { key: 'r', header: 'Rate', className: 'text-right', render: i => fmtINR(i.rate) },
          { key: 'v', header: 'Value', className: 'text-right', render: i => <span data-testid={`value-${i.code}`}>{fmtINR(i.onHand * i.rate)}</span> },
          { key: 's', header: 'Status', render: i => <span className="flex gap-1">{i.onHand <= i.reorderLevel ? <Badge tone="red">below reorder</Badge> : <Badge tone="green">ok</Badge>}{i.pending > 0 && <Badge tone="amber">{i.pending} pending approval</Badge>}</span> },
        ]} /><div className="px-4 py-2 text-sm text-slate-600 border-t border-slate-100">Total stock value <b data-testid="stock-total">{fmtINR(totalValue)}</b></div></Card>}
      {tab === 'txn' && <Card><DataTable testid="stk-txn" rows={[...db.stock].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))} pageSize={12}
        cols={[
          { key: 'd', header: 'Date', render: t => fmtDate(t.date) }, { key: 'i', header: 'Item', render: t => item(t.itemId)?.name },
          { key: 't', header: 'Type', render: t => <Badge tone={['receipt', 'return', 'adjust_in'].includes(t.type) ? 'green' : 'amber'}>{t.type.replace('_', ' ')}</Badge> },
          { key: 'q', header: 'Qty', className: 'text-right', render: t => t.qty }, { key: 'v', header: 'Value', className: 'text-right', render: t => fmtINR(t.qty * t.rate) },
          { key: 'st', header: 'Status', render: t => <Status value={t.status} /> }, { key: 'r', header: 'Reference', render: t => t.ref },
          { key: 'pr', header: 'Posting ref', render: t => <span className="font-mono text-xs">{t.postingRef ?? '-'}</span> },
          { key: 'rs', header: 'Reason', render: t => <span className="text-xs">{t.reason ?? ''}{t.evidence?.length ? ` · 📎 ${t.evidence.join(', ')}` : ''}</span> },
          { key: 'v2', header: 'Vehicle', render: t => db.vehicles.find(v => v.id === t.vehicleId)?.regNo ?? '-' }, { key: 'b', header: 'By', render: t => t.by },
        ]} /></Card>}
      {tab === 'adjust' && (
        <div className="grid xl:grid-cols-2 gap-4">
          <Card title={`Stock adjustment (approval above ${fmtINR(settings.approvalThresholds.stockAdjustment)})`}>
            {!mayRequest ? <div className="p-4 text-sm text-slate-500">Your role cannot request stock changes.</div> : (
              <div className="p-4 space-y-2 text-sm" data-testid="adj-form">
                <div className="grid grid-cols-2 gap-2">
                  <F label="Item" span={2}><select className="input" value={af.itemId} onChange={e => setAf({ ...af, itemId: e.target.value })} data-testid="adj-item"><option value="">Select…</option>{db.items.map(i => <option key={i.id} value={i.id}>{i.name} (on hand {stockOf(db, i.id)})</option>)}</select></F>
                  <F label="Direction"><select className="input" value={af.direction} onChange={e => setAf({ ...af, direction: e.target.value as 'in' | 'out' })} data-testid="adj-dir"><option value="out">Decrease</option><option value="in">Increase</option></select></F>
                  <F label="Quantity"><input className="input" value={af.qty} onChange={e => setAf({ ...af, qty: e.target.value })} data-testid="adj-qty" /></F>
                  <F label="Reason code"><select className="input" value={af.reasonCode} onChange={e => setAf({ ...af, reasonCode: e.target.value })} data-testid="adj-code">{ADJ_CODES.map(c => <option key={c}>{c}</option>)}</select></F>
                  <F label="Value of change"><div className="py-1.5 font-semibold" data-testid="adj-value">{sel ? fmtINR((Number(af.qty) || 0) * sel.rate) : '-'}</div></F>
                  <F label="Reason details" span={2}><input className="input" value={af.notes} onChange={e => setAf({ ...af, notes: e.target.value })} data-testid="adj-notes" /></F>
                </div>
                <div className="flex items-center gap-2"><button className="btn-secondary" data-testid="adj-attach" onClick={() => setAf({ ...af, evidence: [...af.evidence, `stock_count_sheet_${af.evidence.length + 1}.pdf`] })}>📎 Attach supporting document (simulated)</button><span className="flex gap-1" data-testid="adj-files">{af.evidence.map(e => <Badge key={e} tone="blue">{e}</Badge>)}</span></div>
                <button className="btn-primary" data-testid="adj-submit" onClick={sendAdj}>Submit adjustment</button>
              </div>)}
          </Card>
          <Card title={`Stock clearance / write-off (approval above ${fmtINR(settings.approvalThresholds.stockClearance)})`}>
            {!mayRequest ? <div className="p-4 text-sm text-slate-500">Your role cannot request stock changes.</div> : (
              <div className="p-4 space-y-2 text-sm" data-testid="clr-form">
                <div className="grid grid-cols-2 gap-2">
                  <F label="Item" span={2}><select className="input" value={cf.itemId} onChange={e => setCf({ ...cf, itemId: e.target.value })} data-testid="clr-item"><option value="">Select…</option>{db.items.map(i => <option key={i.id} value={i.id}>{i.name} (on hand {stockOf(db, i.id)})</option>)}</select></F>
                  <F label="Quantity"><input className="input" value={cf.qty} onChange={e => setCf({ ...cf, qty: e.target.value })} data-testid="clr-qty" /></F>
                  <F label="Reason code"><select className="input" value={cf.reasonCode} onChange={e => setCf({ ...cf, reasonCode: e.target.value })} data-testid="clr-code">{CLR_CODES.map(c => <option key={c}>{c}</option>)}</select></F>
                  <F label="Value written off"><div className="py-1.5 font-semibold" data-testid="clr-value">{selC ? fmtINR((Number(cf.qty) || 0) * selC.rate) : '-'}</div></F>
                  <F label="Reason details" span={2}><input className="input" value={cf.notes} onChange={e => setCf({ ...cf, notes: e.target.value })} data-testid="clr-notes" /></F>
                </div>
                <div className="flex items-center gap-2"><button className="btn-secondary" data-testid="clr-attach" onClick={() => setCf({ ...cf, evidence: [...cf.evidence, `writeoff_note_${cf.evidence.length + 1}.pdf`] })}>📎 Attach supporting document (simulated)</button><span className="flex gap-1" data-testid="clr-files">{cf.evidence.map(e => <Badge key={e} tone="blue">{e}</Badge>)}</span></div>
                <button className="btn-primary" data-testid="clr-submit" onClick={sendClr}>Submit clearance</button>
              </div>)}
          </Card>
        </div>)}
      {tab === 'audit' && <Card><div className="p-3" data-testid="stock-audit"><table className="w-full text-xs"><thead><tr>{['When', 'User', 'Item', 'Action', 'Balance / change', 'Reason'].map(h => <th key={h} className="th">{h}</th>)}</tr></thead>
        <tbody>{audit.map(a => <tr key={a.id} data-testid="stock-audit-row"><td className="td whitespace-nowrap">{fmtDateTime(a.ts)}</td><td className="td whitespace-nowrap">{a.user} <span className="text-slate-400">{a.role}</span></td><td className="td">{a.entityLabel}</td><td className="td font-semibold">{a.action.replace(/_/g, ' ')}</td><td className="td">{a.oldValue ? `${a.oldValue} → ` : ''}{a.newValue}</td><td className="td">{a.reason ?? '-'}</td></tr>)}{!audit.length && <tr><td className="td text-slate-500" colSpan={6}>No stock audit entries yet</td></tr>}</tbody></table></div></Card>}
    </div>
  )
}
