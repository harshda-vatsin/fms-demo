import { useMemo, useState } from 'react'
import { useStore } from '../../store'
import { SCENARIOS, type DemoResult } from '../../domain/scenarios'
import { COVERAGE, MODULE_GROUPS, REQUIREMENTS, STATUS_LABEL, countByStatus, coverageOf, moduleGroup, type CovStatus } from '../../domain/coverage'
import { buildMatrixWorkbook, matrixRows, screenLabel } from '../../domain/matrix'
import { XLSX_MIME, download } from '../../lib/export'
import { Badge, Card, DataTable, PageHeader, Ribbon } from '../components/ui'
import { go } from '../router'

const RESULT_LABEL: Record<DemoResult, string> = { not_run: 'Not run', pass: 'Pass', fail: 'Fail' }
const RESULT_TONE: Record<DemoResult, 'gray' | 'green' | 'red'> = { not_run: 'gray', pass: 'green', fail: 'red' }
export const STATUS_TONE: Record<CovStatus, 'green' | 'amber' | 'purple' | 'gray'> = { demonstrated: 'green', partial: 'amber', mock: 'purple', none: 'gray' }

/** Scenarios whose build phase has shipped: every one of the 20 as of phase (e). */
const phaseLabel = (p: string) => `Phase (${p}): built`

export function DemoPage() {
  const results = useStore(s => s.demoResults), { setDemoResult, resetDemoResults, setRole } = useStore.getState()
  const n = (r: DemoResult) => SCENARIOS.filter(s => (results[s.id] ?? 'not_run') === r).length
  const jump = (route: string, role: Parameters<typeof setRole>[0]) => { setRole(role); go(route) }
  return (
    <div>
      <PageHeader title="Demo Mode" subtitle="The 20 scenarios SFPL will score, with their pass criteria verbatim from the workbook." reqs="Demo & UAT Checklist"
        actions={<button className="btn-secondary" data-testid="demo-reset" onClick={() => resetDemoResults()}>Reset results</button>} />
      <Ribbon real="scenario text and pass criteria are copied verbatim from the workbook's Demo & UAT Checklist; Pass / Fail marks are yours and are kept in memory only (cleared on reload or Reset)" mocked="each scenario's simulated parts are listed under Simulated; nothing here is a claim about production systems" />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3" data-testid="demo-summary">
        <Summary label="Demo scenarios passed" id="sum-pass" value={n('pass')} tone="text-emerald-700" />
        <Summary label="Demo scenarios failed" id="sum-fail" value={n('fail')} tone="text-red-700" />
        <Summary label="Not run" id="sum-notrun" value={n('not_run')} tone="text-slate-600" />
        <Summary label="Total scenarios" id="sum-total" value={SCENARIOS.length} tone="text-slate-900" />
      </div>
      <Card><DataTable testid="scenario-list" rows={SCENARIOS} pageSize={25}
        cols={[
          { key: 'id', header: 'Scenario', className: 'whitespace-nowrap', render: s => <b className="font-mono">{s.id}</b> },
          { key: 't', header: 'Demonstration / UAT scenario', render: s => <span data-testid={`scn-${s.id}`}>{s.scenario}</span> },
          { key: 'c', header: 'Expected evidence / pass criteria', render: s => <span data-testid={`crit-${s.id}`}>{s.criteria}</span> },
          { key: 'tag', header: 'Real vs simulated', render: s => (
            <div className="space-y-1 min-w-[170px]" data-testid={`tag-${s.id}`}>
              <div><Badge tone="green">Real logic</Badge> <span className="text-[11px] text-slate-600">{s.real.join('; ')}</span></div>
              <div><Badge tone="amber">Simulated</Badge> <span className="text-[11px] text-slate-600">{s.simulated.join('; ')}</span></div>
            </div>) },
          { key: 'p', header: 'Built in', render: s => <Badge tone="green">{phaseLabel(s.phase)}</Badge> },
          { key: 'r', header: 'Result', render: s => {
            const r = results[s.id] ?? 'not_run'
            return (<div className="flex flex-col gap-1">
              <select className="input w-28" value={r} onChange={e => setDemoResult(s.id, e.target.value as DemoResult)} data-testid={`res-${s.id}`} aria-label={`Result for ${s.id}`}>
                {(['not_run', 'pass', 'fail'] as DemoResult[]).map(x => <option key={x} value={x}>{RESULT_LABEL[x]}</option>)}</select>
              <Badge tone={RESULT_TONE[r]}>{RESULT_LABEL[r]}</Badge></div>)
          } },
          { key: 'g', header: '', render: s => <button className="btn-secondary btn-sm whitespace-nowrap" data-testid={`go-${s.id}`} onClick={() => jump(s.route, s.role)}>Go to screen<span className="block text-[10px] text-slate-500 font-normal">as {s.role}</span></button> },
        ]} /></Card>
    </div>
  )
}

function Summary({ label, id, value, tone }: { label: string; id: string; value: number; tone: string }) {
  return <div className="card p-3"><div className="text-[11px] uppercase tracking-wide text-slate-500">{label}</div><div className={`text-2xl font-semibold ${tone}`} data-testid={id}>{value}</div></div>
}

