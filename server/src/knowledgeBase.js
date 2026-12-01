const fs = require("fs");
const path = require("path");
const { gunzipSync } = require("zlib");

const KB_DIR = path.join(__dirname, "..", "knowledge-base");

function loadJson(filename) {
  const filePath = path.join(KB_DIR, filename);
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function loadOptionalJson(filename) {
  const filePath = path.join(KB_DIR, filename);
  if (!fs.existsSync(filePath)) return [];
  const contents = fs.readFileSync(filePath);
  const json = filename.endsWith(".gz")
    ? gunzipSync(contents).toString("utf8")
    : contents.toString("utf8");
  return JSON.parse(json);
}

const company = loadJson("company.json");
const { loadCatalog } = require("./catalog");
const { summaryPoints } = require("./collegeHighlights");
const universities = loadCatalog();
const exams = loadJson("exams.json");
const courses = loadJson("courses.json");
const faqs = loadJson("faqs.json");
const siteContent = loadJson("site-content.json");
const crawledPages = loadOptionalJson("site-crawl.json");
const collegeFees = loadOptionalJson("college-fees.json");
const cutoffs = loadOptionalJson("cutoffs.json");

const feesById = new Map(collegeFees.map((f) => [f.collegeId, f]));

function formatINR(amount) {
  const n = Math.round(Number(amount));
  if (!Number.isFinite(n)) return "";
  const digits = String(Math.abs(n));
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3);
  const grouped = rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + last3 : last3;
  return `Rs. ${n < 0 ? "-" : ""}${grouped}`;
}

// Scraped rows only. The workbook's Excel fee column is never used here: it
// does not line up with the course list row by row.
function buildFeeRows(entry, max = 8) {
  return (entry?.courses || [])
    .filter((row) => row && (row.feeDisplay || row.fee))
    .slice(0, max)
    .map((row) => ({
      name: row.name || "",
      fee: row.feeDisplay || formatINR(row.fee),
      duration: row.duration || "",
    }));
}

const chunks = [];

// Retrieval corpus is college data only. Scraped profile sections are separate
// chunks so detailed questions retrieve relevant facts without bloating every
// college summary.
for (const u of universities) {
  const fee = feesById.get(u.id);
  const feeRows = buildFeeRows(fee, 5);
  const feeText = feeRows.length
    ? feeRows.map((row) => `${row.name} — ${row.fee}${row.duration ? ` (${row.duration})` : ""}`).join("; ")
    : (fee?.fees || "").slice(0, 400);
  const summary = [
    `College: ${u.name}.`, u.location && `Location: ${u.location}.`,
    u.established && `Established: ${u.established}.`, u.type && `Type: ${u.type}.`,
    u.coEdStatus && `Co-Ed Status: ${u.coEdStatus}.`, u.minorityStatus && `Minority Status: ${u.minorityStatus}.`,
    (u.recognition || []).length && `Recognition: ${u.recognition.join(", ")}.`,
    (u.courses || []).length && `Courses: ${u.courses.join(", ")}.`,
    (u.specializations || []).length && `Specializations: ${(u.specializations || []).slice(0, 12).join(", ")}.`,
    u.scholarshipsSummary && `Scholarships: ${u.scholarshipsSummary}`,
    u.placementsSummary && `Placements: ${u.placementsSummary}`,
    feeText && `Fees: ${feeText}`,
    u.vidyavisionProfileUrl && `Profile: ${u.vidyavisionProfileUrl}`
  ].filter(Boolean).join(" ");
  chunks.push({
    type: "university",
    id: u.id,
    name: u.name,
    text: summary,
    raw: u,
    searchText: summary.toLowerCase()
  });
  // Crawled sections exist for ~18,500 colleges: indexing them would multiply
  // the retrieval corpus, so they serve the highlight tables and cards only.
  for (const detail of u.profileDetailsSource === "crawl" ? [] : u.profileDetails || []) {
    if (!detail.text) continue;
    chunks.push({
      type: "university-detail",
      id: `${u.id}-${detail.id}`,
      name: u.name,
      text: `College: ${u.name}. ${detail.title || detail.id}: ${detail.text.slice(0, 8000)}`,
      raw: u,
      searchText: `${u.name} ${u.location || ""} ${detail.title || ""} ${detail.text}`.toLowerCase()
    });
  }
  for (const program of u.profilePrograms || []) {
    const detailText = [
      `College: ${u.name}.`,
      program.course && `Course: ${program.course}.`,
      program.specialization && `Specialization: ${program.specialization}.`,
      program.duration && `Duration: ${program.duration}.`,
      program.eligibility && `Eligibility: ${program.eligibility}.`,
      program.admissionProcedure && `Admission procedure: ${program.admissionProcedure}.`,
    ].filter(Boolean).join(" ");
    chunks.push({
      type: "university-program",
      id: `${u.id}-program-${chunks.length}`,
      name: u.name,
      text: detailText,
      raw: u,
      searchText: detailText.toLowerCase(),
    });
  }
}

