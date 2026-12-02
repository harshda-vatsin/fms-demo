// Minimal multi-sheet .xlsx writer for the Vendor Evaluation Matrix export (phase e). Reuses the ZIP/CRC code in export.ts.
// Supports what the SFPL workbook needs: styled cells, formulas, merged cells, column widths, frozen panes, auto-filter and dropdown validation.
import { zipStore } from './export'

export type CellStyle = 'body' | 'head' | 'head2' | 'label' | 'warn' | 'title' | 'row' | 'need'
export interface BookCell { ref: string; v?: string | number | null; f?: string; s?: CellStyle }
export interface BookValidation { sqref: string; list?: string; type?: string }
export interface BookSheet {
  name: string; cells: BookCell[]; widths?: Record<string, number>; merges?: string[]; freeze?: string; filter?: string
  validations?: BookValidation[]; rowHeights?: Record<number, number>
}

const enc = new TextEncoder()
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
const STYLE_ID: Record<CellStyle, number> = { body: 5, head: 1, head2: 2, label: 3, warn: 4, title: 6, row: 7, need: 8 }

const colNum = (letters: string) => letters.split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0)
const splitRef = (ref: string) => { const m = ref.match(/^([A-Z]+)(\d+)$/)!; return { col: colNum(m[1]), row: Number(m[2]), letters: m[1] } }

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="6"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF1F4E79"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFC00000"/><name val="Calibri"/></font><font><b/><sz val="16"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><sz val="10"/><color rgb="FF222222"/><name val="Calibri"/></font></fonts>
<fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF17365D"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1F4E79"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF7FAFC"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFD0D7DE"/></left><right style="thin"><color rgb="FFD0D7DE"/></right><top style="thin"><color rgb="FFD0D7DE"/></top><bottom style="thin"><color rgb="FFD0D7DE"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="9"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="4" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="5" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="5" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs>
</styleSheet>`

function sheetXml(sh: BookSheet): string {
  const byRow = new Map<number, BookCell[]>()
  for (const c of sh.cells) { const { row } = splitRef(c.ref); byRow.set(row, [...(byRow.get(row) ?? []), c]) }
  const rows = [...byRow.keys()].sort((a, b) => a - b).map(r => {
    const cells = byRow.get(r)!.sort((a, b) => splitRef(a.ref).col - splitRef(b.ref).col).map(c => {
      const s = c.s ? ` s="${STYLE_ID[c.s]}"` : ''
      if (c.f) return `<c r="${c.ref}"${s}><f>${esc(c.f.replace(/^=/, ''))}</f></c>`
      if (c.v === undefined || c.v === null || c.v === '') return `<c r="${c.ref}"${s}/>`
      if (typeof c.v === 'number') return `<c r="${c.ref}"${s}><v>${c.v}</v></c>`
      return `<c r="${c.ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(clean(c.v))}</t></is></c>`
    }).join('')
    const h = sh.rowHeights?.[r]
    return `<row r="${r}"${h ? ` ht="${h}" customHeight="1"` : ''}>${cells}</row>`
  }).join('')
  const pane = sh.freeze ? (() => { const { col, row } = splitRef(sh.freeze!); const x = col - 1, y = row - 1
    return `<sheetViews><sheetView workbookViewId="0"><pane${x ? ` xSplit="${x}"` : ''}${y ? ` ySplit="${y}"` : ''} topLeftCell="${sh.freeze}" activePane="${x && y ? 'bottomRight' : y ? 'bottomLeft' : 'topRight'}" state="frozen"/></sheetView></sheetViews>` })() : ''
  const cols = sh.widths ? `<cols>${Object.entries(sh.widths).sort((a, b) => colNum(a[0]) - colNum(b[0])).map(([l, w]) => `<col min="${colNum(l)}" max="${colNum(l)}" width="${w}" customWidth="1"/>`).join('')}</cols>` : ''
  const vals = sh.validations?.length ? `<dataValidations count="${sh.validations.length}">${sh.validations.map(v => v.list
    ? `<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="${v.sqref}"><formula1>"${esc(v.list)}"</formula1></dataValidation>`
    : `<dataValidation type="decimal" operator="greaterThanOrEqual" allowBlank="1" showErrorMessage="1" sqref="${v.sqref}"><formula1>0</formula1></dataValidation>`).join('')}</dataValidations>` : ''
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${pane}${cols}<sheetData>${rows}</sheetData>${sh.filter ? `<autoFilter ref="${sh.filter}"/>` : ''}${sh.merges?.length ? `<mergeCells count="${sh.merges.length}">${sh.merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}${vals}</worksheet>`
}

export function toWorkbook(sheets: BookSheet[]): Uint8Array {
  const f = (name: string, body: string) => ({ name, data: enc.encode(body) })
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  return zipStore([
    f('[Content_Types].xml', `${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`),
    f('_rels/.rels', `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    f('xl/workbook.xml', `${X}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr fullCalcOnLoad="1"/></workbook>`),
    f('xl/_rels/workbook.xml.rels', `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    f('xl/styles.xml', STYLES),
    ...sheets.map((s, i) => f(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s))),
  ])
}
