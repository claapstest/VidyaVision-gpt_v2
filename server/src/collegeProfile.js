// Answers that show a college's complete data from the college-profile export:
// - buildProfileAnswer: every structured field (key details, all nine student
//   ratings, courses, specializations, durations, listed fees) plus a short
//   preview of each long section;
// - buildSectionAnswer: one long section in full (about, admissions,
//   placements, scholarships, faculty, facilities, rankings, eligibility,
//   admission procedure, courses).

const SECTION_LABELS = {
  about: "Overview",
  admissions: "Admissions",
  admissionProcedure: "Admission procedure",
  eligibility: "Eligibility",
  courses: "Courses",
  placements: "Placements",
  scholarships: "Scholarships",
  faculty: "Faculty",
  facilities: "Facilities",
  rankings: "Rankings",
};

// Question -> section, or "" for a general question about the college.
const SECTION_PATTERNS = [
  ["admissionProcedure", /admission procedure/i],
  ["eligibility", /\beligib\w*|qualification|who can (?:apply|join)\b/i],
  ["admissions", /\badmissions?\b|how (?:to|can i|do i) (?:get|take) (?:admission|a seat)|apply to|application process|management quota|nri quota|direct admission/i],
  ["placements", /\bplacements?\b|\bpackages?\b|\brecruit\w*|compan(?:y|ies) (?:visit|come)|\blpa\b|highest salary|average salary|\bplaced\b/i],
  ["scholarships", /scholarships?|fee waiver|financial aid|fee concession/i],
  ["faculty", /\bfaculty\b|professors?|teachers?|teaching staff/i],
  ["courses", /\bcourses?\b|specializ\w*|\bbranch(?:es)?\b|programs? offered|programmes?|\bduration\b|which degrees/i],
  ["about", /\boverview of\b|\bhistory of\b|\babout (?:the )?(?:college|university|institute)\b|more about|\bintroduction\b/i],
  ["facilitiesFull", /(?:full|complete|detailed|all|more)\s+facilit\w*\s+details|facilities details/i],
  ["rankingsFull", /(?:full|complete|detailed|all|more)\s+rank\w*\s+details|rankings details/i],
];

function questionSection(message) {
  const text = String(message || "");
  for (const [key, re] of SECTION_PATTERNS) if (re.test(text)) return key;
  return "";
}

function cell(value) {
  return String(value == null || value === "" ? "—" : value).replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ").trim();
}

function table(headers, rows) {
  return [`| ${headers.map(cell).join(" | ")} |`, `| ${headers.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.map(cell).join(" | ")} |`)].join("\n");
}

const RATING_ROWS = [
  ["overall", "Overall"],
  ["infrastructure", "Infrastructure"],
  ["faculty", "Faculty"],
  ["placements", "Placements"],
  ["campusFacilities", "Campus facilities"],
  ["campus", "Campus"],
  ["campusLife", "Campus life"],
  ["exposure", "Industry exposure"],
  ["affordability", "Affordability (fees)"],
];

// The export's ratings in the shape the card and the Reviews table use.
function exportRating(college) {
  const r = college && college.exportRatings;
  if (!r || r.overall == null) return null;
  const categories = {};
  for (const [key] of RATING_ROWS) if (r[key] != null) categories[key] = r[key];
  return {
    value: r.overall,
    count: (r.recommends || 0) + (r.notRecommends || 0),
    recommends: r.recommends || 0,
    notRecommends: r.notRecommends || 0,
    categories,
    placeholder: !!r.placeholder,
    source: "export",
  };
}

// Plain text of a markdown section (for the highlight tables' parsers).
function markdownToText(markdown) {
  return String(markdown || "")
    .replace(/^\|?\s*-{3}.*$/gm, "")
    .replace(/^\|(.*)\|$/gm, (row, inner) => `${inner.split(/(?<!\\)\|/).map((c) => c.trim()).filter(Boolean).join(", ")}.`)
    .replace(/\*\*/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^- /gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

// The college with its long export sections added as profile sections where
// it has none of its own, so the highlight tables (rankings, facilities, …)
// and the card previews can read them.
function withExportContent(college, content) {
  if (!college || !content) return college;
  const ids = {
    rankings: "sectionRankings",
    facilities: "sectioninfoFacilities",
    scholarships: "sectionScholarships",
    placements: "sectionPlacements",
    admissions: "sectionAdmissions",
  };
  const details = [...(college.profileDetails || [])];
  for (const [key, id] of Object.entries(ids)) {
    if (!content[key] || details.some((d) => d && d.id === id)) continue;
    details.push({ id, title: "", text: markdownToText(content[key]) });
  }
  return { ...college, profileDetails: details };
}

// First paragraphs of a markdown text, ending on a paragraph boundary.
function preview(markdown, maxChars = 260) {
  const paragraphs = String(markdown || "").split(/\n{2,}/).map((p) => p.trim()).filter((p) => p && !p.startsWith("|") && !/^\*\*[^*]+\*\*$/.test(p));
  const first = (paragraphs[0] || "").replace(/^- /, "");
  if (first.length <= maxChars) return first;
  const cut = first.slice(0, maxChars);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(". ") + 1, cut.lastIndexOf(" "))).trim()}…`;
}

function joinList(items, max = 60) {
  const list = (items || []).filter(Boolean);
  return list.length > max ? `${list.slice(0, max).join(", ")} … (+${list.length - max} more)` : list.join(", ");
}

function coursesTable(college) {
  const rows = [];
  if ((college.courses || []).length) rows.push(["Courses offered", joinList(college.courses, 200)]);
  if ((college.specializations || []).length) rows.push(["Specializations", joinList(college.specializations, 200)]);
  if ((college.courseDurations || []).length) rows.push(["Course durations", college.courseDurations.join(", ")]);
  if ((college.courseFeesListed || []).length) rows.push(["Fees listed", college.courseFeesListed.join(", ")]);
  return rows.length ? table(["Courses", "Details"], rows) : "";
}

function ratingsBlock(college, rating) {
  const r = rating || exportRating(college);
  if (!r) return "";
  if (r.placeholder) {
    return "No student ratings yet — VidyaVision shows a starting 4 / 5 until students review this college.";
  }
  const rows = RATING_ROWS.filter(([key]) => r.categories && r.categories[key] != null).map(([key, label]) => [label, `${Number(r.categories[key]).toFixed(1)} / 5`]);
  if (!rows.length && r.value != null) rows.push(["Overall", `${Number(r.value).toFixed(1)} / 5`]);
  const recs = r.recommends != null ? r.recommends : null;
  if (recs != null) rows.push(["Students who recommend it", `${recs} recommend · ${r.notRecommends || 0} don't`]);
  else if (r.count != null) rows.push(["Reviews", String(r.count)]);
  return table(["Student ratings", "Score"], rows);
}

