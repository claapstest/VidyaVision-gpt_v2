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

function loadCatalog() {
  return mergeColleges(
    loadJson("universities.json"),
    loadJson("telangana-colleges.json"),
    loadJson("college-profiles.json"),
    loadJson("college-profile-data.json.gz")
  );
}

module.exports = { normalizeProfileUrl, mergeColleges, loadCatalog };
