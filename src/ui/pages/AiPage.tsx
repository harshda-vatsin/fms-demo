import { useEffect, useState } from 'react'
import { act, useScopedDb, useStore } from '../../store'
import { can } from '../../domain/permissions'
import { AI_LABEL, GOVERNANCE, LOW_CONFIDENCE, OCR_FIELDS, ruleLabel } from '../../domain/ai'
import { fmtDateTime, fmtINR } from '../../lib/clock'
import { Badge, Card, DataTable, PageHeader, Ribbon, Status, Tabs } from '../components/ui'
import { go } from '../router'

export function AiPage() {
  const user = useStore(s => s.user), enabled = useStore(s => s.settings.aiEnabled)
  const [tab, setTab] = useState(enabled ? 'flags' : 'gov')
  useEffect(() => { if (!enabled && tab !== 'gov') setTab('gov') }, [enabled, tab])
  return (
    <div>
      <PageHeader title="AI Assist" subtitle="Expense anomaly flagging and fuel-bill OCR, always with human review." reqs="AI-002 · AI-004 · AI-006"
        actions={<span className="text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-300 rounded-md px-2.5 py-1" data-testid="ai-label">{AI_LABEL}</span>} />
      <Ribbon real="explainable rule scoring over live expense data; mandatory human override note; mandatory OCR validation gate; global disable switch" mocked="no machine-learning model exists: anomaly rules are hand-written and the OCR result is canned sample data. Nothing is auto-approved or auto-posted" />
      {!enabled && <div className="mb-3 text-sm bg-red-50 border border-red-200 text-red-700 rounded-md px-3 py-2" data-testid="ai-disabled-banner">AI features are switched OFF by the administrator. Anomaly flagging and OCR are unavailable everywhere. Existing expenses are untouched.</div>}
      <Tabs value={tab} onChange={setTab} tabs={[...(enabled ? [{ id: 'flags', label: 'Anomaly flags' }, { id: 'ocr', label: 'Bill OCR' }] : []), { id: 'gov', label: 'AI governance' }]} />
      {enabled && tab === 'flags' && <Flags mayEnter={can(user.role, 'expense.enter')} />}
      {enabled && tab === 'ocr' && <Ocr />}
      {tab === 'gov' && <Governance />}
    </div>
  )
}