// Every structured field, then a short preview of each long section.
function buildProfileAnswer(college, content = {}, rating = null) {
  const name = college.shortName && college.shortName.toLowerCase() !== college.name.toLowerCase() ? `${college.name} (${college.shortName})` : college.name;
  const details = [
    ["Location", college.location || [college.district, college.state].filter(Boolean).join(", ")],
    ["Established", college.established],
    ["College type", college.type],
    ["Affiliated to", college.affiliatedTo],
    ["Co-ed status", college.coEdStatus],
    ["Minority status", college.minorityStatus],
    ["NAAC grade", college.naacGrade || "Not listed"],
    ["Recognitions", joinList((college.recognition || []).filter((r) => r.length < 80))],
    ["Facilities", joinList(college.facilitiesList)],
  ].filter(([, v]) => v != null && String(v).trim() !== "");

  const parts = [`**${name}**`, `**Key details**\n\n${table(["Detail", "Value"], details)}`];
  const ratings = ratingsBlock(college, rating);
  if (ratings) parts.push(`**Student ratings**\n\n${ratings}`);
  const courses = coursesTable(college);
  if (courses) parts.push(`**Courses**\n\n${courses}`);
  if ((college.courseFeesListed || []).length) {
    parts.push(`The profile lists these fees without saying which course each belongs to — ask "Fees at ${college.name}" for the course-wise fee table.`);
  }

  const more = [];
  const eligibility = college.exportEligibility || college.eligibility;
  if (eligibility) more.push(["eligibility", eligibility]);
  for (const key of ["about", "admissions", "placements", "scholarships", "faculty", "facilities", "rankings"]) {
    if (content[key]) more.push([key, content[key]]);
  }
  if (more.length) {
    parts.push(
      `**More about ${college.name}**\n\n${more
        .map(([key, text]) => `- ${SECTION_LABELS[key]}: ${preview(text, 200)}`)
        .join("\n")}`
    );
    parts.push(`Ask for any of these in full, e.g. "${SECTION_LABELS[more[0][0]]} of ${college.name}".`);
  }
  if (college.vidyavisionProfileUrl) parts.push(`Full profile: [${college.name} on vidyavision.com](${college.vidyavisionProfileUrl})`);

  const suggestions = more.map(([key]) => sectionSuggestion(key, college.name)).slice(0, 4);
  return { text: parts.join("\n\n"), suggestions };
}

function sectionSuggestion(key, name) {
  const phrases = {
    about: `Overview of ${name}`,
    admissions: `Admissions at ${name}`,
    admissionProcedure: `Admission procedure at ${name}`,
    eligibility: `Eligibility at ${name}`,
    courses: `Courses at ${name}`,
    placements: `Placements at ${name}`,
    scholarships: `Scholarships at ${name}`,
    faculty: `Faculty at ${name}`,
    facilities: `Full facilities details of ${name}`,
    rankings: `Full rankings details of ${name}`,
  };
  return phrases[key];
}

// One section in full, or null when the college has no data for it.
function buildSectionAnswer(college, content = {}, section) {
  const key = section === "facilitiesFull" ? "facilities" : section === "rankingsFull" ? "rankings" : section;
  let body = "";
  if (key === "courses") body = coursesTable(college);
  else if (key === "eligibility") body = college.exportEligibility || college.eligibility || "";
  else if (key === "admissionProcedure") body = college.exportAdmissionProcedure || college.admissionProcedure || "";
  else if (key === "admissions") {
    body = [content.admissions, college.exportAdmissionProcedure && `**Admission procedure**\n\n${college.exportAdmissionProcedure}`].filter(Boolean).join("\n\n");
  } else body = content[key] || "";
  if (!String(body).trim()) return null;

  const others = ["about", "admissions", "placements", "scholarships", "faculty", "facilities", "rankings"]
    .filter((k) => k !== key && content[k])
    .map((k) => sectionSuggestion(k, college.name));
  const source = college.vidyavisionProfileUrl ? `\n\nSource: [${college.name} on vidyavision.com](${college.vidyavisionProfileUrl})` : "";
  return {
    text: `**${SECTION_LABELS[key]} — ${college.name}**\n\n${body}${source}`,
    suggestions: others.slice(0, 4),
  };
}

module.exports = {
  questionSection,
  buildProfileAnswer,
  buildSectionAnswer,
  exportRating,
  withExportContent,
  markdownToText,
  SECTION_LABELS,
};
