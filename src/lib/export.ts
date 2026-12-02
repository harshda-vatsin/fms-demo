// Real file export with no dependencies: a minimal .xlsx (stored ZIP of SpreadsheetML) and a minimal PDF.
// Both are generated in the browser, so they work from file:// with the network blocked.

export interface ExportCol { key: string; header: string; num?: boolean }
export type ExportRow = Record<string, string | number | undefined>

const enc = new TextEncoder()
const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
// eslint-disable-next-line no-control-regex
const stripCtl = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')

// ---------- CRC32 + stored ZIP ----------
const CRC = (() => { const t: number[] = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } return t })()
export const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }

export function zipStore(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const parts: Uint8Array[] = [], central: Uint8Array[] = []
  let offset = 0
  const u16 = (v: number) => [v & 255, (v >>> 8) & 255], u32 = (v: number) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length
    const local = new Uint8Array([...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(size), ...u32(size), ...u16(name.length), ...u16(0), ...name])
    central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(size), ...u32(size), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...name]))
    parts.push(local, f.data); offset += local.length + size
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0)
  const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(offset), ...u16(0)])
  const all = [...parts, ...central, end], out = new Uint8Array(all.reduce((s, p) => s + p.length, 0))
  let o = 0; for (const p of all) { out.set(p, o); o += p.length }
  return out
}

const colName = (i: number) => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s }

/** One-sheet workbook. A title row, the header row, the data rows, then an optional bold totals row. */
export function toXlsx(sheet: string, title: string, cols: ExportCol[], rows: ExportRow[], totals?: ExportRow): Uint8Array {
  const cell = (r: number, c: number, v: string | number | undefined, style = 0) => {
    const ref = `${colName(c)}${r}`, s = style ? ` s="${style}"` : ''
    if (v === undefined || v === '') return `<c r="${ref}"${s}/>`
    return typeof v === 'number' ? `<c r="${ref}"${s}><v>${v}</v></c>` : `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xmlEsc(stripCtl(String(v)))}</t></is></c>`
  }
  const sheetRows: string[] = [`<row r="1">${cell(1, 0, title, 1)}</row>`, `<row r="3">${cols.map((c, i) => cell(3, i, c.header, 1)).join('')}</row>`]
  rows.forEach((row, ri) => sheetRows.push(`<row r="${ri + 4}">${cols.map((c, i) => cell(ri + 4, i, row[c.key])).join('')}</row>`))
  if (totals) sheetRows.push(`<row r="${rows.length + 5}">${cols.map((c, i) => cell(rows.length + 5, i, totals[c.key], 1)).join('')}</row>`)
  const f = (name: string, body: string) => ({ name, data: enc.encode(body) })
  return zipStore([
    f('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'),
    f('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
    f('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xmlEsc(sheet.slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    f('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'),
    f('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>'),
    f('xl/worksheets/sheet1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows.join('')}</sheetData></worksheet>`),
  ])
}

// ---------- PDF ----------
// eslint-disable-next-line no-control-regex
const pdfText = (s: string) => stripCtl(String(s)).replace(/₹/g, 'Rs.').replace(/[^\x20-\x7e]/g, '?').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')

/** Landscape A4 table report with Helvetica text, paginated. */
export function toPdf(title: string, subtitle: string, cols: ExportCol[], rows: ExportRow[], totals?: ExportRow): Uint8Array {
  const W = 842, H = 595, M = 28, lineH = 13, perPage = Math.floor((H - 2 * M - 60) / lineH)
  const colW = (W - 2 * M) / cols.length
  const fit = (s: string, size = 7) => { const max = Math.max(3, Math.floor(colW / (size * 0.52)) - 1); return s.length > max ? `${s.slice(0, max - 1)}~` : s }
  const lines = [...rows.map(r => ({ r, bold: false })), ...(totals ? [{ r: totals, bold: true }] : [])]
  const pages: string[] = []
  const nPages = Math.max(1, Math.ceil(lines.length / perPage))
  for (let p = 0; p < nPages; p++) {
    const out: string[] = []
    out.push(`BT /F2 13 Tf ${M} ${H - M - 4} Td (${pdfText(title)}) Tj ET`)
    out.push(`BT /F1 8 Tf ${M} ${H - M - 18} Td (${pdfText(subtitle)}  -  page ${p + 1} of ${nPages}) Tj ET`)
    let y = H - M - 40
    const row = (vals: string[], bold: boolean) => {
      vals.forEach((v, i) => { const t = fit(v), x = M + i * colW + (cols[i].num ? colW - 4 - t.length * 3.6 : 0); out.push(`BT /${bold ? 'F2' : 'F1'} 7 Tf ${Math.max(M, x).toFixed(1)} ${y} Td (${pdfText(t)}) Tj ET`) })
      y -= lineH
    }
    row(cols.map(c => c.header), true)
    out.push(`${M} ${y + lineH - 3} m ${W - M} ${y + lineH - 3} l S`)
    lines.slice(p * perPage, (p + 1) * perPage).forEach(l => row(cols.map(c => String(l.r[c.key] ?? '')), l.bold))
    pages.push(out.join('\n'))
  }
  const objs: string[] = []
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>'
  objs[2] = `<< /Type /Pages /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'
  pages.forEach((c, i) => {
    objs[5 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`
    objs[6 + i * 2] = `<< /Length ${c.length} >>\nstream\n${c}\nendstream`
  })
  let pdf = '%PDF-1.4\n'
  const offs: number[] = []
  for (let i = 1; i < objs.length; i++) { offs[i] = pdf.length; pdf += `${i} 0 obj\n${objs[i]}\nendobj\n` }
  const xref = pdf.length
  pdf += `xref\n0 ${objs.length}\n0000000000 65535 f \n${offs.slice(1).map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return enc.encode(pdf)
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
export function download(name: string, data: Uint8Array, mime: string) {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type: mime }))
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
