import { useState } from 'react'
import { DocumentsPanel } from './PhaseC'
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
      {tab === 'docs' && <DocumentsPanel />}
    </div>
  )
}
