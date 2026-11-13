/*
 * Imports the VidyaVision college-profile export: the workbook (Public,
 * Autonomous, Deemed, State, Central, Aided sheets) and the SQL scripts for
 * private colleges / private universities. All three share the same columns,
 * and every column is kept:
 *
 *   knowledge-base/college-export.json.gz      structured fields per college
 *     (names, location, type, NAAC grade, all nine ratings, recommends,
 *      facilities, recognitions, courses, specializations, durations, fees,
 *      eligibility, admission procedure) - loaded into memory
 *   knowledge-base/college-content/NN.json.gz  the long sections (about,
 *      admissions, placements, scholarships, faculty, facilities, rankings) as
 *      chat-ready markdown, split into 64 files and read only when a college
 *      is asked about, so the server's memory stays small
 *
 * Usage (re-run whenever a new export arrives):
 *   node scripts/import-college-export.js --xlsx "C:\...\College ProfileData 12-11-2026.xlsx" ^
 *        --sql "C:\...\collegeprivatescript.sql" --sql "C:\...\collegeprivateunvierciyscript.sql"
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { gzipSync } = require("zlib");
const { readScript, forEachInsert } = require("./lib/sqlServerInserts");
const { htmlToMarkdown, inlineText } = require("../src/htmlContent");
const { normalizeProfileUrl } = require("../src/catalog");
const { contentShard, CONTENT_SHARDS } = require("../src/collegeContent");

const KB_DIR = path.join(__dirname, "..", "knowledge-base");
const OUTPUT = path.join(KB_DIR, "college-export.json.gz");
const CONTENT_DIR = path.join(KB_DIR, "college-content");

const RATING_COLUMNS = {
  overall: "OVERALLRating",
  infrastructure: "INFRARating",
  faculty: "FacultyRating",
  placements: "PlacementRating",
  campusFacilities: "CampusFacilityRating",
  campus: "CAMPUSRatingRating",
  campusLife: "CAMPUSLIFERating",
  exposure: "IndustryExposureRating",
  affordability: "FeeRating",
};

const CONTENT_COLUMNS = {
  about: "AboutCollegecontent",
  admissions: "AdmissionsContent",
  placements: "PlacementsContent",
  scholarships: "ScholarshipsContent",
  faculty: "FacultyContent",
  facilities: "FecilityContent",
  rankings: "RankingsRatingContent",
};

function clean(value) {
  const v = inlineText(value == null ? "" : String(value));
  return /^(null|none|nan|n\/a|-)$/i.test(v) ? "" : v;
}

function list(value) {
  return [...new Set(clean(value).split(",").map((p) => p.trim()).filter(Boolean))];
}

function number(value) {
  const n = Number(String(value == null ? "" : value).trim());
  return Number.isFinite(n) ? n : null;
}

function rating(value) {
  const n = number(value);
  return n != null && n > 0 && n <= 5 ? Math.round(n * 10) / 10 : null;
}

// "1340000.00, 150000" -> ["Rs. 13,40,000", "Rs. 1,50,000"]
function formatFees(value) {
  return list(value).map((fee) => {
    const n = Number(fee.replace(/[^\d.]/g, ""));
    if (!Number.isFinite(n) || n <= 0) return fee;
    const digits = String(Math.round(n));
    const last3 = digits.slice(-3);
    const rest = digits.slice(0, -3);
    return `Rs. ${rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${last3}` : last3}`;
  });
}

function toRecord(row, source) {
  const url = clean(row.FullPublicURL);
  if (!url || !clean(row.CollegeName)) return null;
  const ratings = {};
  for (const [key, col] of Object.entries(RATING_COLUMNS)) {
    const r = rating(row[col]);
    if (r != null) ratings[key] = r;
  }
  const recommends = number(row.Recommends) ?? 0;
  const notRecommends = number(row.NotRecommends) ?? 0;
  // The site seeds new colleges with one review of 4 in every category.
  const values = Object.values(ratings);
  const placeholder = values.length > 0 && values.every((v) => v === 4) && recommends + notRecommends <= 1;
  const naac = clean(row.NAACRatingName).toUpperCase();
  const record = {
    url,
    key: normalizeProfileUrl(url),
    source,
    name: clean(row.CollegeName),
    shortName: clean(row.collegeShortName),
    state: clean(row.StateName),
    district: clean(row.DistrictName),
    established: number(row.Estd) || null,
    type: clean(row.CollegeTypeName),
    coEdStatus: clean(row.CoEdStatusName),
    minorityStatus: clean(row.MinorityStatusName),
    naacGrade: /^(A\+\+|A\+|A|B\+\+|B\+|B|C|D)$/.test(naac) ? naac : "",
    ratings: values.length ? { ...ratings, recommends, notRecommends, placeholder } : null,
    facilities: list(row.FacilityNames),
    recognitions: list(row.RecognitionNames),
    courses: list(row.CourseNames),
    specializations: list(row.SpecializationName),
    durations: list(row.CourseDuration).map((d) => (/^\d+(\.\d+)?$/.test(d) ? `${d} year${d === "1" ? "" : "s"}` : d)),
    fees: formatFees(row.CourseFee),
    eligibility: htmlToMarkdown(row.Eligibility),
    admissionProcedure: htmlToMarkdown(row.AdmissionProcedure),
  };
  const content = {};
  for (const [key, col] of Object.entries(CONTENT_COLUMNS)) {
    const md = htmlToMarkdown(row[col]);
    if (md) content[key] = md;
  }
  record.contentSections = Object.keys(content);
  return { record, content };
}

function readXlsx(file) {
  const tmp = path.join(os.tmpdir(), `college-export-${process.pid}.json`);
  const py = spawnSync(process.platform === "win32" ? "python" : "python3", [path.join(__dirname, "xlsx-to-json.py"), file, tmp], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (py.status !== 0) throw new Error(`Reading ${file} failed: ${py.stderr || py.stdout}`);
  process.stdout.write(py.stdout);
  const rows = JSON.parse(fs.readFileSync(tmp, "utf8"));
  fs.unlinkSync(tmp);
  return rows;
}

function main() {
  const args = process.argv.slice(2);
  const xlsx = [];
  const sql = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--xlsx") xlsx.push(args[++i]);
    else if (args[i] === "--sql") sql.push(args[++i]);
  }
  if (!xlsx.length && !sql.length) {
    console.error("Usage: node scripts/import-college-export.js --xlsx <workbook.xlsx> --sql <script.sql> [--sql <script.sql>]");
    process.exitCode = 1;
    return;
  }

  const records = new Map(); // key -> record
  const shards = Array.from({ length: CONTENT_SHARDS }, () => ({}));
  const add = (row, source) => {
    const out = toRecord(row, source);
    if (!out) return;
    // A college listed twice keeps its first (workbook) entry.
    if (records.has(out.record.key)) return;
    records.set(out.record.key, out.record);
    if (out.record.contentSections.length) shards[contentShard(out.record.key)][out.record.key] = out.content;
  };

  for (const file of xlsx) {
    const rows = readXlsx(file);
    for (const row of rows) add(row, `${path.basename(file)} / ${row._sheet}`);
  }
  for (const file of sql) {
    const n = forEachInsert(readScript(file), (row) => add(row, path.basename(file)));
    console.log(`${n} rows from ${file}`);
  }

  fs.mkdirSync(CONTENT_DIR, { recursive: true });
  let contentBytes = 0;
  shards.forEach((shard, i) => {
    const file = path.join(CONTENT_DIR, `${String(i).padStart(2, "0")}.json.gz`);
    const buf = gzipSync(Buffer.from(JSON.stringify(shard), "utf8"));
    fs.writeFileSync(file, buf);
    contentBytes += buf.length;
  });
  const list = [...records.values()];
  fs.writeFileSync(OUTPUT, gzipSync(Buffer.from(JSON.stringify({ importedAt: new Date().toISOString(), sources: [...xlsx, ...sql].map((f) => path.basename(f)), colleges: list }), "utf8")));

  const real = list.filter((r) => r.ratings && !r.ratings.placeholder).length;
  console.log(`Saved ${list.length} colleges -> ${OUTPUT} (${Math.round(fs.statSync(OUTPUT).size / 1024)} KB)`);
  console.log(`Sections -> ${CONTENT_DIR} (${CONTENT_SHARDS} files, ${Math.round(contentBytes / 1024 / 1024)} MB)`);
  console.log(`NAAC grades: ${list.filter((r) => r.naacGrade).length}; real student ratings: ${real}; seeded placeholder ratings: ${list.filter((r) => r.ratings && r.ratings.placeholder).length}`);
}

if (require.main === module) main();

module.exports = { toRecord, formatFees };
