"""Independent check of exported files. Run as: python -I verify_export.py <xlsx> <pdf>. Prints one JSON object.
openpyxl and pypdf are third-party readers, so a pass means the files are valid for tools other than our own writer."""
import json
import sys

import openpyxl
from pypdf import PdfReader

xlsx_path, pdf_path = sys.argv[1], sys.argv[2]
wb = openpyxl.load_workbook(xlsx_path, data_only=True)
ws = wb.worksheets[0]
rows = [list(r) for r in ws.iter_rows(values_only=True)]
header = [h for h in rows[2] if h is not None]
body = []
for r in rows[3:]:
    if all(v is None for v in r):
        continue
    body.append(r[: len(header)])
totals = body[-1]
data = body[:-1]

reader = PdfReader(pdf_path)
text = "\n".join(p.extract_text() or "" for p in reader.pages)

print(json.dumps({
    "sheets": wb.sheetnames, "title": rows[0][0], "header": header, "data": data, "totals": totals,
    "pdf_pages": len(reader.pages), "pdf_text": text,
}))
