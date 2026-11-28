import openpyxl, sys, json, datetime as dt
def load(path):
    wb=openpyxl.load_workbook(path,read_only=True,data_only=True)
    out={}
    for ws in wb.worksheets:
        rows=[r for r in ws.iter_rows(values_only=True) if any(v is not None for v in r)]
        if not rows: continue
        hdr=[h for h in rows[0] if h is not None]
        out[ws.title]=[dict(zip(hdr,r[:len(hdr)])) for r in rows[1:]]
    return out