// Exam data chunks so dates/results/eligibility questions retrieve exams.json's
// own fields (previously the corpus had no exam entries at all).
for (const exam of exams) {
  const text = [
    `Exam: ${exam.name}.`,
    exam.fullForm && `Full form: ${exam.fullForm}.`,
    exam.conductedBy && `Conducted by: ${exam.conductedBy}.`,
    exam["for"] && `For: ${exam["for"]}.`,
    exam.category && `Category: ${exam.category}.`,
    exam.applicationStart && `Application start: ${exam.applicationStart}.`,
    exam.applicationDeadline && `Application deadline: ${exam.applicationDeadline}.`,
    exam.examDates && `Exam dates: ${exam.examDates}.`,
    exam.resultExpected && `Result expected: ${exam.resultExpected}.`,
    exam.eligibility && `Eligibility: ${exam.eligibility}.`,
    exam.vidyavisionUrl && `Details: ${exam.vidyavisionUrl}.`,
  ].filter(Boolean).join(" ");
  chunks.push({
    type: "exam",
    id: exam.id,
    // compact name ("AP EAMCET") so retrieveContext's name bonus matches the
    // way users phrase it, instead of the full "AP EAMCET / EAPCET 2026"
    name: exam.name.split("/")[0].replace(/20\d\d/, "").trim(),
    text,
    raw: exam,
    searchText: `${exam.name} ${exam.fullForm || ""} ${exam.id} ${text}`.toLowerCase(),
  });
}


const STOPWORDS = new Set([
  "the", "a", "an", "is", "are", "for", "of", "to", "in", "on", "and", "or",
  "what", "which", "how", "do", "does", "i", "me", "my", "you", "your",
  "can", "please", "tell", "about", "want", "need", "with", "get", "give"
]);

function tokenize(text) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));
}

// Inverse document frequency over the chunk corpus: matches on a rare token
// (e.g. "godavari") outweigh matches on a common one (e.g. "college"), so a
// query like "fees at GGU" ranks the GGU chunk above every other college.
const idf = (() => {
  const df = new Map();
  for (const chunk of chunks) {
    for (const token of new Set(tokenize(chunk.searchText))) df.set(token, (df.get(token) || 0) + 1);
  }
  const total = chunks.length || 1;
  return new Map([...df].map(([token, count]) => [token, Math.log(1 + total / count)]));
})();

function retrieveContext(query, maxChunks = 8) {
  const queryTokens = [...new Set(tokenize(query))];

  if (queryTokens.length === 0) {
    // No usable tokens (e.g. punctuation-only input) — don't inject arbitrary
    // chunks that have nothing to do with the query.
    return "";
  }

  const q = String(query).toLowerCase().replace(/\beapcet\b/g, "eamcet");
  const scored = chunks.map((chunk) => {
    let score = 0;
    for (const token of queryTokens) {
      if (chunk.searchText.includes(token)) score += idf.get(token) || 1;
    }
    if (chunk.name && q.includes(chunk.name.toLowerCase())) score += 6;
    return { chunk, score };
  });

  scored.sort((a, b) => b.score - a.score);
  // Only matching chunks. On a no-match query (e.g. "hello") inject NOTHING —
  // padding with arbitrary college text burns Groq's 8000 tokens/min quota.
  const selected = scored.filter((s) => s.score > 0).slice(0, maxChunks);
  return sanitizePlaceholders(selected.map((s) => s.chunk.text).join("\n"));
}

function getCompanyInfoBlock() {
  const contact = company.contact || {};
  return `${company.name} (${company.website}) - ${company.tagline}. Role: ${company.selfDescribedRole}. Services: ${(company.servicesOffered || []).slice(0, 5).join(", ")}. Contact: Phone ${contact.phone || "N/A"}, Email ${contact.email || "N/A"}.`;
}

const collegesById = new Map(universities.map((college) => [college.id, college]));

