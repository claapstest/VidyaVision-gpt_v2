/*
 * Crawls every college profile page on vidyavision.com that the catalog links
 * to, and saves, per college:
 *   - its star rating (overall, review count, six category ratings), and
 *   - the profile sections the chatbot uses (rankings, recognitions,
 *     facilities, reviews, FAQs, scholarships, placements), each capped.
 * Full page text is not kept: for ~18,500 colleges it would not fit in the
 * chatbot server's memory.
 *
 * Requests are sequential and paced (SCRAPE_DELAY_MS, default 1500 ms);
 * robots.txt is checked first. Progress is saved every 100 pages, and
 * --resume skips colleges already saved, so the crawl can be stopped and
 * restarted at any time.
 *
 * Usage:
 *   npm run import:profiles                      # whole catalog
 *   npm run import:profiles -- --resume          # continue a stopped crawl
 *   node scripts/scrape-college-profiles.js --limit 20
 *   $env:SCRAPE_DELAY_MS=2000; npm run import:profiles -- --resume
 */
const fs = require("fs");
const path = require("path");
const { gzipSync, gunzipSync } = require("zlib");
const { extractSections, robotsDisallows, isAllowed, createPoliteGet, ORIGIN } = require("./scrape-telangana-colleges");
const { parseRatings } = require("../src/vidyavisionPage");

const KB_DIR = path.join(__dirname, "..", "knowledge-base");
const OUTPUT = path.join(KB_DIR, "college-profiles-scraped.json.gz");
const CHECKPOINT_EVERY = 100;
const SECTION_MAX_CHARS = 3000;
const KEEP_SECTIONS = new Set([
  "sectionRankings",
  "sectioninfoinfoRecognitions",
  "sectioninfoFacilities",
  "sectioninfoReviewsRatings",
  "sectionFAQs",
  "sectionScholarships",
  "sectionPlacements",
]);

function readArg(name) {
  const i = process.argv.indexOf(name);
  return i === -1 ? null : process.argv[i + 1];
}

function loadSaved() {
  if (!fs.existsSync(OUTPUT)) return [];
  const records = JSON.parse(gunzipSync(fs.readFileSync(OUTPUT)).toString("utf8"));
  return Array.isArray(records) ? records : [];
}

function save(records) {
  const tmp = `${OUTPUT}.tmp`;
  fs.writeFileSync(tmp, gzipSync(Buffer.from(JSON.stringify(records), "utf8")));
  fs.renameSync(tmp, OUTPUT); // never leave a half-written file behind
}

// The slim record kept for one profile page.
function buildRecord(html, url) {
  const contentStart = html.indexOf("col_Pro_content_Wrap");
  const contentHtml = contentStart >= 0 ? html.slice(Math.max(0, html.lastIndexOf("<", contentStart))) : html;
  const profileDetails = extractSections(contentHtml)
    .filter((section) => KEEP_SECTIONS.has(section.id) && section.text)
    .map((section) => ({ id: section.id, title: section.title, text: section.text.slice(0, SECTION_MAX_CHARS) }));
  return {
    vidyavisionProfileUrl: url,
    rating: parseRatings(html),
    profileDetails,
    scrapedAt: new Date().toISOString(),
  };
}

async function main() {
  const resume = process.argv.includes("--resume");
  const limit = Number(readArg("--limit")) || Infinity;
  const { loadCatalog, normalizeProfileUrl } = require("../src/catalog");

  const urls = [...new Set(
    loadCatalog()
      .map((college) => String(college.vidyavisionProfileUrl || "").trim())
      .filter((url) => /^https:\/\/www\.vidyavision\.com\/college\//i.test(url))
  )];

  const saved = resume ? loadSaved() : [];
  const done = new Set(saved.map((record) => normalizeProfileUrl(record.vidyavisionProfileUrl)));
  const todo = urls.filter((url) => !done.has(normalizeProfileUrl(url))).slice(0, limit);
  console.log(`${urls.length} profile URLs in the catalog; ${done.size} already saved; crawling ${todo.length}.`);

  const get = createPoliteGet();
  const blockedPaths = robotsDisallows(await get(`${ORIGIN}/robots.txt`));
  const records = [...saved];
  const failures = [];
  let sinceSave = 0;
  const started = Date.now();

  for (const [i, url] of todo.entries()) {
    if (!isAllowed(url, blockedPaths)) {
      failures.push(`${url}: blocked by robots.txt`);
      continue;
    }
    try {
      const record = buildRecord(await get(url), url);
      records.push(record);
      const r = record.rating;
      const eta = Math.round(((Date.now() - started) / (i + 1)) * (todo.length - i - 1) / 60000);
      console.log(`[${i + 1}/${todo.length}] ${url.split("/").pop()}: ${r ? `${r.value}★ (${r.count ?? "?"} reviews)` : "no rating"}, ${record.profileDetails.length} sections — ~${eta} min left`);
    } catch (error) {
      failures.push(`${url}: ${error.message}`);
      console.warn(`Failed ${url}: ${error.message}`);
    }
    if (++sinceSave >= CHECKPOINT_EVERY) {
      save(records);
      sinceSave = 0;
    }
  }

  save(records);
  console.log(`Saved ${records.length} profiles to ${OUTPUT}`);
  if (failures.length) {
    for (const failure of failures) console.error(failure);
    console.error(`${failures.length} page(s) failed. Rerun with --resume to retry them.`);
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error("College profile import failed:", error.message);
    process.exitCode = 1;
  });
}

module.exports = { buildRecord, KEEP_SECTIONS, SECTION_MAX_CHARS };
