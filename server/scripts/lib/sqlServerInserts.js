// Reads the rows of a SQL Server "Generate Scripts" export:
//   INSERT [dbo].[T] ([a], [b]) VALUES (N'..', NULL, 1, CAST(N'..' AS SmallDateTime))
// SSMS writes these files as UTF-16 LE with a BOM; UTF-8 files work too.
const fs = require("fs");

function readScript(file) {
  const buf = fs.readFileSync(file);
  const utf16 = (buf[0] === 0xff && buf[1] === 0xfe) || (buf.length > 1 && buf[1] === 0x00);
  return buf.toString(utf16 ? "utf16le" : "utf8").replace(/^﻿/, "");
}

function readQuoted(s, i) {
  // s[i] is the opening quote; '' is an escaped quote.
  let v = "";
  i += 1;
  while (i < s.length) {
    const q = s.indexOf("'", i);
    if (q < 0) throw new Error("Unterminated string literal");
    v += s.slice(i, q);
    if (s[q + 1] === "'") {
      v += "'";
      i = q + 2;
      continue;
    }
    return { value: v, next: q + 1 };
  }
  throw new Error("Unterminated string literal");
}

// Calls onRow(rowObject, index) for every INSERT; returns the row count.
function forEachInsert(script, onRow) {
  const s = script;
  let pos = 0;
  let count = 0;
  while (true) {
    const ins = s.indexOf("INSERT [", pos);
    if (ins < 0) break;
    const colsStart = s.indexOf("(", ins);
    const colsEnd = s.indexOf(") VALUES (", colsStart);
    if (colsStart < 0 || colsEnd < 0) break;
    const cols = s.slice(colsStart + 1, colsEnd).split(",").map((c) => c.trim().replace(/^\[|\]$/g, ""));
    let i = colsEnd + ") VALUES (".length;
    const values = [];
    while (i < s.length) {
      while (/\s/.test(s[i])) i++;
      if (s[i] === "N" && s[i + 1] === "'") {
        const r = readQuoted(s, i + 1);
        values.push(r.value);
        i = r.next;
      } else if (s[i] === "'") {
        const r = readQuoted(s, i);
        values.push(r.value);
        i = r.next;
      } else if (s.startsWith("NULL", i)) {
        values.push(null);
        i += 4;
      } else if (s.startsWith("CAST(", i)) {
        i += 5;
        while (/\s/.test(s[i])) i++;
        let v = null;
        if (s[i] === "N" && s[i + 1] === "'") ({ value: v, next: i } = readQuoted(s, i + 1));
        else if (s[i] === "'") ({ value: v, next: i } = readQuoted(s, i));
        else {
          const m = /^[^\s)]+/.exec(s.slice(i, i + 60));
          v = m ? m[0] : null;
          i += m ? m[0].length : 0;
        }
        i = s.indexOf(")", i) + 1; // " AS Type)"
        values.push(v);
      } else {
        const m = /^-?[\d.]+(?:E[+-]?\d+)?/i.exec(s.slice(i, i + 40));
        if (!m) throw new Error(`Unexpected value '${s.slice(i, i + 30)}' in row ${count + 1}`);
        values.push(Number(m[0]));
        i += m[0].length;
      }
      while (/[ \t]/.test(s[i])) i++;
      if (s[i] === ",") { i++; continue; }
      if (s[i] === ")") { i++; break; }
      throw new Error(`Unexpected '${s.slice(i, i + 30)}' after a value in row ${count + 1}`);
    }
    if (values.length !== cols.length) throw new Error(`Row ${count + 1}: ${values.length} values for ${cols.length} columns`);
    const row = {};
    cols.forEach((c, k) => { if (!(c in row)) row[c] = values[k]; });
    onRow(row, count);
    count += 1;
    pos = i;
  }
  return count;
}

module.exports = { readScript, forEachInsert };
