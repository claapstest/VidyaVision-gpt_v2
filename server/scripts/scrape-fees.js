/*
 * Scrapes the fee section from each college's VidyaVision profile page into
 * knowledge-base/college-fees.json.
 *
 * Usage:
 *   node server/scripts/scrape-fees.js [--limit=5]
 *
 * Polite: 1.5s delay between requests, same UA as the other importers.
 * Content lives in the page's "col_Pro_content_Wrap" container; the repeated
 * site nav sits before it, so we slice from there. The fee text is taken from
 * the <h2/h3> section whose heading mentions fees. Re-running merges by
 * collegeId, so only new/changed colleges need re-scraping.
 */
const fs = require("fs");
const path = require("path");

const KB = path.join(__dirname, "..", "knowledge-base");
const OUT = path.join(KB, "college-fees.json");
const UA = "VidyaVisionChatbotKnowledgeImporter/1.0 (+local knowledge-base refresh)";
const DELAY_MS = 1500;
const CONTENT_ANCHOR = "col_Pro_content_Wrap";
const FEE_HEADING = /fee\s*structure|fees\s*structure|course[s]?\s*(and|&)\s*fees|fee[s]?\s*(and|&)\s*charges|fee\s*details/i;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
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

function toText(html) {
  return decode(
    html
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();
}

function cleanValue(value, maxLength = 200) {
  return toText(String(value || "")).slice(0, maxLength).trim();
}

function parseFeeAmount(text) {
  const feeDisplay = cleanValue(text, 120);
  if (!feeDisplay || /^[-–—]+$/.test(feeDisplay) || /^(n\/?a|not available|not published)$/i.test(feeDisplay)) {
    return { fee: null, feeDisplay: "" };
  }
  const numbers = feeDisplay.match(/\d[\d,]*(?:\.\d+)?/g) || [];
  const isRange = /\d[\d,.]*\s*(?:-|–|—|to)\s*(?:rs\.?\s*|₹\s*)?\d/i.test(feeDisplay);
  const isQualified = /lakh|crore|per\s+(?:sem|semester|year|annum)/i.test(feeDisplay);
  if (isRange || numbers.length > 1 || (isQualified && numbers.length !== 1)) {
    return { fee: null, feeDisplay };
  }
  const amount = Number(String(numbers[0] || "").replace(/,/g, ""));
  if (!Number.isFinite(amount)) return { fee: null, feeDisplay };
  return { fee: amount, feeDisplay };
}

function firstMatch(block, pattern) {
  const match = block.match(pattern);
  return match ? cleanValue(match[1]) : "";
}

function parseCourseBlocks(html) {
  const source = String(html || "");
  // The live page groups programs under <div class='section-holders'>; older
  // fixtures use course-individual blocks directly. Support both.
  let parts = source.split(/<div[^>]*class=['"][^'"]*section-holders[^'"]*['"]/i).slice(1);
  if (!parts.length) {
    parts = source.split(/<li[^>]*class=['"][^'"]*course-individual[^'"]*['"]/i).slice(1);
  }
  const rows = [];
  const seen = new Set();

  for (const block of parts) {
    const name = firstMatch(block, /class=['"]course-name['"][^>]*>([^<]*)/i) ||
      firstMatch(block, /class=['"]course-name['"][^>]*>([\s\S]*?)<\/div>/i);
    if (!name) continue;

    const fullName = firstMatch(block, /class=['"]course-full-name['"][^>]*>([^<]*)/i);
    const feeText = firstMatch(block, /class=['"]head_small['"][^>]*>\s*Course Fee\s*<\/span>([^<]*)/i);
    const duration = firstMatch(block, /class=['"]head_small['"][^>]*>\s*Course Duration\s*<\/span>([^<]*)/i);

    const specializations = [];
    const specBlocks = block.match(/<li[^>]*class=['"][^'"]*specialization-of-college[\s\S]*?(?=<li[^>]*class=['"][^'"]*specialization-of-college|$)/gi) || [];
    for (const specBlock of specBlocks) {
      const specialization = firstMatch(specBlock, /class=['"]specialization['"][^>]*>([\s\S]*?)<\/div>/i);
      if (specialization && !specializations.includes(specialization)) specializations.push(specialization);
    }

    const seatMatch = block.match(/(\d+)\s*Seats/i);
    const key = name + "|" + fullName;
    if (seen.has(key)) continue;
    seen.add(key);

    const { fee, feeDisplay } = parseFeeAmount(feeText);
    rows.push({
      name,
      fullName,
      fee,
      feeDisplay,
      duration,
      specializations: specializations.slice(0, 40),
      seats: seatMatch ? Number(seatMatch[1]) : null
    });
  }

  return rows;
}

function parseProfileFeeTable(html) {
  const rows = [];
  const seen = new Set();
  const tables = String(html || "").match(/<table\b[^>]*>[\s\S]*?<\/table>/gi) || [];

  for (const table of tables) {
    const trs = table.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) || [];
    for (const tr of trs) {
      const cells = [...tr.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => cleanValue(m[1]));
      if (cells.length !== 5 || !cells[0]) continue;
      const { fee, feeDisplay } = parseFeeAmount(cells[2]);
      if (!feeDisplay || !/rs\.?|₹|lakh|crore|\d/i.test(cells[2])) continue;
      if (seen.has(cells[0])) continue;
      seen.add(cells[0]);
      rows.push({
        name: cells[0],
        fullName: "",
        fee,
        feeDisplay,
        duration: "",
        specializations: [],
        seats: null
      });
    }
  }

  return rows;
}

// Pulls the fee passage out of a profile page. Prefers a heading section that
// mentions fees; falls back to fee-ish sentences anywhere in the content.
function extractFees(html) {
  const start = html.indexOf(CONTENT_ANCHOR);
  const scope = start >= 0 ? html.slice(start) : html;
  const parts = scope.split(/<h[23][^>]*>/i);
  const sections = [];
  for (let i = 1; i < parts.length; i++) {
    const text = toText(parts[i]);
    if (!text) continue;
    if (FEE_HEADING.test(text.slice(0, 80))) sections.push(text.slice(0, 900));
  }
  if (sections.length) return sections.join(" ").replace(/\s+/g, " ").trim().slice(0, 2000);

  const all = toText(scope);
  const sentences = all.split(/(?<=[.!?])\s+/).filter((s) => /fees?|tuition|per year|lakh|₹|rs\.?\s*\d/i.test(s));
  return sentences.join(" ").replace(/\s+/g, " ").trim().slice(0, 1500);
}

async function get(url) {
  const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  return res.text();
}

async function main() {
  const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
  const limit = Number(arg("limit")) || Infinity;
  const delay = Number(arg("delay")) || DELAY_MS;
  const refresh = process.argv.includes("--refresh");
  const { loadCatalog } = require("../src/catalog");
  const unis = loadCatalog();
  const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : [];
  const byId = new Map(prev.map((r) => [r.collegeId, r]));
  let done = 0;
  let saved = 0;
  let failed = 0;

  const save = () => {
    fs.writeFileSync(OUT, JSON.stringify([...byId.values()], null, 2) + "\n");
  };

  for (const u of unis) {
    if (done >= limit) break;
    if (!u.vidyavisionProfileUrl) continue;
    const existing = byId.get(u.id);
    if (existing && existing.scrapedAt && !refresh) continue;

    const baseUrl = u.vidyavisionProfileUrl.replace(/\/+$/, "");
    let courses = [];
    let source = "none";
    let failure = null;
    try {
      courses = parseCourseBlocks(await get(`${baseUrl}/courses`));
      source = courses.length ? "courses-page" : "none";
    } catch (e) {
      failure = e;
    }
    if (!courses.length) {
      try {
        courses = parseProfileFeeTable(await get(baseUrl));
        source = courses.length ? "profile-table" : "none";
        failure = null;
      } catch (e) {
        failure = failure || e;
      }
    }
    if (failure && !courses.length) {
      failed += 1;
      console.warn(`skip ${u.name}: ${failure.message}`);
      await sleep(delay);
      continue;
    }

    const rows = courses.filter((row) => row.feeDisplay || row.fee);
    const fees = rows.slice(0, 8)
      .map((row) => `${row.name} — ${row.feeDisplay || `Rs. ${row.fee}`}${row.duration ? ` (${row.duration})` : ""}`)
      .join("; ");

    byId.set(u.id, {
      collegeId: u.id,
      name: u.name,
      url: baseUrl,
      courses: rows,
      status: rows.length ? "parsed" : "none-published",
      fees,
      source,
      scrapedAt: new Date().toISOString()
    });

    done += 1;
    saved += 1;
    console.log(`[${done}] ${u.name}: ${rows.length ? `${rows.length} fee rows` : "no fee published"}`);
    if (saved % 25 === 0) save();
    await sleep(delay);
  }

  save();
  console.log(`saved ${saved} updated entries; ${byId.size} total fee entries -> ${OUT}; ${failed} failed`);
}

if (require.main === module) main().catch((e) => { console.error(e); process.exitCode = 1; });
module.exports = { extractFees, toText, parseFeeAmount, parseCourseBlocks, parseProfileFeeTable };
