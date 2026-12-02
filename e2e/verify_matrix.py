"""Independent read-back of the exported Vendor Evaluation Matrix. Run as: python -I verify_matrix.py <xlsx> <workbook.json>.
openpyxl is a third-party reader, so a pass means the file is valid for tools other than our own writer.
workbook.json holds the original SFPL workbook layout (headers, columns A-E, checklist text) the export must keep intact. Prints one JSON object."""
import json
import sys

import openpyxl

xlsx_path, ref_path = sys.argv[1], sys.argv[2]
ref = json.load(open(ref_path, encoding="utf-8"))
wb = openpyxl.load_workbook(xlsx_path)  # formulas kept, so the summary sheet can be checked as formulas
ws = wb["Vendor Evaluation Matrix"]
headers = [c.value for c in ws[1]]
rows = [[c.value for c in r] for r in ws.iter_rows(min_row=2, max_row=ws.max_row)]
rows = [r for r in rows if any(v not in (None, "") for v in r)]

cap_val = next(v for v in ref["matrix"]["validations"] if v.get("list") and "Standard Product" in v["list"])
allowed = set(cap_val["list"].split(","))
BLANK_COLS = {"H": 7, "I": 8, "J": 9, "K": 10, "L": 11, "O": 14, "P": 15, "Q": 16, "R": 17}  # effort, costs, basis, dependencies, target delivery, SFPL columns
blank_violations = [(r[0], k) for r in rows for k, i in BLANK_COLS.items() if r[i] not in (None, "")]
orig = ref["matrix"]["rows"]
a_to_e_ok = all(list(r[:5]) == list(o[:5]) for r, o in zip(rows, orig)) and len(rows) == len(orig)
needs = [r for r in rows if r[5] in ("Partially Supported", "Not Supported")]
needs_missing = [r[0] for r in needs if "NEEDS MITIGATION" not in (r[12] or "")]
false_needs = [r[0] for r in rows if r[5] not in ("Partially Supported", "Not Supported") and "NEEDS MITIGATION" in (r[12] or "")]

ck = wb["Demo & UAT Checklist"]
ck_rows = [[c.value for c in r] for r in ck.iter_rows(min_row=2, max_row=21)]
ck_ref = {c[0]: c[1] for c in ref["checklist"]["cells"]}
ck_text_ok = all(r[0] == ck_ref[f"A{i + 2}"] and r[1] == ck_ref[f"B{i + 2}"] and r[2] == ck_ref[f"C{i + 2}"] for i, r in enumerate(ck_rows))

summ = wb["Evaluation Summary"]
formulas = {c.coordinate: c.value for r in summ.iter_rows() for c in r if isinstance(c.value, str) and c.value.startswith("=")}
ref_formulas = {c[0]: c[1] for c in ref["summary"]["cells"] if isinstance(c[1], str) and c[1].startswith("=")}
inst = wb["Instructions"]
inst_ok = {c[0]: c[1] for c in ref["instructions"]["cells"]} == {c.coordinate: c.value for r in inst.iter_rows() for c in r if c.value is not None}

print(json.dumps({
    "sheets": wb.sheetnames, "headers": headers, "headers_ok": headers == ref["matrix"]["headers"], "n_rows": len(rows),
    "blank_status": [r[0] for r in rows if r[5] in (None, "")], "bad_status": sorted({r[5] for r in rows} - allowed), "statuses": sorted({r[5] for r in rows}),
    "a_to_e_ok": a_to_e_ok, "blank_violations": blank_violations, "n_needs": len(needs), "needs_missing": needs_missing, "false_needs": false_needs,
    "approach_blank": [r[0] for r in rows if not r[6]], "evidence_blank": [r[0] for r in rows if not r[13]], "remarks_blank": [r[0] for r in rows if not r[12]],
    "freeze": ws.freeze_panes, "filter": ws.auto_filter.ref, "validations": [str(d.sqref) for d in ws.data_validations.dataValidation],
    "checklist": [[r[0], r[3], r[4], r[5], r[6]] for r in ck_rows], "ck_text_ok": ck_text_ok,
    "formulas_ok": formulas == ref_formulas, "n_formulas": len(formulas), "instructions_ok": inst_ok,
    "merges": {"summary": [str(m) for m in summ.merged_cells.ranges], "instructions": [str(m) for m in inst.merged_cells.ranges]},
}))
