import { useState } from 'react'
import { useScopedDb, useStore } from '../../store'
import { addDays, fmtDate, fmtINR, fmtNum, today } from '../../lib/clock'
import { currentVersion, docState, stockOf, tyreKmRun } from '../../domain/rules'
import { Badge, Card, DataTable, OwnershipBadge, PageHeader, Ribbon, Status, Tabs } from '../components/ui'

export function FleetPage() {
  const db = useScopedDb()
  const settings = useStore(s => s.settings)
  const [tab, setTab] = useState('vehicles')
  const T = today()
  const owner = (type: string, id: string) =>
    type === 'vehicle' ? db.vehicles.find(v => v.id === id)?.regNo : type === 'driver' ? db.drivers.find(d => d.id === id)?.name : db.vendors.find(v => v.id === id)?.name
  const docRows = db.docs.map(d => {
    const { state, daysLeft } = docState(d, T, settings.docWarnDays)
    return { ...d, state, daysLeft, v: currentVersion(d)! }
  }).sort((a, b) => (a.daysLeft ?? 99999) - (b.daysLeft ?? 99999))
  const vehDocIssue = (id: string) => docRows.filter(d => d.ownerType === 'vehicle' && d.ownerId === id && (d.state === 'expired' || d.state === 'expiring'))

  return (
    <div>
      <PageHeader title="Fleet & Documents" subtitle="Vehicle, driver and vendor masters, with statutory documents and expiry control." reqs="FLT-001..006 · BR-01 · BR-02 · R-12" />
      <Ribbon real="expiry state is computed against the demo date; expired documents block allocation, expiring ones warn (policy in Settings)" mocked="uploaded files are metadata only" phase="upload with versioning and reminder configuration: Phase (c)" />
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'vehicles', label: 'Vehicles', count: db.vehicles.length }, { id: 'drivers', label: 'Drivers', count: db.drivers.length },
        { id: 'vendors', label: 'Vendors', count: db.vendors.length }, { id: 'docs', label: 'Documents', count: docRows.length }]} />
      {tab === 'vehicles' && (
        <Card><DataTable testid="veh-table" rows={db.vehicles} pageSize={20} searchText={v => `${v.regNo} ${v.make} ${v.model} ${v.branch}`}
          cols={[
            { key: 'reg', header: 'Registration', sort: v => v.regNo, render: v => <b>{v.regNo}</b> },
            { key: 'own', header: 'Ownership', render: v => <OwnershipBadge o={v.ownership} /> },
            { key: 'type', header: 'Type', render: v => `${v.type} · ${v.capacityT} t` },
            { key: 'make', header: 'Make / model', render: v => `${v.make} ${v.model}` },
            { key: 'br', header: 'Branch', render: v => v.branch },
            { key: 'ven', header: 'Vendor', render: v => db.vendors.find(x => x.id === v.vendorId)?.name ?? '-' },
            { key: 'gps', header: 'GPS / FASTag', render: v => <span className="font-mono text-[11px]">{v.gpsId} / {v.fastagId}</span> },
            { key: 'odo', header: 'Odometer', className: 'text-right', render: v => fmtNum(v.odometer) },
            { key: 'docs', header: 'Documents', render: v => { const i = vehDocIssue(v.id); return i.length ? <span className="flex gap-1 flex-wrap">{i.map(d => <Badge key={d.id} tone={d.state === 'expired' ? 'red' : 'amber'}>{d.kind} {d.state}</Badge>)}</span> : <Badge tone="green">all valid</Badge> } },
          ]} /></Card>
      )}
      {tab === 'drivers' && (
        <Card><DataTable testid="drv-table" rows={db.drivers} pageSize={20} searchText={d => `${d.name} ${d.empNo}`}
          cols={[
            { key: 'n', header: 'Driver', sort: d => d.name, render: d => <b>{d.name}</b> },
            { key: 'e', header: 'Emp / vendor ID', render: d => <span className="font-mono text-xs">{d.empNo}</span> },
            { key: 'own', header: 'Type', render: d => (d.vendorId ? <Badge tone="purple">Vendor driver</Badge> : <Badge tone="blue">Employee</Badge>) },
            { key: 'ven', header: 'Vendor', render: d => db.vendors.find(v => v.id === d.vendorId)?.name ?? '-' },
            { key: 'br', header: 'Branch', render: d => d.branch },
            { key: 'ph', header: 'Phone', render: d => d.phone },
            { key: 'st', header: 'Status', render: d => <Status value={d.status} /> },
            { key: 'lic', header: 'Licence', render: d => { const x = docRows.find(r => r.ownerType === 'driver' && r.ownerId === d.id && r.kind === 'Driving Licence'); return x ? <span className="flex items-center gap-1.5"><Status value={x.state} />{fmtDate(x.v.expiryDate)}</span> : '-' } },
          ]} /></Card>
      )}
      {tab === 'vendors' && (
        <Card><DataTable testid="ven-table" rows={db.vendors} empty="No vendor records in your scope"
          cols={[
            { key: 'c', header: 'Code', render: v => <span className="font-mono text-xs">{v.code}</span> },
            { key: 'n', header: 'Vendor', render: v => <b>{v.name}</b> },
            { key: 'ct', header: 'Contact', render: v => `${v.contact} · ${v.phone}` },
            { key: 'g', header: 'GSTIN', render: v => <span className="font-mono text-xs">{v.gstin}</span> },
            { key: 'r', header: 'Rate / km', render: v => fmtINR(v.ratePerKm) },
            { key: 'cu', header: 'Contract until', render: v => fmtDate(v.contractUntil) },
            { key: 's', header: 'Status', render: v => <Status value={v.status} /> },
            { key: 'veh', header: 'Linked vehicles', render: v => db.vehicles.filter(x => x.vendorId === v.id).map(x => x.regNo).join(', ') || '-' },
          ]} /></Card>
      )}
      {tab === 'docs' && (
        <Card><DataTable testid="doc-table" rows={docRows} pageSize={15} searchText={d => `${owner(d.ownerType, d.ownerId)} ${d.kind}`}
          cols={[
            { key: 'o', header: 'Owner', render: d => <span><b>{owner(d.ownerType, d.ownerId)}</b> <span className="text-[11px] text-slate-400">{d.ownerType}</span></span> },
            { key: 'k', header: 'Document', render: d => d.kind },
            { key: 'no', header: 'Number', render: d => <span className="font-mono text-xs">{d.v.number}</span> },
            { key: 'ex', header: 'Expiry', sort: d => d.v.expiryDate ?? '9999', render: d => (d.v.expiryDate ? `${fmtDate(d.v.expiryDate)} (${d.daysLeft! < 0 ? `${-d.daysLeft!} d ago` : `in ${d.daysLeft} d`})` : 'No expiry') },
            { key: 'st', header: 'State', render: d => <Status value={d.state} /> },
            { key: 'ver', header: 'Versions', render: d => `v${d.v.version} of ${d.versions.length}` },
            { key: 'al', header: 'Allocation effect', render: d => (d.state === 'expired' ? <Badge tone="red">BLOCKED</Badge> : d.state === 'expiring' ? (settings.expiringDocPolicy === 'block' ? <Badge tone="red">BLOCKED</Badge> : <Badge tone="amber">WARN</Badge>) : <span className="text-slate-400">none</span>) },
          ]} /></Card>
      )}
    </div>
  )
}

