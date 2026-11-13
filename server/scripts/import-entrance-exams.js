/*
 * Imports the entrance-exam export (EntranceExamdata table, one row per exam
 * article) into knowledge-base/entrance-exams.json: every exam with its
 * overview, result text, page link and all its articles (application form,
 * counselling, cut-offs, pattern, …) converted to chat-ready markdown.
 *
 * Exam dates are NOT taken from this export: most of its date columns hold a
 * 1990-01-01 placeholder. The chatbot reads live dates from each exam's
 * vidyavision.com page instead (src/liveExamDates.js); valid export dates are
 * kept only as a fallback.
 *
 * Usage:
 *   node scripts/import-entrance-exams.js "C:\path\to\Entracescript.sql"
 */
const fs = require("fs");
const path = require("path");
const { readScript, forEachInsert } = require("./lib/sqlServerInserts");
const { htmlToMarkdown } = require("../src/htmlContent");

const OUTPUT = path.join(__dirname, "..", "knowledge-base", "entrance-exams.json");

function clean(value) {
  const v = String(value == null ? "" : value).trim();
  return /^(null|none)$/i.test(v) ? "" : v;
}

// "2026-05-12T00:00:00" -> "2026-05-12"; placeholders (before 2000) -> "".
function validDate(value) {
  const m = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m && Number(m[1]) >= 2000 ? `${m[1]}-${m[2]}-${m[3]}` : "";
}

function dateRange(from, to) {
  const a = validDate(from);
  const b = validDate(to);
  if (!a) return null;
  return { from: a, to: b && b >= a ? b : "" };
}

function slugOf(url, fallback) {
  const m = String(url || "").match(/\/entrance-exam\/([^/?#]+)/i);
  return (m ? m[1] : fallback).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "");
}

function main() {
  const input = process.argv[2];
  if (!input || !fs.existsSync(input)) {
    console.error('Usage: node scripts/import-entrance-exams.js "C:\\path\\to\\Entracescript.sql"');
    process.exitCode = 1;
    return;
  }
  const exams = new Map();
  const rows = forEachInsert(readScript(input), (row) => {
    const url = clean(row.EntrancePublicURL);
    const key = (url || clean(row.ExamName)).toLowerCase();
    if (!key) return;
    let exam = exams.get(key);
    if (!exam) {
      exam = {
        slug: slugOf(url, clean(row.ExamName)),
        shortName: clean(row.ExamName),
        name: clean(row.EntranceExamName),
        state: clean(row.StateName),
        url,
        updated: validDate(row.UpdatedDate),
        overview: htmlToMarkdown(row.Overview),
        result: htmlToMarkdown(row.ResultContent),
        exportDates: {
          exam: dateRange(row.ExamFromDate, row.ExamToDate),
          application: dateRange(row.AppFromDate, row.AppToDate),
          result: dateRange(row.ResultFromDate, row.ResultToDate),
        },
        articles: [],
      };
      exams.set(key, exam);
    }
    const articleUrl = clean(row.ArticlePublicURL);
    const title = clean(row.ArticleTitle).replace(/\s+/g, " ");
    if (title && !exam.articles.some((a) => (articleUrl && a.url === articleUrl) || a.title === title)) {
      exam.articles.push({ title, url: articleUrl, updated: validDate(row.articleUpdateddate), content: htmlToMarkdown(row.ArticleContent) });
    }
  });
  const list = [...exams.values()].sort((a, b) => a.shortName.localeCompare(b.shortName));
  fs.writeFileSync(OUTPUT, `${JSON.stringify({ source: path.basename(input), importedAt: new Date().toISOString(), exams: list })}\n`, "utf8");
  const articles = list.reduce((n, e) => n + e.articles.length, 0);
  console.log(`Imported ${list.length} exams with ${articles} articles from ${rows} rows -> ${OUTPUT} (${Math.round(fs.statSync(OUTPUT).size / 1024)} KB)`);
}

if (require.main === module) main();

module.exports = { validDate, dateRange, slugOf };