export function CoveragePage() {
  const results = useStore(s => s.demoResults), notify = useStore.getState().notify
  const [mod, setMod] = useState(''), [st, setSt] = useState<'' | CovStatus>('')
  const all = useMemo(() => countByStatus(), [])
  const rows = useMemo(() => REQUIREMENTS.filter(r => (!mod || moduleGroup(r.id) === mod) && (!st || coverageOf(r.id).status === st)), [mod, st])
  const shown = useMemo(() => countByStatus(rows.map(r => r.id)), [rows])
  const exportMatrix = () => {
    try { download('SFPL_TMS_Vendor_Evaluation_Matrix_prefilled.xlsx', buildMatrixWorkbook(results), XLSX_MIME); notify('success', `Exported ${REQUIREMENTS.length} requirement rows. Cost, effort, dependency and delivery columns are blank for your team.`) }
    catch (e) { notify('error', `Export failed: ${e instanceof Error ? e.message : String(e)}`) }
  }
  const mitigation = matrixRows().filter(r => r.mitigation).length
  return (
    <div>
      <PageHeader title="Requirement Coverage" subtitle="Every workbook requirement, how far the demo shows it, where, and what is simulated or limited." reqs={`${REQUIREMENTS.length} requirements`}
        actions={<button className="btn-primary" data-testid="matrix-export" onClick={exportMatrix}>Export Vendor Evaluation Matrix (.xlsx)</button>} />
      <Ribbon real="status is assigned per requirement from what the demo actually does; a unit test fails if any of the 127 IDs has no entry" mocked="Mock-only means shown as a simulated feed or catalogue entry. The Capability Status in the export is a suggestion for the vendor to confirm. Costs, effort, dependencies and delivery dates are left blank" />
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-3" data-testid="cov-summary">
        {(Object.keys(STATUS_LABEL) as CovStatus[]).map(k => (
          <div key={k} className="card p-3"><Badge tone={STATUS_TONE[k]}>{STATUS_LABEL[k]}</Badge>
            <div className="text-2xl font-semibold mt-1" data-testid={`cov-count-${k}`}>{all[k]}</div>
            {(mod || st) && <div className="text-[11px] text-slate-500">{shown[k]} in current filter</div>}</div>))}
        <div className="card p-3"><div className="text-[11px] uppercase tracking-wide text-slate-500">Total requirements</div><div className="text-2xl font-semibold" data-testid="cov-total">{REQUIREMENTS.length}</div>
          <div className="text-[11px] text-slate-500" data-testid="cov-mitigation">{mitigation} rows need mitigation details</div></div>
      </div>
      <div className="flex flex-wrap gap-2 items-center mb-2 text-sm">
        <label className="flex items-center gap-1.5">Module <select className="input w-auto" value={mod} onChange={e => setMod(e.target.value)} data-testid="cov-module"><option value="">All modules</option>{MODULE_GROUPS.map(m => <option key={m}>{m}</option>)}</select></label>
        <label className="flex items-center gap-1.5">Status <select className="input w-auto" value={st} onChange={e => setSt(e.target.value as '' | CovStatus)} data-testid="cov-status"><option value="">All statuses</option>{(Object.keys(STATUS_LABEL) as CovStatus[]).map(k => <option key={k} value={k}>{STATUS_LABEL[k]}</option>)}</select></label>
        <span className="text-xs text-slate-500" data-testid="cov-showing">Showing {rows.length} of {REQUIREMENTS.length}</span>
        {(mod || st) && <button className="text-xs text-brand-700 hover:underline" onClick={() => { setMod(''); setSt('') }}>Clear filters</button>}
      </div>
      <Card><DataTable testid="cov-table" rows={rows} pageSize={30} empty="No requirements match these filters." searchText={r => `${r.id} ${r.module} ${r.text} ${coverageOf(r.id).note}`}
        cols={[
          { key: 'id', header: 'ID', className: 'whitespace-nowrap', sort: r => r.id, render: r => <b className="font-mono text-xs" data-testid="cov-id">{r.id}</b> },
          { key: 'm', header: 'Requirement', render: r => <div className="min-w-[200px]"><div className="font-medium text-xs">{r.module}</div><div className="text-[11px] text-slate-500 line-clamp-2" title={r.text}>{r.text}</div><div className="text-[10px] text-slate-400">{moduleGroup(r.id)} · {r.priority}</div></div> },
          { key: 's', header: 'Status', sort: r => coverageOf(r.id).status, render: r => { const c = coverageOf(r.id); return <Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge> } },
          { key: 'w', header: 'Shown in', render: r => { const c = coverageOf(r.id); return (
            <div className="text-xs space-y-0.5">{c.scenarios.length ? <div className="font-mono text-[11px]">{c.scenarios.join(', ')}</div> : <div className="text-slate-400">no scenario</div>}
              {c.screen ? (c.screen.startsWith('/') ? <button className="text-brand-700 hover:underline" onClick={() => go(c.screen)}>{screenLabel(c.screen)}</button> : <span>{c.screen}</span>) : <span className="text-slate-400">not shown</span>}</div>) } },
          { key: 'n', header: 'What is simulated or limited', render: r => <span className="text-xs text-slate-700">{coverageOf(r.id).note}</span> },
        ]} /></Card>
      <div className="text-[11px] text-slate-500 mt-2" data-testid="cov-entries">{Object.keys(COVERAGE).length} coverage entries for {REQUIREMENTS.length} requirements.</div>
    </div>
  )
}