export function MaintenancePage() {
  const db = useScopedDb()
  const [tab, setTab] = useState('pm')
  const T = today()
  const veh = (id: string) => db.vehicles.find(v => v.id === id)
  const pmRows = db.pmSchedules.map(p => {
    const v = veh(p.vehicleId)!
    const nextDate = p.intervalDays ? addDays(p.lastDate, p.intervalDays) : undefined
    const nextKm = p.intervalKm ? p.lastKm + p.intervalKm : undefined
    const overdue = (nextDate && nextDate < T) || (nextKm != null && v.odometer >= nextKm)
    const due = !overdue && ((nextDate && nextDate <= addDays(T, 15)) || (nextKm != null && v.odometer >= nextKm - 1000))
    return { ...p, v, nextDate, nextKm, state: overdue ? 'expired' : due ? 'expiring' : 'valid', label: overdue ? 'overdue' : due ? 'due soon' : 'ok' }
  })
  return (
    <div>
      <PageHeader title="Maintenance, Accidents & Tyres" subtitle="Preventive schedule, repair history, incident records and tyre lifecycle." reqs="FLT-011..015 · BR-11 · R-13 · R-14 · R-15" />
      <Ribbon real="PM due/overdue is computed from date and odometer; tyre KM run is computed from fitment odometer" mocked="photos and invoices are file names only" phase="create records, tyre fit/move with uniqueness enforcement: Phase (c)" />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'pm', label: 'PM schedule', count: pmRows.length }, { id: 'rec', label: 'Maintenance records', count: db.maintenance.length }, { id: 'acc', label: 'Accidents', count: db.accidents.length }, { id: 'tyre', label: 'Tyres', count: db.tyres.length }]} />
      {tab === 'pm' && <Card><DataTable testid="pm-table" rows={pmRows} pageSize={12}
        cols={[
          { key: 'v', header: 'Vehicle', render: p => <b>{p.v.regNo}</b> }, { key: 't', header: 'Task', render: p => p.task },
          { key: 'l', header: 'Last done', render: p => `${fmtDate(p.lastDate)} @ ${fmtNum(p.lastKm)} km` },
          { key: 'n', header: 'Next due', render: p => `${p.nextDate ? fmtDate(p.nextDate) : '-'} / ${p.nextKm ? fmtNum(p.nextKm) + ' km' : '-'}` },
          { key: 's', header: 'State', render: p => <Status value={p.state} label={p.label} /> },
        ]} /></Card>}
      {tab === 'rec' && <Card><DataTable testid="mnt-table" rows={[...db.maintenance].sort((a, b) => b.date.localeCompare(a.date))} pageSize={12}
        cols={[
          { key: 'd', header: 'Date', render: m => fmtDate(m.date) }, { key: 'v', header: 'Vehicle', render: m => <b>{veh(m.vehicleId)?.regNo}</b> },
          { key: 'k', header: 'Type', render: m => <Badge tone={m.kind === 'repair' ? 'amber' : 'blue'}>{m.kind}</Badge> }, { key: 'w', header: 'Workshop', render: m => m.workshop },
          { key: 'desc', header: 'Work', render: m => m.description }, { key: 'c', header: 'Cost', className: 'text-right', render: m => fmtINR(m.labour + m.parts) },
          { key: 'dt', header: 'Downtime', render: m => `${m.downtimeHrs} h` }, { key: 'i', header: 'Invoice', render: m => m.invoiceNo },
        ]} /></Card>}
      {tab === 'acc' && <Card><DataTable testid="acc-table" rows={db.accidents} empty="No incidents recorded"
        cols={[
          { key: 'd', header: 'Date', render: a => fmtDate(a.dateTime) }, { key: 'v', header: 'Vehicle', render: a => <b>{veh(a.vehicleId)?.regNo}</b> },
          { key: 'dr', header: 'Driver', render: a => db.drivers.find(d => d.id === a.driverId)?.name }, { key: 'l', header: 'Location', render: a => a.location },
          { key: 't', header: 'Type', render: a => a.type }, { key: 's', header: 'Severity', render: a => <Badge tone={a.severity === 'minor' ? 'amber' : 'red'}>{a.severity}</Badge> },
          { key: 'c', header: 'Claim ref', render: a => a.insuranceRef ?? '-' }, { key: 'e', header: 'Estimate', className: 'text-right', render: a => fmtINR(a.estimate) },
          { key: 'st', header: 'Status', render: a => <Status value={a.status} /> },
        ]} /></Card>}
      {tab === 'tyre' && <Card><DataTable testid="tyre-table" rows={db.tyres} pageSize={15} searchText={t => `${t.tyreNo} ${t.brand}`}
        cols={[
          { key: 'n', header: 'Tyre no. (unique)', render: t => <b className="font-mono text-xs">{t.tyreNo}</b> }, { key: 'b', header: 'Brand / size', render: t => `${t.brand} ${t.size}` },
          { key: 's', header: 'Status', render: t => <Status value={t.status} /> },
          { key: 'p', header: 'Active position', render: t => (t.status === 'fitted' ? `${veh(t.vehicleId!)?.regNo} · ${t.position}` : '-') },
          { key: 'k', header: 'KM run', className: 'text-right', render: t => fmtNum(tyreKmRun(t, t.vehicleId ? veh(t.vehicleId)?.odometer : undefined)) },
          { key: 'm', header: 'Tread', render: t => `${t.treadMm} mm` }, { key: 'c', header: 'Cost', className: 'text-right', render: t => fmtINR(t.cost) },
          { key: 'h', header: 'History', render: t => `${t.history.length} events` },
        ]} /></Card>}
    </div>
  )
}

