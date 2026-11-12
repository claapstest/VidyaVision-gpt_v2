/*
 * Scrapes VidyaVision college /cutoff sub-pages into knowledge-base/cutoffs.json.
 *
 * Usage: node server/scripts/scrape-cutoffs.js [--limit N]
 *
 * Polite: 1.5s delay between requests, same UA as import-vidyavision.js.
 * Exam is INFERRED per table (pages don't label it):
 *   - rows with BTech/B.E/CSE/Mech-style course names -> EAPCET (rank)
 *   - rows with MBA/MCA programs -> ICET (rank)
 *   - all values < 1000 -> GATE (score)
 * Low-confidence tables go to cutoffs-review.json, never into cutoffs.json.
 * Re-running merges by (collegeId, exam, program, category, year).
 */
const fs = require("fs");
const path = require("path");

const KB = path.join(__dirname, "..", "knowledge-base");
const OUT = path.join(KB, "cutoffs.json");
const REVIEW_OUT = path.join(KB, "cutoffs-review.json");
const UA = "VidyaVisionChatbotKnowledgeImporter/1.0 (+local knowledge-base refresh)";
const DELAY_MS = 1500;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function get(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": UA },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  return res.text();
}

function decode(s) {
  return s
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, c) => String.fromCharCode(Number(c)));
}

function cellsOf(tableHtml) {
  return [...tableHtml.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((m) =>
    decode(m[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()
  );
}

function num(v) {
  if (!v || /^-+$/.test(v)) return null;
  const m = String(v).replace(/,/g, "").match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}

// Parses one <table> into {rows, exam, confidence}.
// Shapes seen live: course x year ranks | category x program/year | GATE scores.
function parseTable(cells) {
  if (cells.length < 6) return null;
  const head = cells.slice(0, 12); // header row only; data rows start after
  const first = head[0].toLowerCase();
  const yearCols = [];
  head.forEach((h, i) => {
    const y = h.match(/(19|20)\d{2}/);
    if (i > 0 && y && !/expect|trend|predict/i.test(h)) yearCols.push({ idx: i, year: Number(y[0]) });
  });

  // Full header width (includes skipped estimate columns) for row stride.
  let width = 1;
  head.forEach((h, i) => {
    if (i === 0 || /rank|course|special|category|program|(19|20)\d{2}|expect|trend/i.test(h)) width = i + 1;
  });

  if ((first.includes("course") || first.includes("specialization") || (/b\.?\s*tech/.test(first) && head.join(" ").toLowerCase().includes("closing rank"))) && yearCols.length) {
    // Course | 2025 Closing Rank | 2024 | ... | <course> <v2025> <v2024> ...
    const nCols = width;
    const rows = [];
    for (let r = nCols; r + nCols - 1 < cells.length + 1 && r < cells.length; r += nCols) {
      const program = cells[r];
      if (!program || /^(course|category)$/i.test(program)) continue;
      yearCols.forEach((c) => {
        const v = num(cells[r + (c.idx - 0)]);
        if (v !== null) rows.push({ program, category: "OC", year: c.year, value: v });
      });
    }
    // ponytail: category rows like "136,849 (Round 2 Gen HS)" keep raw rank; round parsing skipped until needed
    return { rows, exam: "EAPCET", confidence: "high" };
  }

  if (first.includes("category") && /mba|mca/.test(head.join(" ").toLowerCase())) {
    // Category | MBA 2025 | MCA 2025 | ... — program embedded in header
    const progCols = [];
    head.forEach((h, i) => {
      if (i === 0) return;
      const y = h.match(/(19|20)\d{2}/);
      const prog = h.replace(/(19|20)\d{2}/g, "").trim() || "MBA";
      if (y) progCols.push({ idx: i, year: Number(y[0]), program: prog });
    });
    const nCols = Math.max(progCols.length + 1, width);
    const rows = [];
    for (let r = nCols; r < cells.length; r += nCols) {
      const cat = cells[r];
      if (!cat || /^(category|oc category)$/i.test(cat) && r === nCols) continue;
      progCols.forEach((c) => {
        const v = num(cells[r + c.idx]);
        if (v !== null) rows.push({ program: c.program, category: cat.replace(/^OC Category$/i, "OC"), year: c.year, value: v });
      });
    }
    return { rows, exam: "ICET", confidence: "high" };
  }

  // GATE-style: small scores, specialization rows
  const allNums = cells.map(num).filter((v) => v !== null);
  if (allNums.length >= 3 && Math.max(...allNums) < 5000) {
    return {
      rows: [{ program: "GATE", category: "OC", year: new Date().getFullYear(), value: Math.max(...allNums) }],
      exam: "GATE",
      confidence: "low",
    };
  }
  return null;
}

function inferRows(cells) {
  const parsed = parseTable(cells);
  if (!parsed) return { rows: [], exam: null, confidence: "none" };
  const kind = parsed.exam === "GATE" ? "score" : "rank";
  return {
    rows: parsed.rows.map((r) => ({ ...r, kind })),
    exam: parsed.exam,
    confidence: parsed.confidence,
  };
}

async function main() {
  const limit = Number(process.argv.find((a) => a.startsWith("--limit="))?.split("=")[1]) || Infinity;
  const unis = JSON.parse(fs.readFileSync(path.join(KB, "universities.json"), "utf8"));
  const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : [];
  const byKey = new Map(prev.map((r) => [`${r.collegeId}|${r.exam}|${r.program}|${r.category}|${r.year}`, r]));
  const review = [];
  let done = 0;

  for (const u of unis) {
    if (done >= limit) break;
    if (!u.vidyavisionProfileUrl) continue;
    const url = u.vidyavisionProfileUrl.replace(/\/$/, "") + "/cutoff";
    try {
      const html = await get(url);
      const tables = [...html.matchAll(/<table[\s\S]*?<\/table>/gi)].map((m) => m[0]);
      let kept = 0;
      for (const t of tables) {
        const { rows, exam, confidence } = inferRows(cellsOf(t));
        if (!rows.length) continue;
        const entry = { collegeId: u.id, collegeName: u.name, exam, profileUrl: u.vidyavisionProfileUrl };
        if (confidence === "low" || !exam) {
          review.push({ ...entry, confidence, rows });
          continue;
        }
        for (const r of rows) {
          const key = `${u.id}|${exam}|${r.program}|${r.category}|${r.year}`;
          byKey.set(key, { ...entry, program: r.program, category: r.category, year: r.year, kind: r.kind, value: r.value });
          kept += 1;
        }
      }
      console.log(`[${done + 1}] ${u.name}: ${kept} rows kept`);
    } catch (e) {
      console.warn(`skip ${u.name}: ${e.message}`);
    }
    done += 1;
    await sleep(DELAY_MS);
  }

  fs.writeFileSync(OUT, JSON.stringify([...byKey.values()], null, 2) + "\n");
  fs.writeFileSync(REVIEW_OUT, JSON.stringify(review, null, 2) + "\n");
  console.log(`saved ${byKey.size} cutoff rows -> ${OUT}; ${review.length} tables need review -> ${REVIEW_OUT}`);
}

if (require.main === module) main().catch((e) => { console.error(e); process.exitCode = 1; });
module.exports = { parseTable, inferRows, cellsOf };