// Strip unresolved data placeholders like [Estd], [AffilUniv], etc.
function sanitizePlaceholders(text) {
  if (!text) return text;
  return String(text)
    .replace(/\[(?:Estd|AffilUniv|Affil|TotalFaculty|StudentCount|NoOfCourses|AvgRating|City|State|Pincode|CollegeName|UnivName)\]/gi, "")
    .replace(/\bThe school was established in\s+and is affiliated with\s*\.?/gi, "")
    .replace(/\bEstablished in\s+and affiliated (?:with|to)\s*\.?/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function getCollegeCard(id) {
  const college = collegesById.get(id);
  if (!college) return null;
  const fee = feesById.get(id);
  const feeRows = buildFeeRows(fee);
  const feeStatus = fee
    ? fee.status || (feeRows.length || fee.fees ? "parsed" : "none-published")
    : "unscraped";
  return {
    id: college.id, name: college.name, location: college.location, type: college.type,
    established: college.established, coEdStatus: college.coEdStatus, minorityStatus: college.minorityStatus,
    courses: (college.courses || []).slice(0, 3),
    specializations: (college.specializations || []).slice(0, 4),
    recognition: (college.recognition || []).slice(0, 2),
    scholarships: sanitizePlaceholders(college.scholarshipsSummary || ""),
    placements: sanitizePlaceholders(college.placementsSummary || ""),
    // Card shows structured fee rows only. Scraped fee prose is a paragraph,
    // so it stays in the fee answer (as a table) instead of the card.
    fees: feeRows
      .map((row) => [row.name, row.fee, row.duration && `(${row.duration})`].filter(Boolean).join(" — "))
      .join(" · "),
    feeRows,
    feeStatus,
    applyUrl: college.vidyavisionProfileUrl,
    // Short previews for the card; "See more" opens that section of the
    // college's vidyavision.com page.
    // The profile section itself (current, from the page) beats the older
    // workbook summary when there is one.
    scholarshipsPoints: summaryPoints(preferSection(sectionText(college, "sectionScholarships"), college.scholarshipsSummary)),
    placementsPoints: summaryPoints(preferSection(sectionText(college, "sectionPlacements"), college.placementsSummary)),
    links: profileLinks(college.vidyavisionProfileUrl),
    // Saved by the profile crawl; the chat route replaces it with the live
    // rating from vidyavision.com when it can.
    rating: college.rating || null,
  };
}

function sectionText(college, id) {
  const section = (college.profileDetails || []).find((detail) => detail && detail.id === id);
  return section ? String(section.text || "") : "";
}

function preferSection(section, summary) {
  return String(section || "").trim().length >= 150 ? section : summary || section;
}

function profileLinks(profileUrl) {
  const base = String(profileUrl || "").split("#")[0];
  if (!/^https:\/\/(www\.)?vidyavision\.com\/college\//i.test(base)) return null;
  return {
    profile: base,
    reviews: `${base}#sectioninfoReviewsRatings`,
    scholarships: `${base}#sectionScholarships`,
    placements: `${base}#sectionPlacements`,
  };
}

// Scraped per-course fees for one college. The legacy prose entry (older
// scrapes) stays readable until the structured scrape replaces it.
function getCollegeFeeText(id) {
  const fee = feesById.get(id);
  const rows = buildFeeRows(fee, 20);
  if (rows.length) {
    return rows
      .map((row) => [row.name, row.fee, row.duration && `(${row.duration})`].filter(Boolean).join(" — "))
      .join("\n");
  }
  return fee?.fees || "";
}

function getCollegeProfilePrograms(id) {
  const college = collegesById.get(id);
  // A workbook row is usable as a fee only when it names exactly one course with
  // one amount. Lists cannot be zipped: the course column is sorted
  // alphabetically while the fee column follows the site's own order, so pairing
  // them by position gives a course the wrong fee (e.g. DTU).
  return (college?.profilePrograms || []).map(({ fee, ...program }) => {
    const oneAmount = /^-?\d+(\.\d+)?$/.test(String(fee || "").trim());
    const oneCourse = !!program.course && !String(program.course).includes(",");
    return oneAmount && oneCourse ? { ...program, fee } : program;
  });
}

// Scraped per-course fee rows from the VidyaVision profile (name, fee, duration).
// These are the authoritative source for a fee table: one row per course, never
// inferred or zipped from aggregated cells.
function getCollegeFeeRows(id) {
  const college = collegesById.get(id);
  const fee = feesById.get(id);
  return college ? buildFeeRows(fee) : [];
}

function getCollegeWorkbookProfile(id) {
  return collegesById.get(id) || null;
}

function getCollegesWithCutoffData(exam, limit = 6) {
  const examKey = String(exam || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const rowsByCollege = new Map();
  for (const row of cutoffs) {
    const rowExam = String(row.exam || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!examKey || !rowExam.includes(examKey)) continue;
    const rows = rowsByCollege.get(row.collegeId) || [];
    rows.push(row);
    rowsByCollege.set(row.collegeId, rows);
  }

  return [...rowsByCollege.entries()]
    .map(([id, rows]) => {
      const college = collegesById.get(id);
      if (!college) return null;
      return {
        id: college.id,
        name: college.name,
        location: college.location || "",
        type: college.type || "",
        courses: [...new Set(rows.map((row) => row.program).filter(Boolean))].slice(0, 2),
        specializations: [],
        applyUrl: college.vidyavisionProfileUrl || "",
      };
    })
    .filter(Boolean)
    .slice(0, Math.max(1, Math.min(Number(limit) || 6, 10)));
}

module.exports = {
  retrieveContext,
  getCompanyInfoBlock,
  getCollegeCard,
  getCollegeFeeText,
  getCollegeProfilePrograms,
  getCollegeWorkbookProfile,
  getCollegeFeeRows,
  getCollegesWithCutoffData,
  buildFeeRows,
  formatINR,
  raw: { company, universities, cutoffs }
};