export function WorkshopPage() {
  const db = useScopedDb()
  const veh = (id: string) => db.vehicles.find(v => v.id === id)
  return (
    <div>
      <PageHeader title="Workshop Job Cards" subtitle="Own-vehicle workshop jobs with labour and parts consumption." reqs="WS-001 · WS-002 · WS-003 · R-16" />
      <Ribbon real="job-card cost is labour + parts issued from stock" mocked="technician names are seeded" phase="create, issue parts, approve estimate and close: Phase (c)" />
      <Card><DataTable testid="jc-table" rows={db.jobCards} empty="No job cards"
        cols={[
          { key: 'n', header: 'Job card', render: j => <b>{j.jcNo}</b> }, { key: 'v', header: 'Vehicle', render: j => veh(j.vehicleId)?.regNo },
          { key: 'c', header: 'Complaint', render: j => j.complaint }, { key: 't', header: 'Technician', render: j => j.technician },
          { key: 's', header: 'Status', render: j => <Status value={j.status} /> },
          { key: 'e', header: 'Estimate', className: 'text-right', render: j => fmtINR(j.estimate) },
          { key: 'a', header: 'Actual (labour + parts)', className: 'text-right', render: j => fmtINR(j.labour.reduce((s, l) => s + l.hrs * l.rate, 0) + j.parts.reduce((s, p) => s + p.qty * p.rate, 0)) },
        ]} /></Card>
    </div>
  )
}