function Flags({ mayEnter }: { mayEnter: boolean }) {
  const db = useScopedDb(), S = useStore.getState()
  const [sel, setSel] = useState<string | null>(null), [note, setNote] = useState('')
  const [all, setAll] = useState(false)
  const minorN = db.aiFlags.filter(x => x.minor).length
  const flags = [...db.aiFlags].filter(x => all || !x.minor).sort((a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || b.score - a.score)
  const f = db.aiFlags.find(x => x.id === sel)
  const ex = (id: string) => db.expenses.find(e => e.id === id)
  const fe = f && ex(f.expenseId)
  return (
    <div className="space-y-4">
      <Card><div className="p-3 flex flex-wrap items-center gap-2 text-sm">
        <button className="btn-primary" data-testid="ai-scan" onClick={() => act(() => S.aiScan())}>Run anomaly scan</button>
        {mayEnter && <button className="btn-secondary" data-testid="ai-samples" onClick={() => act(() => S.loadAnomalySamples())}>Load sample anomalous expenses</button>}
        <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} data-testid="ai-show-all" />Show all flags{minorN ? ` (+${minorN} minor)` : ''}</label>
        <span className="text-xs text-slate-500">Rules: duplicate · amount vs history · litres vs assumed tank capacity · date outside trip window · odometer outside trip KM range (no map or route geometry is used).</span>
      </div></Card>
      <Card title={`Flags (${flags.filter(x => x.status === 'open').length} shown open)`}>
        <DataTable testid="ai-flags" rows={flags} empty={db.aiFlags.length ? 'No clear flags. Tick "Show all flags" for the minor ones.' : 'No flags yet. Run a scan.'} pageSize={100} onRow={x => { setSel(x.id); setNote('') }}
          cols={[
            { key: 'e', header: 'Expense', render: x => <b className="font-mono text-xs">{ex(x.expenseId)?.expNo}</b> },
            { key: 'h', header: 'Head', render: x => ex(x.expenseId)?.head },
            { key: 'a', header: 'Amount', className: 'text-right', render: x => fmtINR(ex(x.expenseId)?.amount ?? 0) },
            { key: 'sc', header: 'Score', render: x => <Badge tone={x.score >= 0.75 ? 'red' : 'amber'}>{x.score.toFixed(2)}</Badge> },
            { key: 'r', header: 'Rules', render: x => <span className="flex gap-1 flex-wrap">{x.rules.map(r => <Badge key={r} tone="purple">{ruleLabel(r)}</Badge>)}</span> },
            { key: 'why', header: 'Reason', render: x => <span className="text-xs">{x.reasons[0]}</span> },
            { key: 's', header: 'Review', render: x => <Status value={x.status === 'open' ? 'pending' : x.status === 'confirmed' ? 'approved' : 'returned'} label={x.status} /> },
          ]} /></Card>
      {f && fe && (
        <Card title={`${fe.expNo} · ${fe.head}`} right={<Badge tone="gray">score {f.score.toFixed(2)}</Badge>}>
          <div className="p-4 grid lg:grid-cols-3 gap-4 text-sm" data-testid="ai-flag-detail">
            <div><div className="label">Why it was flagged</div>
              <ul className="list-disc ml-4 space-y-1" data-testid="ai-reasons">{f.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul></div>
            <div><div className="label">Source data used</div>
              <dl className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-xs" data-testid="ai-source-data">{Object.entries(f.sourceData).map(([k, v]) => <div key={k} className="contents"><dt className="text-slate-500">{k}</dt><dd className="font-medium">{String(v)}</dd></div>)}</dl>
              <div className="label mt-2">Source records</div>
              <ul className="text-xs space-y-0.5" data-testid="ai-sources">{f.sources.map((s, i) => { const o = db.expenses.find(e => e.expNo === s.ref); return <li key={i}>{s.label}: <b className="font-mono">{s.ref}</b>{o && <> · {o.head} · {fmtINR(o.amount)} · {fmtDateTime(o.dateTime)}</>}</li> })}</ul>
              <button className="text-xs text-brand-700 hover:underline mt-1" onClick={() => go('/expenses')}>Open the Expenses register</button></div>
            <div className="space-y-2">
              <div className="label">Expense state (the AI never changes it)</div>
              <div className="text-xs" data-testid="ai-expense-state"><Status value={fe.status} /> <Status value={fe.erpStatus} label={`ERP ${fe.erpStatus.replace('_', ' ')}`} /> · version {fe.version}</div>
              {f.status === 'open' ? (<>
                <textarea className="input" rows={2} placeholder="Review note (mandatory)" value={note} onChange={e => setNote(e.target.value)} data-testid="ai-note" />
                <div className="flex gap-2"><button className="btn-primary" data-testid="ai-confirm" onClick={() => act(() => S.aiReview(f.id, 'confirmed', note))}>Confirm flag</button><button className="btn-secondary" data-testid="ai-override" onClick={() => act(() => S.aiReview(f.id, 'overridden', note))}>Override (not an anomaly)</button></div>
                <div className="text-[11px] text-slate-500">Confirming or overriding records your decision and note only. Approval, verification and ERP posting stay with the normal workflow.</div></>)
                : <div className="text-xs" data-testid="ai-reviewed">{f.status === 'overridden' ? 'Overridden' : 'Confirmed'} by <b>{f.reviewedBy}</b> · {fmtDateTime(f.reviewedAt)}<div className="mt-0.5">“{f.reviewNote}”</div></div>}
            </div>
          </div>
        </Card>)}
    </div>
  )
}

function Ocr() {
  const db = useScopedDb(), user = useStore(s => s.user), S = useStore.getState()
  const [sel, setSel] = useState<string | null>(null)
  const doc = db.ocrDocs.find(d => d.id === sel) ?? db.ocrDocs[0]
  const [vals, setVals] = useState<Record<string, string>>({}), [checked, setChecked] = useState<string[]>([])
  useEffect(() => { if (doc) { setVals({ ...(doc.validated ?? doc.extracted) }); setChecked(doc.checkedLow ?? []) } }, [doc?.id, doc?.status]) // eslint-disable-line react-hooks/exhaustive-deps
  const mayValidate = can(user.role, 'expense.verify'), mayEnter = can(user.role, 'expense.enter')
  return (
    <div className="space-y-4">
      <Card><div className="p-3 flex flex-wrap items-center gap-2 text-sm">
        {mayEnter ? <button className="btn-primary" data-testid="ocr-upload" onClick={() => { const d = act(() => S.ocrUpload()); if (d) setSel(d.id) }}>Upload sample fuel bill</button> : <span className="text-slate-500">Your role cannot upload bills.</span>}
        <span className="text-xs text-slate-500">The “OCR” result is canned sample output. No OCR engine runs. Documents: {db.ocrDocs.length}</span>
        {db.ocrDocs.length > 1 && <select className="input w-auto" value={doc?.id} onChange={e => setSel(e.target.value)} data-testid="ocr-pick">{db.ocrDocs.map(d => <option key={d.id} value={d.id}>{d.fileName} · {d.status}</option>)}</select>}
      </div></Card>
      {!doc ? <Card><div className="p-6 text-sm text-slate-500">No documents yet. Upload the sample fuel bill.</div></Card> : (
        <div className="grid lg:grid-cols-2 gap-4">
          <Card title="Original document (retained)" right={<Badge tone="blue">{doc.fileName}</Badge>}>
            <div className="p-4" data-testid="ocr-original">
              <pre className="bg-amber-50 border border-amber-200 rounded p-3 text-xs leading-5 font-mono whitespace-pre-wrap shadow-inner" data-testid="ocr-original-text">{doc.originalLines.join('\n')}</pre>
              <div className="text-[11px] text-slate-500 mt-2">Simulated scan of the original. It stays viewable after validation and after the expense is created. Uploaded {fmtDateTime(doc.uploadedAt)}.</div>
            </div>
          </Card>
          <Card title="Extracted fields" right={<span data-testid="ocr-status"><Status value={doc.status === 'extracted' ? 'pending' : doc.status === 'validated' ? 'verified' : 'posted'} label={doc.status} /></span>}>
            <div className="p-4 space-y-2 text-sm" data-testid="ocr-form">
              {OCR_FIELDS.map(f => {
                const conf = doc.confidence[f.key] ?? 1, low = conf < LOW_CONFIDENCE, locked = doc.status === 'posted'
                return (
                  <div key={f.key} className={`grid grid-cols-[130px_1fr_auto] items-center gap-2 ${low ? 'bg-red-50 -mx-2 px-2 py-1 rounded' : ''}`} data-testid={`ocr-row-${f.key}`}>
                    <label className="label m-0" htmlFor={`ocr-f-${f.key}`}>{f.label}</label>
                    <input id={`ocr-f-${f.key}`} className={`input ${low ? 'border-red-400' : ''}`} value={vals[f.key] ?? ''} disabled={locked} onChange={e => setVals({ ...vals, [f.key]: e.target.value })} data-testid={`ocr-f-${f.key}`} />
                    <span className="flex items-center gap-1.5"><Badge tone={low ? 'red' : 'green'}><span data-testid={`ocr-conf-${f.key}`}>{Math.round(conf * 100)}%</span></Badge>
                      {low && !locked && <label className="text-[11px] flex items-center gap-1"><input type="checkbox" checked={checked.includes(f.key)} onChange={e => setChecked(e.target.checked ? [...checked, f.key] : checked.filter(k => k !== f.key))} data-testid={`ocr-chk-${f.key}`} />checked</label>}</span>
                    {low && <div className="col-span-3 text-[11px] text-red-700" data-testid={`ocr-low-${f.key}`}>Low confidence: compare with the original document and correct it.</div>}
                  </div>)
              })}
              {doc.status !== 'posted' ? (
                <div className="pt-2 space-y-2 border-t border-slate-100">
                  <div className="text-xs" data-testid="ocr-gate">{doc.status === 'validated' ? <span className="text-emerald-700">Validated by {doc.validatedBy}. An authorised user can now create the expense.</span> : <span className="text-red-700">Posting is blocked until an authorised user validates these fields.</span>}</div>
                  <div className="flex gap-2">
                    <button className="btn-primary" data-testid="ocr-validate" disabled={!mayValidate} onClick={() => act(() => S.ocrValidate(doc.id, vals, checked))}>Validate fields</button>
                    <button className="btn-secondary" data-testid="ocr-confirm" onClick={() => act(() => S.ocrConfirm(doc.id))}>Confirm &amp; create expense</button>
                  </div>
                  {!mayValidate && <div className="text-[11px] text-amber-700">Only Accounts / Admin can validate and confirm. You are signed in as {user.role}.</div>}
                  <div className="text-[11px] text-slate-500">Creating the expense is not ERP posting: the expense still needs verification, approval and posting like any other.</div>
                </div>)
                : <div className="pt-2 text-xs border-t border-slate-100" data-testid="ocr-posted">Expense <b className="font-mono">{db.expenses.find(e => e.id === doc.expenseId)?.expNo}</b> created by {doc.postedBy} on {fmtDateTime(doc.postedAt)} from the validated values. Original retained. <button className="text-brand-700 hover:underline" onClick={() => go('/expenses')}>Open Expenses</button></div>}
            </div>
          </Card>
        </div>)}
    </div>
  )
}

function Governance() {
  const user = useStore(s => s.user), enabled = useStore(s => s.settings.aiEnabled), S = useStore.getState()
  const mayToggle = can(user.role, 'settings.admin')
  return (
    <div className="space-y-4" data-testid="ai-governance">
      <Card title="Global switch">
        <div className="p-4 flex flex-wrap items-center gap-3 text-sm">
          <Badge tone={enabled ? 'green' : 'red'}><span data-testid="ai-state">{enabled ? 'AI features ON' : 'AI features OFF'}</span></Badge>
          {mayToggle ? <button className={enabled ? 'btn-danger' : 'btn-primary'} data-testid="ai-toggle" onClick={() => act(() => S.setAiEnabled(!enabled))}>{enabled ? 'Disable all AI features' : 'Enable AI features'}</button> : <span className="text-slate-500" data-testid="ai-toggle-denied">Only the System Admin can change this switch.</span>}
          <span className="text-xs text-slate-500">Off hides the anomaly and OCR screens and makes every AI action refuse to run. Changes are audited.</span>
        </div>
      </Card>
      <Card title="Governance statement (AI-006)">
        <div className="px-4 pt-3 text-xs text-amber-800" data-testid="gov-note"><b>Placeholders:</b> everything under “Production (to be confirmed)” is a proposal to be confirmed with SFPL and the chosen vendor. It is not a claim about any real provider, model, region or price.</div>
        <div className="overflow-x-auto"><table className="w-full text-sm" data-testid="gov-table"><thead><tr><th className="th">Item</th><th className="th">This demo (actual)</th><th className="th">Production (to be confirmed)</th></tr></thead>
          <tbody>{GOVERNANCE.map(g => (
            <tr key={g.key} data-testid={`gov-${g.key}`}><td className="td font-semibold whitespace-nowrap">{g.label}</td><td className="td">{g.demo}</td>
              <td className="td"><span className="text-slate-700">{g.production}</span>{g.production.includes('PLACEHOLDER') && <div className="mt-1"><Badge tone="amber">Placeholder, to be confirmed</Badge></div>}</td></tr>))}</tbody></table></div>
      </Card>
    </div>
  )
}
