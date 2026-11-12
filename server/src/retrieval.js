const HINGLISH = {
  kitna: "how much",
  kitne: "how many",
  chahiye: "chahiye",
  bhai: "",
  kaise: "how",
  kya: "what",
  "fee structure": "fees",
};

function normalizeHinglish(text) {
  let s = String(text || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  for (const [k, v] of Object.entries(HINGLISH)) {
    s = s.replace(new RegExp("\\b" + k + "\\b", "g"), v).replace(/\s+/g, " ").trim();
  }
  return s.replace(/\beapcet\b/g, "eamcet");
}

function classifyIntent(text) {
  const t = normalizeHinglish(text);
  // Predictor functionality removed per client: no gate-predictor or
  // admission-chances intents — score/chance questions fall through to the
  // cutoffs/exams/general intents below (cutoff info is still answerable).
  if (/(\bvs\b|versus|compare|compared? to|fee difference|which .* or .*college|better (placements?|facilit\w*|colleges?|nirf|rank\w*))/.test(t) && /(college|universit|institute|placement|facilit|fee|nirf|rank)/.test(t)) {
    return { intent: "compare", confidence: 0.9 };
  }
  if (/(eapcet|eamcet)/.test(t) && /(colleges?|universit\w*|institutes?)/.test(t)) {
    return { intent: "top-colleges", confidence: 0.8 };
  }
  if (/(top|best)\s+(\w+\s+)?(colleges?|universit|institutes?|b\s*tech|mba|medical)/.test(t) || /(colleges?|universit\w*)\s+in\s+[a-z]/.test(t)) {
    return { intent: "top-colleges", confidence: 0.8 };
  }
  if (/(counsel|callback|call me|connect.*counselor|advisor)/.test(t)) {
    return { intent: "counselling", confidence: 0.9 };
  }
  if (/(placement|package|lpa|recruit)/.test(t)) return { intent: "placements", confidence: 0.8 };
  if (/(scholarship|fee waiver|financial aid)/.test(t)) return { intent: "scholarships", confidence: 0.8 };
  if (/(facilit)/.test(t)) return { intent: "facility", confidence: 0.85 };
  if (/(fee|tuition|charge|cost|how much)/.test(t)) return { intent: "fees", confidence: 0.8 };
  if (/(admission|apply|eligibility|quota)/.test(t)) return { intent: "admissions", confidence: 0.7 };
  if (/(hostel|wifi|lab|transport|sports)/.test(t)) return { intent: "facility", confidence: 0.7 };
  if (/(cutoff|closing rank|opening rank)/.test(t)) return { intent: "cutoffs", confidence: 0.7 };
  if (/(exam|eamcet|jee|neet|icet|syllabus|pattern|dates)/.test(t)) return { intent: "exams", confidence: 0.6 };
  if (
    detectCourse(t) &&
    (/(which|what|top|best|list|suggest|recommend|give|show|find|get|name|need|want)\b[\s\S]*?(colleges?|universit\w*|institutes?)/.test(t) ||
      // "colleges for b.tech" / "colleges offering mba" name no verb at all
      /colleges?\s+(for|in|offering|with)\b/.test(t))
  ) {
    return { intent: "top-colleges", confidence: 0.75 };
  }
  if (detectEngineeringBranch(t) && /(colleges?|universit\w*|institutes?)/.test(t) && !findColleges(t).length) {
    return { intent: "top-colleges", confidence: 0.75 };
  }
  // "b.tech colleges", "engineering colleges": a course plus a plural college
  // noun, with no college named in the question, is a browse request.
  if (detectCourse(t) && /(colleges?|institutes?)/.test(t) && !findColleges(t).length) {
    return { intent: "top-colleges", confidence: 0.7 };
  }
  return { intent: "general", confidence: 0.4 };
}

// Maps a course name in the user's question to the labels that appear in the
// knowledge base's course lists, so "best MBA colleges" filters on MBA rather
// than returning whichever colleges happen to be first.
const COURSE_FILTERS = [
  { label: "MBA", query: /\bmba\b|business administration|business management|management studies/, course: /master of business administration|executive mba|post graduate diploma in management|business management|bba\s*\+\s*mba/i },
  { label: "BBA", query: /\bbba\b/, course: /bachelor of business administration|\bbba\b/i },
  { label: "MCA", query: /\bmca\b/, course: /master of computer applications|integrated mca/i },
  { label: "BCA", query: /\bbca\b/, course: /bachelor of computer applications/i },
  { label: "M.Tech", query: /\bm\.?\s?tech\b|mtech/, course: /master of engineering|m\.tech/i },
  { label: "B.Tech", query: /\bb\.?\s?tech\b|btech|\bengineering\b/, course: /bachelor of engineering/i },
  { label: "M.Pharmacy", query: /\bm\.?\s?pharm/, course: /master of pharmacy/i },
  { label: "Pharma.D", query: /pharm\.?\s?d\b/, course: /doctor of pharmacy/i },
  { label: "B.Pharmacy", query: /pharm/, course: /bachelor of pharmacy/i },
  { label: "Law", query: /\blaw\b|\bllb\b|\bllm\b/, course: /\blaw\b|\bllb\b|\bllm\b/i },
  { label: "MBBS", query: /mbbs|\bmedicine\b/, course: /bachelor of medicine/i },
  { label: "Nursing", query: /nursing/, course: /nursing/i },
  { label: "Physiotherapy", query: /physiotherap/, course: /physiotherapy/i },
  { label: "M.Sc", query: /\bm\.?\s?sc\b/, course: /master of science|m\.sc/i },
  { label: "B.Sc", query: /\bb\.?\s?sc\b/, course: /bachelor of science|b\.sc/i },
  { label: "B.Com", query: /\bb\.?\s?com\b|commerce/, course: /commerce/i },
  { label: "BA", query: /\bba\b|\barts\b/, course: /bachelor of arts/i },
  { label: "Architecture", query: /architect/, course: /architecture/i },
  { label: "Hotel Management", query: /hotel|hospitality/, course: /hotel|hospitality/i },
  { label: "Agriculture", query: /agri/, course: /agriculture/i },
  { label: "Design", query: /design/, course: /design/i },
];

const ENGINEERING_BRANCH_ALIASES = [
  { label: "Artificial Intelligence and Machine Learning", query: /\baiml\b|\bai\s*(?:(?:and|&)\s*)?ml\b|artificial intelligence|machine learning/, terms: ["artificial intelligence", "machine learning", "ai ml"] },
  { label: "Data Science", query: /\bdata science\b/, terms: ["data science"] },
  { label: "Computer Science and Engineering", query: /\bcse\b|computer science/, terms: ["computer science"] },
  { label: "Computer Science and Business Systems", query: /\bcsbs\b|computer science and business systems/, terms: ["computer science and business systems"] },
  { label: "Electronics and Communication Engineering", query: /\bece\b|electronics and communication|electronics communication/, terms: ["electronics and communication", "electronics communication"] },
  { label: "Electrical and Electronics Engineering", query: /\beee\b|electrical and electronics/, terms: ["electrical and electronics"] },
  { label: "Information Technology", query: /\binformation technology\b|\bit\s+(?:branch|engineering|colleges?)\b/, terms: ["information technology"] },
  { label: "Civil Engineering", query: /\bcivil\b/, terms: ["civil engineering", "civil"] },
  { label: "Mechanical Engineering", query: /\bmechanical\b/, terms: ["mechanical engineering", "mechanical"] },
  { label: "Electrical Engineering", query: /\belectrical\b/, terms: ["electrical engineering", "electrical"] },
  { label: "Electronics Engineering", query: /\belectronics\b/, terms: ["electronics"] },
  { label: "Chemical Engineering", query: /\bchemical\b/, terms: ["chemical engineering", "chemical"] },
  { label: "Aerospace Engineering", query: /\baerospace\b/, terms: ["aerospace"] },
  { label: "Aeronautical Engineering", query: /\baeronautical\b/, terms: ["aeronautical"] },
  { label: "Automobile Engineering", query: /\bautomobile\b|\bautomotive\b/, terms: ["automobile", "automotive"] },
  { label: "Biotechnology", query: /\bbiotech(?:nology)?\b/, terms: ["biotechnology", "biotech"] },
  { label: "Biomedical Engineering", query: /\bbiomedical\b/, terms: ["biomedical"] },
  { label: "Instrumentation Engineering", query: /\binstrumentation\b/, terms: ["instrumentation"] },
  { label: "Mechatronics", query: /\bmechatronics\b/, terms: ["mechatronics"] },
  { label: "Robotics", query: /\brobotics\b/, terms: ["robotics"] },
  { label: "Agricultural Engineering", query: /\bagricultural engineering\b|\bagriculture engineering\b/, terms: ["agricultural engineering", "agriculture engineering"] },
  { label: "Petroleum Engineering", query: /\bpetroleum\b/, terms: ["petroleum"] },
  { label: "Mining Engineering", query: /\bmining\b/, terms: ["mining"] },
  { label: "Metallurgical Engineering", query: /\bmetallurg(?:y|ical)\b/, terms: ["metallurgy", "metallurgical"] },
  { label: "Textile Engineering", query: /\btextile\b/, terms: ["textile"] },
];

function normalizeBranchText(text) {
  return String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

function detectEngineeringBranch(text) {
  const query = normalizeBranchText(normalizeHinglish(text));
  for (const branch of ENGINEERING_BRANCH_ALIASES) {
    if (branch.query.test(query)) return branch;
  }

  // Match other branches by their full catalog label, so new specializations
  // added to the knowledge base work without adding another hard-coded alias.
  const specializations = [...new Set(kbUniversities().flatMap((u) => u.specializations || []))]
    .filter((name) => /engineering|computer science|information technology|data science|artificial intelligence|electronics|electrical|mechanical|civil|chemical|aerospace|aeronautical|automobile|automotive|biotechnology|biomedical|instrumentation|mechatronics|robotics|petroleum|mining|metallurgy|textile/i.test(name))
    .sort((a, b) => b.length - a.length);
  for (const label of specializations) {
    const normalizedLabel = normalizeBranchText(label);
    if (normalizedLabel.length > 4 && normalizedLabel !== "engineering" && normalizedLabel !== "technology" && query.includes(normalizedLabel)) {
      return { label, terms: [normalizedLabel] };
    }
  }
  return null;
}

// Returns { label, course } for the first course named in the text, else null.
function detectCourse(text) {
  const t = normalizeHinglish(text);
  for (const f of COURSE_FILTERS) {
    if (f.query.test(t)) return f;
  }
  return null;
}

function extractLocation(text) {
  const match = String(text || "").match(/\bin\s+([a-z][a-z\s]{1,40})/i);
  if (!match) return "";
  return match[1].split(/\b(?:for|with|offering|speciali[sz]\w*|to|under|and|having)\b/i)[0].trim();
}

function getPreviousCollegeLocation(history) {
  for (let i = (history || []).length - 1; i >= 0; i--) {
    const message = history[i];
    if (message.role !== "user") continue;
    if (classifyIntent(message.content).intent !== "top-colleges") return "";
    return extractLocation(message.content);
  }
  return "";
}

function kbUniversities() {
  try {
    return require("./knowledgeBase").raw.universities || [];
  } catch {
    return [];
  }
}

function normName(s) {
  return String(s || "").toLowerCase();
}

// Punctuation-insensitive form so "VIT-AP" (KB) matches "vit ap" (typed query)
// and "SRM University, AP" matches "srm university ap".
function squash(s) {
  return normName(s).replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

// Finds up to `limit` KB colleges mentioned in the text. Never invents:
// returns only matched entries. Used by compare and by the college-info card.
function findColleges(text, limit = 2) {
  const raw = normalizeHinglish(text);
  const t = raw
    .replace(/\b(compare|comparison|versus|vs|better|best|between|the|colleges?|universit\w*|institutes?|placements?|facility|facilities|fees?|tuition|cost|nirf|ranking|rankings?|which|what|is|are|has|have|with|for|and|or|difference|differ|about|details?|courses?|specializations?|scholarships?|hostel|admissions?|cutoffs?|tell|me|give|more|info|information|reviews?|ratings?|naac|grades?|faqs?|recogni[sz]\w*|accredit\w*|approvals?|infrastructure|amenities|frequently|asked|questions?)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const unis = kbUniversities();
  const GENERIC = new Set(["university", "universities", "college", "colleges", "institute", "school", "technology", "engineering", "andhra", "pradesh", "telangana", "hyderabad"]);
  // Whole-word matching: a substring test would let "and" match inside "andhra".
  const qWords = new Set(t.split(/\s+/).filter(Boolean));
  // Full-name phrase bonus is checked against the unstripped text, so
  // "Compare X University and Y University" still honours the exact names.
  const rawPadded = ` ${squash(raw)} `;
  const scored = unis
    .map((u) => {
      const hay = normName([u.name, u.location, u.id].join(" "));
      const tokens = [...new Set(hay.split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !GENERIC.has(w)))];
      let hits = 0;
      let longest = 0;
      for (const tok of tokens) {
        if (qWords.has(tok)) {
          hits += 1;
          longest = Math.max(longest, tok.length);
        }
      }
      // An exact full-name match wins; when two full names match ("GITAM
      // University" inside "GITAM University, Hyderabad") the longer, more
      // specific name wins.
      if (hay && rawPadded.includes(` ${squash(u.name)} `)) hits += 100 + squash(u.name).length;
      return { u, hits, coverage: tokens.length ? hits / tokens.length : 0, longest };
    })
    .filter((s) => s.hits >= 2 || s.longest >= 5)
    .sort((a, b) => b.hits - a.hits || b.longest - a.longest || b.coverage - a.coverage);
  const picked = [];
  for (const s of scored) {
    if (picked.length >= limit) break;
    if (!picked.some((p) => p.u.id === s.u.id)) picked.push(s);
  }
  return picked.map((s) => collegeCard(s.u));
}

function collegeCard(u) {
  return {
    id: u.id,
    name: u.name,
    location: u.location || "",
    type: u.type || "",
    established: u.established || null,
    courses: (u.courses || []).slice(0, 3),
    recognition: (u.recognition || []).slice(0, 3),
    applyUrl: u.vidyavisionProfileUrl || "",
  };
}

// Finds up to 2 distinct KB colleges mentioned in a compare query.
// Never invents: returns only matched entries plus names it could not match.
function compareColleges(text) {
  const picked = findColleges(text, 2);
  const fields = [
    { key: "type", label: "Type" },
    { key: "location", label: "Location" },
    { key: "established", label: "Established" },
  ];
  return {
    colleges: picked,
    fields,
    // ponytail: fee/rank rows omitted until KB carries them; widget shows profile links instead
  };
}

// Filters KB by location/type/course substring. No ranking invented;
// callers must label results as explore lists, never "top ranked".
function topColleges({ location, type, course, courseRe, specializationTerms, limit } = {}) {
  const unis = kbUniversities();
  const loc = normName(location);
  const typ = normName(type);
  const crs = normName(course);
  return unis
    .filter((u) => {
      if (loc && !normName(u.location).includes(loc)) return false;
      if (typ && !normName(u.type).includes(typ)) return false;
      if (crs && !(u.courses || []).some((c) => normName(c).includes(crs))) return false;
      if (courseRe && !(u.courses || []).some((c) => courseRe.test(c))) return false;
      if (specializationTerms && !specializationTerms.some((term) =>
        (u.specializations || []).some((specialization) =>
          normalizeBranchText(specialization).includes(normalizeBranchText(term))
        )
      )) return false;
      return true;
    })
    .slice(0, Math.max(1, Number(limit) || 6))
    .map((u) => ({
      id: u.id,
      name: u.name,
      location: u.location || "",
      type: u.type || "",
      established: u.established || null,
      coEdStatus: u.coEdStatus || "",
      minorityStatus: u.minorityStatus || "",
      recognition: (u.recognition || []).slice(0, 3),
      courses: (u.courses || []).slice(0, 2),
      specializations: specializationTerms
        ? (u.specializations || []).filter((specialization) =>
          specializationTerms.some((term) =>
            normalizeBranchText(specialization).includes(normalizeBranchText(term))
          )
        ).slice(0, 2)
        : [],
      applyUrl: u.vidyavisionProfileUrl || "",
    }));
}

function detectCourseInOrder(text) {
  const normalized = normalizeHinglish(text);
  const matches = COURSE_FILTERS
    .map((filter) => {
      const match = filter.query.exec(normalized);
      return match ? { filter, index: match.index } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.index - b.index);
  return matches.length ? matches[0].filter : null;
}

function findSimilarColleges(collegeId, query, limit = 2) {
  const colleges = kbUniversities();
  const current = colleges.find((college) => college.id === collegeId);
  if (!current) return { course: "", colleges: [] };

  const requestedCourse = detectCourseInOrder(query);
  const requestedBranch = detectEngineeringBranch(query);
  const requestedLimit = Math.max(1, Math.min(Number(limit) || 2, 2));
  // A college in the same district is a better "similar" pick than a distant
  // one that only happens to share the course.
  const preferredLocation = normName(extractLocation(query)) || normName(current.location);
  const localFirst = (a, b) =>
    Number(Boolean(preferredLocation) && normName(b.location).includes(preferredLocation)) -
    Number(Boolean(preferredLocation) && normName(a.location).includes(preferredLocation));
  let matches;

  if (requestedCourse || requestedBranch) {
    const courseRe = requestedBranch && requestedCourse?.label === "B.Tech"
      ? null
      : requestedCourse?.course || null;
    matches = topColleges({
      courseRe,
      specializationTerms: requestedBranch ? requestedBranch.terms : null,
      limit: colleges.length,
    })
      .filter((college) => college.id !== collegeId)
      .sort(localFirst)
      .slice(0, requestedLimit);
  } else {
    const currentCourseFilters = [...new Set(
      (current.courses || [])
        .map((course) => detectCourseInOrder(course))
        .filter(Boolean)
        .map((filter) => filter.label)
    )];
    const courseFilters = currentCourseFilters
      .map((label) => COURSE_FILTERS.find((filter) => filter.label === label))
      .filter(Boolean);
    matches = colleges
      .filter((college) => college.id !== collegeId)
      .map((college) => {
        const matchedCourses = courseFilters.filter((filter) =>
          (college.courses || []).some((course) => filter.course.test(course))
        );
        return { college, score: matchedCourses.length };
      })
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .map(({ college }) => ({
        id: college.id,
        name: college.name,
        location: college.location || "",
        type: college.type || "",
        courses: (college.courses || []).slice(0, 2),
        specializations: [],
        applyUrl: college.vidyavisionProfileUrl || "",
      }))
      .sort(localFirst)
      .slice(0, requestedLimit);
  }

  return {
    course: requestedBranch?.label || requestedCourse?.label || "",
    colleges: matches,
  };
}

module.exports = {
  normalizeHinglish,
  classifyIntent,
  compareColleges,
  findColleges,
  topColleges,
  findSimilarColleges,
  detectCourse,
  detectEngineeringBranch,
  extractLocation,
  getPreviousCollegeLocation,
};