export function InventoryPage() {
  const db = useScopedDb()
  const [tab, setTab] = useState('stock')
  const rows = db.items.map(i => ({ ...i, onHand: stockOf(db, i.id) }))
  return (
    <div>
      <PageHeader title="Inventory" subtitle="Workshop spares and consumables: stock balance, receipts, issues, adjustments and clearance." reqs="INV-001..005 · BR-12 · R-17..R-19" />
      <Ribbon real="stock balance = posted receipts less issues, adjustments and clearances" mocked="item master is seeded" phase="receipt/issue, adjustment and clearance with approval: Phase (c)" />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'stock', label: 'Stock balance', count: rows.length }, { id: 'txn', label: 'Transactions', count: db.stock.length }]} />
      {tab === 'stock' && <Card><DataTable testid="stock-table" rows={rows} pageSize={12}
        cols={[
          { key: 'c', header: 'Item code', render: i => <span className="font-mono text-xs">{i.code}</span> }, { key: 'n', header: 'Item', render: i => <b>{i.name}</b> },
          { key: 'cat', header: 'Category', render: i => i.category }, { key: 'oh', header: 'On hand', className: 'text-right', render: i => `${fmtNum(i.onHand)} ${i.uom}` },
          { key: 'ro', header: 'Reorder level', className: 'text-right', render: i => fmtNum(i.reorderLevel) },
          { key: 'v', header: 'Value', className: 'text-right', render: i => fmtINR(i.onHand * i.rate) },
          { key: 's', header: 'Status', render: i => (i.onHand <= i.reorderLevel ? <Badge tone="red">below reorder</Badge> : <Badge tone="green">ok</Badge>) },
        ]} /></Card>}
      {tab === 'txn' && <Card><DataTable testid="stk-txn" rows={[...db.stock].sort((a, b) => b.date.localeCompare(a.date))} pageSize={12}
        cols={[
          { key: 'd', header: 'Date', render: t => fmtDate(t.date) }, { key: 'i', header: 'Item', render: t => db.items.find(i => i.id === t.itemId)?.name },
          { key: 't', header: 'Type', render: t => <Badge tone={t.type === 'receipt' || t.type === 'return' || t.type === 'adjust_in' ? 'green' : 'amber'}>{t.type.replace('_', ' ')}</Badge> },
          { key: 'q', header: 'Qty', className: 'text-right', render: t => t.qty }, { key: 'r', header: 'Reference', render: t => t.ref },
          { key: 'v', header: 'Vehicle', render: t => db.vehicles.find(v => v.id === t.vehicleId)?.regNo ?? '-' }, { key: 'b', header: 'By', render: t => t.by },
        ]} /></Card>}
    </div>
  )
}
