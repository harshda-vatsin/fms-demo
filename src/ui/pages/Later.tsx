import { Badge, Card, DataTable, PageHeader, Ribbon } from '../components/ui'
import { SCENARIOS } from '../../domain/scenarios'
import { go } from '../router'

/** Phase (d) scenarios already delivered; (d2) adds DEMO-17..20. */
const BUILT_D = ['DEMO-14', 'DEMO-15', 'DEMO-16']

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
      <PageHeader title="Demo Mode" subtitle="The 20 scenarios SFPL will score, with their pass criteria verbatim from the workbook." reqs="Demo & UAT Checklist" />
      <Ribbon real="scenario text and pass criteria are copied verbatim from the Demo & UAT Checklist" phase="the guided panel, live evidence checks and Pass/Fail marking are completed in Phase (e)" />
      <Card><DataTable testid="scenario-list" rows={SCENARIOS} pageSize={25}
        cols={[
          { key: 'id', header: 'Scenario', className: 'whitespace-nowrap', render: s => <b className="font-mono">{s.id}</b> },
          { key: 't', header: 'Demonstration / UAT scenario', render: s => <span data-testid={`scn-${s.id}`}>{s.scenario}</span> },
          { key: 'c', header: 'Expected evidence / pass criteria', render: s => <span data-testid={`crit-${s.id}`}>{s.criteria}</span> },
          { key: 'r', header: 'Real logic', render: s => <span className="text-xs text-emerald-800">{s.real.join('; ')}</span> },
          { key: 'm', header: 'Simulated', render: s => <span className="text-xs text-amber-800">{s.simulated.join('; ')}</span> },
          { key: 'p', header: 'Built in', render: s => { const built = BUILT_D.includes(s.id) || s.phase === 'b' || s.phase === 'c'; return <Badge tone={built ? 'green' : 'gray'}>{built ? `Phase (${s.phase}): built` : `Phase (${s.phase}): pending`}</Badge> } },
          { key: 'g', header: '', render: s => <button className="btn-secondary btn-sm" onClick={() => go(s.route)}>Open screen</button> },
        ]} /></Card>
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
