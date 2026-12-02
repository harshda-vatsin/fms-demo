// Vendor Evaluation Matrix export (phase e). Rebuilds the four sheets of the SFPL workbook ("Vendor Evaluation Matrix", "Instructions",
// "Demo & UAT Checklist", "Evaluation Summary") with the same columns, dropdowns and formulas, prefilled only with what the demo supports.
// Costs, effort, dependencies and target delivery are deliberately left blank for the vendor team. No numbers are invented.
import WB from './workbook.json'
import { COVERAGE, REQUIREMENTS, STATUS_LABEL, coverageOf, moduleGroup, type CovStatus } from './coverage'
import { NAV } from './permissions'
import { SCENARIOS, type DemoResult } from './scenarios'
import { toWorkbook, type BookCell, type BookSheet, type CellStyle } from '../lib/xlsxBook'

export const NEEDS_MITIGATION = 'NEEDS MITIGATION: mitigation, commercial impact and target date to be entered by the vendor.'

/** Suggested Capability Status from the demo coverage status. A suggestion only: the vendor confirms every row. "Not Supported" is never suggested automatically. */
export function suggestedCapability(id: string): string {
  const req = REQUIREMENTS.find(r => r.id === id)
  const st: CovStatus = coverageOf(id).status
  if (st === 'demonstrated') return 'Standard Product'
  if (st === 'partial') return 'Partially Supported'
  if (st === 'mock' && (req?.type === 'Integration' || id === 'ERP-001')) return 'Third-Party Integration'
  return 'To Be Confirmed'
}
export const needsMitigation = (capability: string) => capability === 'Partially Supported' || capability === 'Not Supported'

export const screenLabel = (screen: string) => {
  if (!screen) return ''
  const base = '/' + screen.split('/').filter(Boolean)[0]
  return NAV.find(n => n.route === base)?.label ?? screen
}

export interface MatrixRow { id: string; capability: string; approach: string; remarks: string; evidence: string; mitigation: boolean; status: CovStatus }
export function matrixRows(): MatrixRow[] {
  return REQUIREMENTS.map(r => {
    const cov = coverageOf(r.id), capability = suggestedCapability(r.id), label = screenLabel(cov.screen)
    const approach = cov.status === 'none' ? 'Not built in the demo.'
      : cov.status === 'mock' ? `Simulated in the demo (${label || 'screen'}); no real implementation shown.`
        : `${moduleGroup(r.id)}: demo screen "${label}". Production approach to be confirmed by the vendor.`
    const evidence = cov.scenarios.length ? `${cov.scenarios.join(', ')} · screen: ${label || cov.screen}` : cov.screen ? `Screen: ${label || cov.screen} (no DEMO scenario)` : 'Not demonstrated'
    const mitigation = needsMitigation(capability)
    const remarks = `[Demo coverage: ${STATUS_LABEL[cov.status]}; capability is a suggestion for the vendor to confirm] ${cov.note}${mitigation ? ` ${NEEDS_MITIGATION}` : ''}`
    return { id: r.id, capability, approach, remarks, evidence, mitigation, status: cov.status }
  })
}

const testFile = (id: string) => { const n = Number(id.slice(5)); return n <= 7 ? 'e2e/phase-b.spec.ts' : n <= 13 ? 'e2e/phase-c.spec.ts' : n <= 16 ? 'e2e/phase-d1.spec.ts' : 'e2e/phase-d2.spec.ts' }
export const VENDOR_RESULT: Record<DemoResult, string> = { pass: 'Pass', fail: 'Fail', not_run: 'Pending' }

interface Dump { cells: [string, string | number, string][]; widths: Record<string, number>; merges: string[]; freeze: string | null; validations: { sqref: string; list: string }[] }
const style = (s: string, ref: string): CellStyle => (ref === 'A1' && s === 'head' ? 'title' : (s as CellStyle))
const copySheet = (name: string, d: Dump): BookSheet => ({
  name, widths: d.widths, merges: d.merges, freeze: d.freeze ?? undefined, validations: d.validations,
  cells: d.cells.map(([ref, v, s]) => (typeof v === 'string' && v.startsWith('=') ? { ref, f: v, s: style(s, ref) } : { ref, v, s: style(s, ref) })),
})

export function buildMatrixWorkbook(results: Record<string, DemoResult>): Uint8Array {
  const m = WB.matrix, rows = matrixRows()
  const COLS = 'ABCDEFGHIJKLMNOPQR'.split('')
  const mc: BookCell[] = m.headers.map((h, i) => ({ ref: `${COLS[i]}1`, v: h as string, s: 'head' as CellStyle }))
  REQUIREMENTS.forEach((r, i) => {
    const x = rows[i], n = i + 2, base: Record<string, string> = { A: r.id, B: r.type, C: r.module, D: r.text, E: r.priority }
    const fill: Record<string, string> = { F: x.capability, G: x.approach, M: x.remarks, N: x.evidence }
    COLS.forEach(col => {
      const own = col in base
      mc.push({ ref: `${col}${n}`, v: own ? base[col] : fill[col] ?? '', s: own ? 'row' : x.mitigation ? 'need' : 'body' })
    })
  })
  const matrix: BookSheet = {
    name: 'Vendor Evaluation Matrix', cells: mc, widths: m.widths as Record<string, number>, freeze: m.freeze ?? 'D2', filter: `A1:R${REQUIREMENTS.length + 1}`,
    validations: m.validations.map(v => (v.list ? { sqref: v.sqref, list: v.list } : { sqref: v.sqref, type: 'decimal' })), rowHeights: { 1: 42 },
  }
  const ck = WB.checklist as unknown as Dump
  const checklist = copySheet('Demo & UAT Checklist', ck)
  SCENARIOS.forEach((s, i) => {
    const n = i + 2, res = results[s.id] ?? 'not_run'
    const ev = `Demo Mode ${s.id} · screen ${screenLabel(s.route)} (${s.route}) · role ${s.role} · automated test ${testFile(s.id)}`
    const gap = `Real: ${s.real.join('; ')}. Simulated: ${s.simulated.join('; ')}.`
    checklist.cells.push({ ref: `D${n}`, v: VENDOR_RESULT[res], s: 'body' }, { ref: `E${n}`, v: ev, s: 'body' }, { ref: `F${n}`, v: gap, s: 'body' }, { ref: `G${n}`, v: '', s: 'body' })
  })
  const byName: Record<string, BookSheet> = {
    'Vendor Evaluation Matrix': matrix, Instructions: copySheet('Instructions', WB.instructions as unknown as Dump),
    'Demo & UAT Checklist': checklist, 'Evaluation Summary': copySheet('Evaluation Summary', WB.summary as unknown as Dump),
  }
  return toWorkbook(WB.order.map(n => byName[n]))
}

export const coverageIds = () => Object.keys(COVERAGE)
