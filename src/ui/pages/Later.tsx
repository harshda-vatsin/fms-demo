import { Badge, Card, DataTable, PageHeader, Ribbon } from '../components/ui'

const SCENARIOS: [string, string, string][] = [
  ['DEMO-01', 'DC import, own vehicle + driver allocation, visible in web and mobile', 'b'],
  ['DEMO-02', 'Hired vehicle trip creation and allocation', 'b'], ['DEMO-03', 'Driver attendance and office correction with audit', 'b'],
  ['DEMO-04', 'Start trip, multi-stop delivery, close with final KM', 'b'], ['DEMO-05', 'Offline capture, sync, duplicate prevention, conflict', 'b'],
  ['DEMO-06', 'Edit a submitted trip sheet (before/after, approval route)', 'b'], ['DEMO-07', 'Additional target KM request and approval', 'b'],
  ['DEMO-08', 'FASTag and fuel capture, validation, ERP posting and reconciliation', 'c'], ['DEMO-09', 'Statutory documents, expiry alerts, allocation block/warn', 'c'],
  ['DEMO-10', 'Maintenance and accident records', 'c'], ['DEMO-11', 'Tyre register, fit, move, history', 'c'], ['DEMO-12', 'Workshop job card with parts and labour', 'c'],
  ['DEMO-13', 'Stock adjustment and clearance with approval', 'c'], ['DEMO-14', 'Reports with filters, drill-down, export', 'd'],
  ['DEMO-15', 'API docs, auth, scopes, sandbox call', 'd'], ['DEMO-16', 'API error, retry/replay, idempotency, webhook', 'd'],
  ['DEMO-17', 'AI expense anomaly flagging with override', 'd'], ['DEMO-18', 'OCR extraction with mandatory validation', 'd'],
  ['DEMO-19', 'Driver and office trip expense entry, offline sync', 'd'], ['DEMO-20', 'Advance, settlement, ERP posting, trip expense MIS', 'd'],
]

export function AiPage() {
  return (
    <div>
      <PageHeader title="AI Assist" subtitle="Expense anomaly flagging and invoice OCR, always with human review." reqs="AI-002 · AI-004 · AI-006" />
      <Ribbon phase="Phase (d). Will be labelled as rule-based scoring and canned OCR output, not a trained model" />
      <Card><div className="p-6 text-slate-500 text-sm">Not built yet. Arrives in Phase (d) with DEMO-17 and DEMO-18.</div></Card>
    </div>
  )
}

export function DemoPage() {
  return (
    <div>
      <PageHeader title="Demo Mode" subtitle="Guided walkthrough of DEMO-01 to DEMO-20 with pass criteria and Pass/Fail marking." reqs="Demo & UAT Checklist" />
      <Ribbon phase="Phase (e). The guided panel, per-scenario real-vs-simulated tags and Pass/Fail marking are built last" />
      <Card><DataTable testid="scenario-list" rows={SCENARIOS.map(([id, title, phase]) => ({ id, title, phase }))} pageSize={25}
        cols={[{ key: 'id', header: 'Scenario', render: s => <b className="font-mono">{s.id}</b> }, { key: 't', header: 'What it shows', render: s => s.title },
          { key: 'p', header: 'Built in', render: s => <Badge tone="gray">Phase ({s.phase})</Badge> }]} /></Card>
    </div>
  )
}

export function CoveragePage() {
  const rows = [['TRP', 20], ['FLT', 15], ['WS', 3], ['INV', 5], ['APR', 2], ['ERP', 4], ['RPT', 1], ['SEC', 1], ['R-01..R-23', 23], ['NFR', 12], ['BR', 14], ['INT', 7], ['API', 5], ['AI', 6], ['TEX', 9]]
  return (
    <div>
      <PageHeader title="Requirement Coverage" subtitle="Each requirement ID mapped to the screen that demonstrates it, plus the Vendor Evaluation Matrix export." reqs="127 requirements" />
      <Ribbon phase="Phase (e). The per-requirement mapping and the pre-filled matrix export are built last" />
      <Card title="Requirement counts by module"><DataTable rows={rows.map(([m, n]) => ({ id: String(m), n: n as number }))} pageSize={20}
        cols={[{ key: 'm', header: 'Module', render: r => <b>{r.id}</b> }, { key: 'n', header: 'Requirements', render: r => r.n }]} /></Card>
    </div>
  )
}
