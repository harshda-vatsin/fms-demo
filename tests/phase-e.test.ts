import { describe, expect, it } from 'vitest'
import WB from '../src/domain/workbook.json'
import { COVERAGE, REQUIREMENTS, countByStatus, coverageOf, moduleGroup, MODULE_GROUPS } from '../src/domain/coverage'
import { SCENARIOS } from '../src/domain/scenarios'
import { buildMatrixWorkbook, matrixRows, suggestedCapability } from '../src/domain/matrix'

// Phase (e): coverage map completeness, Demo Mode text fidelity, and the Vendor Evaluation Matrix content rules.
const ALLOWED = 'Standard Product,Configuration,Custom Development,Third-Party Integration,Partially Supported,Not Supported,To Be Confirmed'.split(',')

describe('requirement coverage map', () => {
  it('has all 127 workbook requirement IDs, none missing and none extra', () => {
    const wbIds = (WB.matrix.rows as string[][]).map(r => r[0])
    expect(wbIds).toHaveLength(127)
    expect(new Set(wbIds).size).toBe(127)
    expect(REQUIREMENTS.map(r => r.id)).toEqual(wbIds)
    expect(Object.keys(COVERAGE).sort()).toEqual([...wbIds].sort())
  })
  it('every entry has a valid status and an honest note; scenario links resolve', () => {
    for (const r of REQUIREMENTS) {
      const c = coverageOf(r.id)
      expect(['demonstrated', 'partial', 'mock', 'none'], r.id).toContain(c.status)
      expect(c.note.length, r.id).toBeGreaterThan(15)
      if (c.status === 'none') expect(c.scenarios, r.id).toEqual([])
      if (c.status !== 'none') expect(c.screen, r.id).not.toBe('')
      c.scenarios.forEach(s => expect(SCENARIOS.some(x => x.id === s), `${r.id} -> ${s}`).toBe(true))
    }
  })
  it('every module group is used and the counts add up to 127', () => {
    const used = new Set(REQUIREMENTS.map(r => moduleGroup(r.id)))
    expect([...used].sort()).toEqual([...MODULE_GROUPS].sort())
    const n = countByStatus()
    expect(n.demonstrated + n.partial + n.mock + n.none).toBe(127)
  })
  it('keeps the partial list from earlier phases partial', () => {
    for (const id of ['AI-002', 'AI-004', 'AI-006', 'TRP-019', 'ERP-003']) expect(coverageOf(id).status, id).toBe('partial')
    for (const id of ['TEX-005', 'TEX-006', 'TEX-008', 'TEX-009']) expect(coverageOf(id).status, id).toBe('demonstrated')
  })
})

describe('Demo Mode text', () => {
  it('scenario text and pass criteria match the workbook checklist verbatim for all 20', () => {
    const cells = Object.fromEntries((WB.checklist.cells as [string, string, string][]).map(c => [c[0], c[1]]))
    expect(SCENARIOS).toHaveLength(20)
    SCENARIOS.forEach((s, i) => {
      expect(cells[`A${i + 2}`]).toBe(s.id); expect(cells[`B${i + 2}`]).toBe(s.scenario); expect(cells[`C${i + 2}`]).toBe(s.criteria)
      expect(s.real.length, s.id).toBeGreaterThan(0); expect(s.simulated.length, s.id).toBeGreaterThan(0)
    })
  })
})

describe('Vendor Evaluation Matrix content', () => {
  const rows = matrixRows()
  it('has a row and a valid capability status for every requirement', () => {
    expect(rows).toHaveLength(127)
    rows.forEach(r => { expect(ALLOWED, r.id).toContain(r.capability); expect(r.approach, r.id).not.toBe(''); expect(r.evidence, r.id).not.toBe(''); expect(r.remarks, r.id).not.toBe('') })
  })
  it('suggests Partially Supported only for Partial rows and never suggests Not Supported', () => {
    rows.forEach(r => { expect(r.capability === 'Partially Supported', r.id).toBe(r.status === 'partial'); expect(r.capability).not.toBe('Not Supported') })
    expect(suggestedCapability('AI-001')).toBe('To Be Confirmed')
    expect(suggestedCapability('INT-ERP_ORACLE')).toBe('Third-Party Integration')
  })
  it('flags exactly the Partially/Not Supported rows as needing mitigation', () => {
    rows.forEach(r => { expect(r.mitigation, r.id).toBe(r.capability === 'Partially Supported' || r.capability === 'Not Supported'); expect(r.remarks.includes('NEEDS MITIGATION'), r.id).toBe(r.mitigation) })
  })
  it('builds a real zip (xlsx); the openpyxl read-back runs in the Playwright export test', () => {
    const bytes = buildMatrixWorkbook({ 'DEMO-01': 'pass', 'DEMO-02': 'fail' })
    expect(String.fromCharCode(bytes[0], bytes[1])).toBe('PK')
  })
})
