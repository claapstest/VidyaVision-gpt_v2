#!/usr/bin/env python3
"""Dump every data sheet of a college-profile workbook to JSON rows.

Each row becomes {column: value, "_sheet": sheet name}. A repeated column
name keeps its first value. Empty rows and sheets without a header are skipped.

Usage: python scripts/xlsx-to-json.py "College ProfileData 12-11-2026.xlsx" out.json
"""
import json
import sys

from openpyxl import load_workbook


def main(source, target):
    workbook = load_workbook(source, read_only=True, data_only=True)
    rows_out = []
    for sheet in workbook.worksheets:
        rows = sheet.iter_rows(values_only=True)
        header = next(rows, None)
        if not header or sum(1 for h in header if h) < 5:
            continue
        header = [str(h).strip() if h is not None else "" for h in header]
        for row in rows:
            row = list(row) + [None] * (len(header) - len(row))
            if not any(v not in (None, "") for v in row):
                continue
            record = {"_sheet": sheet.title}
            for name, value in zip(header, row):
                if name and name not in record:
                    record[name] = value if not isinstance(value, float) or not value.is_integer() else int(value)
            rows_out.append(record)
    with open(target, "w", encoding="utf-8") as handle:
        json.dump(rows_out, handle, ensure_ascii=False, default=str)
    print(f"{len(rows_out)} rows from {source}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
