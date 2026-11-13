// Reads the important-dates tables and "last updated" date from a
// vidyavision.com entrance-exam page (/entrance-exam/<slug>).
//
// The dates live in the page's article as ordinary HTML tables, e.g.
//   | Event | Date |                       (AP EAPCET)
//   | Event | Session 1 (January) | Session 2 (April) |   (JEE Main)
// so any table whose rows are events with dates is taken, whatever its columns.

const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*";
const DATE_LIKE_RE = new RegExp(`\\b${MONTH}\\b|\\b\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}\\b|\\b(?:20\\d\\d)\\b|tentative|to be (?:announced|notified)|\\btba\\b|\\bnotified\\b|\\bonwards\\b`, "i");
const EVENT_RE = /\b(notification|registration|application|apply|correction|admit card|hall ticket|exam|test|result|answer key|counsel+ing|allotment|choice filling|reporting|declaration|release|last date|window|session|phase|round)\b/i;

const ENTITIES = { "&nbsp;": " ", "&amp;": "&", "&ndash;": "–", "&mdash;": "—", "&quot;": '"', "&#39;": "'", "&rsquo;": "’", "&lsquo;": "‘", "&ldquo;": "“", "&rdquo;": "”", "&lt;": "<", "&gt;": ">" };

function cellText(html) {
  return String(html || "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, (m) => ENTITIES[m.toLowerCase()] || " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tableRows(tableHtml) {
  return [...tableHtml.matchAll(/<tr\b[\s\S]*?<\/tr>/gi)]
    .map((tr) => [...tr[0].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => cellText(c[1])))
    .filter((cells) => cells.some(Boolean));
}

// The nearest heading-like text before a table, e.g. "AP EAPCET 2026 – Exam Dates".
function headingBefore(html, index) {
  const before = html.slice(Math.max(0, index - 3000), index);
  const heads = [...before.matchAll(/<(h[1-6]|strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => cellText(m[2])).filter((t) => t.length > 3 && t.length < 140);
  return heads.length ? heads[heads.length - 1] : "";
}

// A table (array of rows of cells) is a dates table when most rows are events
// with a date, and the header names the event column (or the rows plainly
// read as events). Returns { headers, rows } or null.
function asDateTable(rows) {
  if (rows.length < 3) return null;
  const width = Math.max(...rows.map((r) => r.length));
  if (width < 2 || width > 5) return null;
  const [header, ...body] = rows;
  const headerIsEvent = /event|particular|activity|schedule|description/i.test(header[0] || "");
  const dataRows = body.filter((r) => r.length >= 2 && r[0] && r.slice(1).some((c) => DATE_LIKE_RE.test(c)));
  const eventRows = body.filter((r) => EVENT_RE.test(r[0] || ""));
  if (dataRows.length < 2 || dataRows.length < body.length * 0.6) return null;
  if (!headerIsEvent && eventRows.length < body.length * 0.5) return null;
  return { headers: header.map((h) => h || ""), rows: body.map((r) => header.map((_, i) => r[i] || "")) };
}

// Up to `max` date tables from a live page: { title, headers, rows }.
function parseExamDates(html, max = 3) {
  const page = String(html || "");
  const tables = [];
  for (const m of page.matchAll(/<table\b[\s\S]*?<\/table>/gi)) {
    const table = asDateTable(tableRows(m[0]));
    if (!table) continue;
    const heading = headingBefore(page, m.index);
    tables.push({ title: /date|schedule/i.test(heading) ? heading : "", ...table });
    if (tables.length >= max) break;
  }
  return tables;
}

// The same, from markdown pipe tables (the imported exam overview).
function parseMarkdownDateTables(markdown, max = 3) {
  const tables = [];
  const blocks = String(markdown || "").split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split("\n").filter((l) => l.trim().startsWith("|"));
    if (lines.length < 3) continue;
    const rows = lines
      .filter((l) => !/^\|\s*-{3}/.test(l.trim()))
      .map((l) => l.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|")));
    const table = asDateTable(rows);
    if (table) tables.push({ title: "", ...table });
    if (tables.length >= max) break;
  }
  return tables;
}

// "Jul 01, 2026" from the page's JSON-LD dateModified, when present.
function parseUpdatedDate(html) {
  const m = String(html || "").match(/"dateModified"\s*:\s*"([^"]+)"/i);
  return m ? m[1].trim() : "";
}

module.exports = { parseExamDates, parseMarkdownDateTables, parseUpdatedDate, cellText };
