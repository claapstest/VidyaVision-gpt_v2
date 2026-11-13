const fs = require("fs");
const path = require("path");
const { gunzipSync } = require("zlib");

const KB_DIR = path.join(__dirname, "..", "knowledge-base");

function loadJson(filename) {
  const filePath = path.join(KB_DIR, filename);
  if (!fs.existsSync(filePath)) return [];
  const contents = fs.readFileSync(filePath);
  return JSON.parse(filename.endsWith(".gz") ? gunzipSync(contents).toString("utf8") : contents.toString("utf8"));
}

function normalizeProfileUrl(url) {
  return String(url || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[\s\u00a0]+/g, "-")
    .replace(/\/+$/, "");
}

function unique(list) {
  return [...new Set((list || []).filter(Boolean))];
}

function uniqueObjects(list) {
  const byJson = new Map();
  for (const item of list || []) {
    if (item) byJson.set(JSON.stringify(item), item);
  }
  return [...byJson.values()];
}

const TEMPLATE_TOKEN = /\[[A-Za-z][A-Za-z0-9]*\]/;

// Curated records sometimes still hold the workbook's template text
// ("[COLLEGENAME]"); the imported copy of the same college has it filled in.
function preferCleanText(existingValue, incomingValue) {
  if ((!existingValue || TEMPLATE_TOKEN.test(existingValue)) && incomingValue) return incomingValue;
  return existingValue;
}

// Earlier lists are the curated sources: their id and scalar fields win, and
// the workbook only fills gaps or adds arrays. This keeps existing
// college-fees.json keys (which use the curated ids) valid.
function mergeColleges(...lists) {
  const byKey = new Map();
  for (const list of lists) {
    for (const college of list || []) {
      if (!college || !college.id) continue;
      const key = normalizeProfileUrl(college.vidyavisionProfileUrl) || `id:${college.id}`;
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, college);
        continue;
      }
      byKey.set(key, {
        ...college,
        ...existing,
        courses: unique([...(existing.courses || []), ...(college.courses || [])]),
        specializations: unique([...(existing.specializations || []), ...(college.specializations || [])]),
        recognition: unique([...(existing.recognition || []), ...(college.recognition || [])]),
        profilePrograms: uniqueObjects([...(existing.profilePrograms || []), ...(college.profilePrograms || [])]),
        sourceSheets: unique([...(existing.sourceSheets || []), ...(college.sourceSheets || [])]),
        scholarshipsSummary: preferCleanText(existing.scholarshipsSummary, college.scholarshipsSummary),
        placementsSummary: preferCleanText(existing.placementsSummary, college.placementsSummary),
        eligibility: preferCleanText(existing.eligibility, college.eligibility),
        admissionProcedure: preferCleanText(existing.admissionProcedure, college.admissionProcedure),
        profileDetails: (existing.profileDetails && existing.profileDetails.length ? existing.profileDetails : college.profileDetails) || [],
        profileText: existing.profileText || college.profileText || ""
      });
    }
  }
  return [...byKey.values()];
}

// Data from the profile crawl (scripts/scrape-college-profiles.js) only fills
// gaps: a saved star rating, and profile sections for colleges that have none.
// It never adds colleges or overwrites curated fields. Crawled sections are
// marked so the retrieval index can leave them out (they feed the highlight
// tables and card previews only).
function applyCrawledProfiles(colleges, crawled) {
  const byUrl = new Map(
    (crawled || [])
      .filter((record) => record && record.vidyavisionProfileUrl)
      .map((record) => [normalizeProfileUrl(record.vidyavisionProfileUrl), record])
  );
  if (!byUrl.size) return colleges;
  return colleges.map((college) => {
    const record = byUrl.get(normalizeProfileUrl(college.vidyavisionProfileUrl));
    if (!record) return college;
    const next = { ...college };
    if (!next.rating && record.rating) next.rating = record.rating;
    if (!(next.profileDetails || []).length && (record.profileDetails || []).length) {
      next.profileDetails = record.profileDetails;
      next.profileDetailsSource = "crawl";
    }
    return next;
  });
}

function slugId(url) {
  const slug = String(url || "").replace(/[?#].*$/, "").replace(/\/+$/, "").split("/").pop() || "";
  return slug.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
}

// Fields every college gets from the college-profile export
// (scripts/import-college-export.js). Curated values win for the fields both
// have; export-only fields (NAAC grade, ratings, facility list, durations,
// listed fees, long sections) are added as they are.
function exportFields(record) {
  return {
    shortName: record.shortName,
    naacGrade: record.naacGrade,
    exportRatings: record.ratings,
    facilitiesList: record.facilities,
    courseDurations: record.durations,
    courseFeesListed: record.fees,
    exportEligibility: record.eligibility,
    exportAdmissionProcedure: record.admissionProcedure,
    contentKey: record.contentSections && record.contentSections.length ? record.key : "",
    contentSections: record.contentSections || [],
    exportSource: record.source,
  };
}

function applyCollegeExport(colleges, exported) {
  if (!exported || !exported.length) return colleges;
  const byKey = new Map(exported.map((record) => [record.key || normalizeProfileUrl(record.url), record]));
  const used = new Set();
  const ids = new Set(colleges.map((college) => college.id));
  const merged = colleges.map((college) => {
    const key = normalizeProfileUrl(college.vidyavisionProfileUrl);
    const record = byKey.get(key);
    if (!record) return college;
    used.add(key);
    return {
      ...college,
      ...exportFields(record),
      state: college.state || record.state,
      district: college.district || record.district,
      location: college.location || [record.district, record.state].filter(Boolean).join(", "),
      established: college.established || record.established,
      type: college.type || record.type,
      coEdStatus: college.coEdStatus || record.coEdStatus,
      minorityStatus: college.minorityStatus || record.minorityStatus,
      recognition: unique([...(college.recognition || []), ...(record.recognitions || [])]),
      courses: unique([...(college.courses || []), ...(record.courses || [])]),
      specializations: unique([...(college.specializations || []), ...(record.specializations || [])]),
    };
  });
  // Colleges that only the export has.
  for (const [key, record] of byKey) {
    if (used.has(key)) continue;
    let id = slugId(record.url) || `college-${ids.size + 1}`;
    while (ids.has(id)) id = `${id}-2`;
    ids.add(id);
    merged.push({
      id,
      name: record.name,
      location: [record.district, record.state].filter(Boolean).join(", "),
      state: record.state,
      district: record.district,
      established: record.established,
      type: record.type,
      coEdStatus: record.coEdStatus,
      minorityStatus: record.minorityStatus,
      recognition: record.recognitions || [],
      courses: record.courses || [],
      specializations: record.specializations || [],
      scholarshipsSummary: "",
      placementsSummary: "",
      vidyavisionProfileUrl: record.url,
      ...exportFields(record),
    });
  }
  return merged;
}

function loadCatalog() {
  const merged = mergeColleges(
    loadJson("universities.json"),
    loadJson("telangana-colleges.json"),
    loadJson("college-profiles.json"),
    loadJson("college-profile-data.json.gz")
  );
  const exported = loadJson("college-export.json.gz");
  const withExport = applyCollegeExport(merged, Array.isArray(exported) ? exported : exported.colleges || []);
  return applyCrawledProfiles(withExport, loadJson("college-profiles-scraped.json.gz"));
}

module.exports = { normalizeProfileUrl, mergeColleges, applyCrawledProfiles, applyCollegeExport, loadCatalog };
