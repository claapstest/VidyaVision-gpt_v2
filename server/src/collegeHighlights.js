// College "highlights" tables: NIRF and other rankings, NAAC accreditation,
// recognitions, reviews, facilities and FAQs.
//
// Everything comes from the college record itself: the `recognition` list
// (every college) and the scraped VidyaVision profile sections in
// `profileDetails` (Rankings, Recognitions, Facilities, Reviews & Ratings,
// FAQs). Nothing is inferred: a section with no data says so in its table.

const { CATEGORY_LABELS } = require("./vidyavisionPage");

const NOT_LISTED = "Not listed on the VidyaVision profile";

const SECTION_IDS = {
  rankings: "sectionRankings",
  recognitions: "sectioninfoinfoRecognitions",
  facilities: "sectioninfoFacilities",
  reviews: "sectioninfoReviewsRatings",
  faqs: "sectionFAQs",
};

// Which tables a question asks for.
const SECTION_PATTERNS = {
  rankings: /\bnirf\b|\brank(?:s|ed|ing|ings)?\b|\bqs\b|times higher/i,
  naac: /\bnaac\b|accredit|\bgrade\b/i,
  recognitions: /recogni[sz]|approv|accredit|affiliat|\baicte\b|\bugc\b|\bnba\b/i,
  reviews: /\breviews?\b|\bratings?\b|\brated\b|feedback|student opinion/i,
  facilities: /facilit|infrastructure|amenit|\bhostels?\b|\blibrary\b|\bcampus\b|wi-?fi|\bgym\b|canteen|cafeteria|\bsports\b|\blabs?\b/i,
  faqs: /\bfaqs?\b|frequently asked|common questions/i,
};

const SECTION_TITLES = {
  rankings: "NIRF & other rankings",
  naac: "NAAC accreditation",
  recognitions: "Recognitions & approvals",
  reviews: "Reviews & ratings",
  facilities: "Facilities",
  faqs: "FAQs",
};

const BODY_NAMES = {
  AICTE: "All India Council for Technical Education",
  UGC: "University Grants Commission",
  NAAC: "National Assessment and Accreditation Council",
  NBA: "National Board of Accreditation",
  PCI: "Pharmacy Council of India",
  NCTE: "National Council for Teacher Education",
  COA: "Council of Architecture",
  BCI: "Bar Council of India",
  NMC: "National Medical Commission",
  MCI: "Medical Council of India",
  DCI: "Dental Council of India",
  INC: "Indian Nursing Council",
  AIU: "Association of Indian Universities",
  ICAR: "Indian Council of Agricultural Research",
  NCVT: "National Council for Vocational Training",
  RCI: "Rehabilitation Council of India",
  CCIM: "Central Council of Indian Medicine",
  CCH: "Central Council of Homoeopathy",
  VCI: "Veterinary Council of India",
  AYUSH: "Ministry of AYUSH",
  DEB: "Distance Education Bureau",
  NCHMCT: "National Council for Hotel Management and Catering Technology",
};

// ---- text helpers -----------------------------------------------------------

function cleanText(text, title) {
  let t = String(text || "")
    .replace(/''/g, "'")
    .replace(/\s+/g, " ")
    .replace(/\s*Read More\s*$/i, "")
    .trim();
  const head = String(title || "").replace(/\s+/g, " ").trim();
  if (head && t.toLowerCase().startsWith(head.toLowerCase())) t = t.slice(head.length).trim();
  return t;
}

function rawSectionText(college, key) {
  const id = SECTION_IDS[key];
  const section = (college?.profileDetails || []).find((d) => d && d.id === id);
  return section ? cleanText(section.text, section.title) : "";
}

// ---- boilerplate filter ------------------------------------------------------
// Many scraped profiles are filled from a template: the same sentence, with
// only the college name swapped (and sometimes empty slots such as
// "affiliated with ,"), appears on hundreds of colleges. Those sentences are
// not facts about the college, so they never reach a table.
const BOILERPLATE_MIN_COLLEGES = 20;
// Empty template slots, plus template wording that is reworded per college
// (so the repeat count alone misses it).
const TEMPLATE_GAP_RE = /\bin\s*,|\bwith\s*,|\bas a\s*,|\bestablished in as\b|\bcollegewebsite\b|\bcollegeratings\b|\bcategorized as a\s*,|affiliated with\s*\.|features prominently in nirf within top|secures impressive rankings in/i;
let boilerplateIndex = null;

function normSentence(sentence, college) {
  return String(sentence || "").split(college?.name || "\u0000").join("X").replace(/\s+/g, " ").trim().toLowerCase();
}

function corpusColleges() {
  try {
    // Shares the catalog the knowledge base already loaded (no second copy).
    return require("./knowledgeBase").raw.universities || [];
  } catch (e) {
    return [];
  }
}

function getBoilerplateIndex() {
  if (boilerplateIndex) return boilerplateIndex;
  const counts = {};
  for (const key of Object.keys(SECTION_IDS)) counts[key] = new Map();
  counts.faqPairs = new Map();
  for (const college of corpusColleges()) {
    if (!(college.profileDetails || []).length) continue;
    for (const key of Object.keys(SECTION_IDS)) {
      const seen = new Set(sentences(rawSectionText(college, key)).map((s) => normSentence(s, college)));
      for (const s of seen) counts[key].set(s, (counts[key].get(s) || 0) + 1);
    }
    for (const pair of parseFaqPairs(rawSectionText(college, "faqs"))) {
      const k = normSentence(`${pair.q} ${pair.a}`, college);
      counts.faqPairs.set(k, (counts.faqPairs.get(k) || 0) + 1);
    }
  }
  boilerplateIndex = counts;
  return counts;
}

function isBoilerplate(key, sentence, college) {
  if (TEMPLATE_GAP_RE.test(sentence)) return true;
  const n = getBoilerplateIndex()[key]?.get(normSentence(sentence, college)) || 0;
  return n >= BOILERPLATE_MIN_COLLEGES;
}

// Section text with template sentences removed.
function sectionText(college, key) {
  return sentences(rawSectionText(college, key))
    .filter((s) => !isBoilerplate(key, s, college))
    .join(" ");
}

// "B. Tech", "Dr. Rao", "Rs. 50,000", "e.g. labs" must not end a sentence.
const ABBREVIATION_RE = /\b([A-Z]|Rs|Dr|Mr|Mrs|Ms|No|St|Pvt|Ltd|approx|Govt|Dept|Prof|Inc|Co|vs|etc|e\.g|i\.e)\.(?=\s)/g;

function sentences(text) {
  return String(text || "")
    .replace(ABBREVIATION_RE, "$1․")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)
    .map((s) => s.replace(/․/g, ".").trim())
    .filter(Boolean);
}

function shorten(text, max) {
  const t = String(text || "").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return `${cut.slice(0, lastSpace > max * 0.6 ? lastSpace : max).replace(/[,;:\s]+$/, "")}…`;
}

function cell(value) {
  return String(value == null || value === "" ? "—" : value)
    .replace(/\|/g, "\\|")
    .replace(/\s*\n\s*/g, " ")
    .trim();
}

function table(headers, rows) {
  if (!rows.length) return "";
  return [
    `| ${headers.map(cell).join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${row.map(cell).join(" | ")} |`),
  ].join("\n");
}

// ---- recognitions -----------------------------------------------------------

function recognitionStrings(college) {
  const list = Array.isArray(college?.recognition) ? college.recognition : college?.recognition ? [college.recognition] : [];
  return [...list.map(String), sectionText(college, "recognitions")].filter(Boolean);
}

function getRecognitions(college) {
  const seen = new Map();
  const re = /\b(Approved|Accredited|Recognized|Recognised|Affiliated)\s+(?:By|by|to|To|with|With)\s+(?:the\s+)?([A-Z][A-Za-z&.]*(?:\s+[A-Z][A-Za-z&.]*){0,5}?)(?=\s+(?:Approved|Accredited|Recognized|Recognised|Affiliated)\b|[,.;)]|\s+Read\b|$)/g;
  for (const text of recognitionStrings(college)) {
    for (const m of String(text).matchAll(re)) {
      const status = m[1].replace(/Recognised/, "Recognized");
      const body = m[2].replace(/\.$/, "").trim();
      if (!body || body.length > 60) continue;
      const key = body.toUpperCase();
      if (!seen.has(key)) seen.set(key, { body, fullName: BODY_NAMES[key] || "", status });
    }
  }
  return [...seen.values()];
}

// ---- NAAC -------------------------------------------------------------------

function getNaac(college) {
  // Sentence by sentence: skip template text and statements about a parent
  // group ("the GNI group, which holds NAAC A+") rather than this college.
  const NOT_OWN_RE = /\bgroup\b|legacy|parent|sister|\bsociety\b|\btrust\b/i;
  const texts = [...recognitionStrings(college), sectionText(college, "rankings"), String(college?.profileText || "")]
    .flatMap((t) => sentences(t))
    .filter((t) => !TEMPLATE_GAP_RE.test(t) && !NOT_OWN_RE.test(t))
    .join(" ");
  const gradeRes = [
    /NAAC[^.]{0,60}?\bgrade\s*(?:of\s*)?['"“]?(A\+\+|A\+|B\+\+|B\+|A|B|C)(?![A-Za-z+])/i,
    /NAAC\s*(?:accredited\s*|accreditation\s*)?(?:with\s*)?(?:an?\s*)?['"“‘(]{0,2}(A\+\+|A\+|B\+\+|B\+|A|B|C)['"”’)]{0,2}\s*grade/i,
    /['"“]?(A\+\+|A\+|B\+\+|B\+|A|B|C)['"”]?\s*grade\s*(?:accreditation\s*)?(?:by|from)\s*(?:the\s*)?NAAC/i,
    /NAAC\s*['"“(]?(A\+\+|A\+|B\+\+|B\+)(?![A-Za-z+])/i,
  ];
  let grade = "";
  for (const re of gradeRes) {
    const m = texts.match(re);
    if (m) { grade = m[1].toUpperCase(); break; }
  }
  const cgpa = (texts.match(/NAAC[^.]{0,80}?CGPA\s*(?:of\s*)?(\d\.\d{1,2})/i) || texts.match(/CGPA\s*(?:of\s*)?(\d\.\d{1,2})[^.]{0,60}NAAC/i) || [])[1] || "";
  const accredited = grade || /Accredited\s+By\s+NAAC|NAAC[-\s]accredited|accredited\s+by\s+(?:the\s+)?NAAC/i.test(texts);
  // The college-profile export's own NAAC grade beats grades read from text.
  if (college && college.naacGrade) return { accredited: true, grade: college.naacGrade, cgpa };
  return { accredited: !!accredited, grade, cgpa };
}

// ---- rankings ---------------------------------------------------------------

const RANK_BODY_RE = /\b(NIRF(?:\s+Innovation)?|National Institutional Ranking Framework|QS(?:\s+(?:World|Asia|Sustainability))?|Times Higher Education(?:\s+(?:World|Asia|Impact))?|THE(?=\s+(?:World|Asia|Impact|Rankings?))(?:\s+(?:World|Asia|Impact))?|IIRF|India Today|Outlook(?:[-\s]ICARE)?|The Week|ARIIA|Careers ?360|Business Today|Education World|CS ?[Rr]ankings)\b/;
// A rank: "88th", "101-150", "1501+", "#46". Never "tier-1", a year, a %, an
// amount or a count of students/acres.
const RANK_TOKEN_RE = /(?<![-\w])(?<!tier[\s-])(?:#\s*)?\b(\d{1,4}(?:\s*[-–]\s*\d{1,4})?\+?)(st|nd|rd|th)?(?![\d.%])(?!\s*(?:%|acres?|lpa|LPA|students|years?|crore|lakh|\/|out of))/g;
const RANK_CATEGORIES = ["Engineering", "Pharmacy", "Law", "Management", "Medical", "Dental", "Architecture", "Research", "Innovation", "Agriculture", "Overall", "Universities", "University", "Colleges", "College"];
const NEGATION_RE = /\b(not|never|no longer|n't|yet to)\b/i;

function pickRank(clause) {
  for (const m of clause.matchAll(RANK_TOKEN_RE)) {
    const raw = m[1].replace(/\s+/g, "").replace(/–/g, "-");
    if (/^(19|20)\d\d$/.test(raw)) continue; // a year, not a rank
    if (/^\d+$/.test(raw) && Number(raw) === 0) continue;
    const before = clause.slice(Math.max(0, m.index - 8), m.index);
    const value = raw + (m[2] && /^\d+$/.test(raw) ? m[2] : "");
    return /\btop\s*$/i.test(before) ? `Top ${value}` : value;
  }
  return "";
}

function rankCategory(clause) {
  const words = clause.toLowerCase();
  for (const c of RANK_CATEGORIES) {
    if (new RegExp(`\\b${c.toLowerCase()}\\b`).test(words)) return c === "University" ? "Universities" : c === "College" ? "Colleges" : c;
  }
  const place = clause.match(/\bin\s+(?:the\s+)?(India|Asia|Southern Asia|South Asia|Telangana|Andhra Pradesh|Hyderabad|the world)\b/i);
  return place ? place[1] : "";
}

function getRankings(college) {
  let text = sectionText(college, "rankings");
  if (!text) return { rows: [], text: "" };
  const rows = [];
  const seen = new Set();
  const add = (row) => {
    const key = `${row.body}|${row.category}|${row.rank}`;
    if (seen.has(key) || rows.length >= 10) return;
    seen.add(key);
    rows.push(row);
  };
  // Structured ranking lines from the profile: "Engineering Ranking #151 - 200
  // YEAR - 2025". They don't name the ranking body, so none is claimed.
  const STRUCTURED_RE = /\b([A-Za-z]+)\s+Ranking\s*#\s*(\d{1,4}(?:\s*[-–]\s*\d{1,4})?)\s*YEAR\s*-\s*(20\d\d)/gi;
  for (const m of text.matchAll(STRUCTURED_RE)) {
    const cat = m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase();
    const category = cat === "University" ? "Universities" : cat === "All" ? "Overall" : cat;
    add({ body: `Ranking ${m[3]}`, category, rank: `#${m[2].replace(/\s+/g, "").replace(/–/g, "-")}` });
  }
  text = text.replace(STRUCTURED_RE, " ");
  for (const sentence of sentences(text)) {
    // "does not regularly feature in NIRF" is not a ranking.
    if (NEGATION_RE.test(sentence) && RANK_BODY_RE.test(sentence)) continue;
    let body = "";
    let year = "";
    const clauses = sentence.split(/,|;|\band\b|\bwhile\b|\bwith\b|\bwhereas\b/);
    for (const clause of clauses) {
      const b = clause.match(RANK_BODY_RE);
      if (b) {
        body = b[1]
          .replace(/^National Institutional Ranking Framework$/, "NIRF")
          .replace(/^THE\b/, "Times Higher Education")
          .replace(/\s+/g, " ");
        year = "";
      }
      const y = clause.match(/\b(20\d\d)\b/);
      if (y) year = y[1];
      if (!body) continue;
      const rank = pickRank(clause.replace(new RegExp(RANK_BODY_RE.source, "g"), " "));
      if (!rank) continue;
      let category = rankCategory(clause.replace(new RegExp(RANK_BODY_RE.source, "g"), " "));
      if (category === "Innovation" && /Innovation/.test(body)) category = "";
      add({ body: year ? `${body} ${year}` : body, category, rank });
    }
  }
  return { rows, text: sectionText(college, "rankings") };
}

// ---- facilities -------------------------------------------------------------

const FACILITIES = [
  ["Library", /librar/i],
  ["Boys hostel", /boys'? hostel|hostels? for boys/i],
  ["Girls hostel", /girls'? hostel|hostels? for girls/i],
  ["Hostel", /hostel/i],
  ["Computer lab", /computer lab/i],
  ["Laboratories", /\blabs?\b|laborator/i],
  ["Classrooms", /classroom|smart class/i],
  ["Auditorium", /auditorium|seminar hall|convention/i],
  ["Sports", /sport|playground|cricket|football|basketball|volleyball|court|stadium/i],
  ["Gym", /\bgym/i],
  ["Cafeteria", /cafet|canteen|\bmess\b|dining|food court/i],
  ["Medical", /medical|health cent|hospital|dispensary|clinic/i],
  ["Transport", /transport|\bbus(es)?\b/i],
  ["Wi-Fi", /wi-?fi|internet/i],
  ["Bank / ATM", /\bbank\b|\batm\b/i],
  ["Guest house", /guest house/i],
  ["Swimming pool", /swimming/i],
  ["Parking", /parking/i],
];
const ICON_WORDS = new Set(["computer", "lab", "labs", "library", "auditorium", "girls", "boys", "hostel", "medical", "sports", "cafetaria", "cafeteria", "transport", "gym", "wifi", "wi-fi", "classrooms", "classroom", "bank", "guest", "house", "swimming", "pool", "parking", "atm", "convenience", "store", "alumni", "associations", "moot", "court", "laboratory", "convention", "centre", "center", "hall", "seminar", "banks", "canteen", "smart", "class", "i.t", "infrastructure", "training", "placement", "cell"]);

// Splits at ". " / "; " and at ", <lowercase>", but never inside brackets,
// so "labs (e.g., fluid mechanics, concrete technology)" stays whole.
function splitClauses(text) {
  const out = [];
  let depth = 0;
  let cur = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    cur += ch;
    const next = text.slice(i + 1, i + 3);
    const boundary = depth === 0 && ((/[.;]/.test(ch) && /^\s/.test(next)) || (ch === "," && /^\s[a-z]/.test(next)));
    if (boundary) {
      out.push(cur.replace(/[,;]$/, "").trim());
      cur = "";
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(Boolean);
}

// The export's facility names ("Cafetaria", "Lab", …) -> the table's labels.
const FACILITY_ALIASES = {
  cafetaria: "Cafeteria", cafeteria: "Cafeteria", canteen: "Cafeteria", lab: "Laboratories", labs: "Laboratories",
  "computer lab": "Computer lab", "girls hostel": "Girls hostel", "boys hostel": "Boys hostel", hostel: "Hostel",
  library: "Library", auditorium: "Auditorium", medical: "Medical", sports: "Sports", gym: "Gym", transport: "Transport",
  "wi-fi": "Wi-Fi", wifi: "Wi-Fi", "it infrastructure": "IT infrastructure", "guest house": "Guest house",
};

function getFacilities(college) {
  const parsed = getFacilitiesFromText(college);
  const listed = (college && college.facilitiesList) || [];
  if (!listed.length) return parsed;
  // Every facility the export lists, with the profile's own words when the
  // text describes it.
  const rows = [];
  for (const raw of listed) {
    const name = FACILITY_ALIASES[raw.toLowerCase()] || raw;
    if (rows.some((r) => r.name === name)) continue;
    const described = parsed.rows.find((r) => r.name === name);
    rows.push({ name, detail: described ? described.detail : "Listed on profile" });
  }
  for (const row of parsed.rows) if (!rows.some((r) => r.name === row.name) && row.detail !== "Listed on profile") rows.push(row);
  return { rows, text: parsed.text };
}

function getFacilitiesFromText(college) {
  const raw = rawSectionText(college, "facilities");
  if (!raw) return { rows: [], text: "" };
  // The scraped section starts with the profile's facility icon labels
  // ("Computer Lab Lab Auditorium Girls Hostel …") before the description.
  // Icons come from the raw section; the description skips template text.
  const leadingIcons = (str) => {
    const words = str.split(" ");
    let i = 0;
    while (i < words.length && ICON_WORDS.has(words[i].toLowerCase().replace(/[^a-z.-]/g, ""))) i++;
    return { icons: words.slice(0, i).join(" "), rest: words.slice(i).join(" ") };
  };
  const iconList = leadingIcons(raw).icons;
  // Keep "e.g." / "i.e." from ending a clause.
  const description = leadingIcons(sectionText(college, "facilities")).rest.replace(/\b(?:e\.g|i\.e|etc)\./gi, (m) => m.replace(/\./g, "․"));
  const clauses = splitClauses(description);
  const rows = [];
  const hasGendered = /boys'? hostel|girls'? hostel|hostels? for (boys|girls)/i.test(`${iconList} ${description}`);
  for (const [name, re] of FACILITIES) {
    if (name === "Hostel" && hasGendered) continue;
    const inIcons = re.test(iconList);
    const clause = clauses.find((c) => re.test(c));
    if (!inIcons && !clause) continue;
    let detail = "Listed on profile";
    if (clause) {
      const m = clause.match(re);
      const start = Math.max(0, clause.lastIndexOf(",", m.index) + 1);
      let end = clause.indexOf(",", m.index + m[0].length);
      // Don't cut inside a bracket: "labs (e.g., fluid mechanics, …)".
      const open = clause.lastIndexOf("(", end === -1 ? clause.length : end);
      if (end !== -1 && open > start && clause.indexOf(")", open) > end) end = clause.indexOf(",", clause.indexOf(")", open));
      detail = clause.slice(start, end === -1 ? undefined : end).trim().replace(/^(and|including|with|plus|alongside|offering)\s+/i, "").replace(/\.$/, "");
      detail = shorten(detail.replace(/․/g, "."), 110);
      detail = detail.charAt(0).toUpperCase() + detail.slice(1);
    }
    rows.push({ name, detail });
  }
  return { rows, text: description };
}

// ---- reviews ----------------------------------------------------------------

function getReviews(college) {
  const text = sectionText(college, "reviews");
  const profile = String(college?.profileText || "");
  const siteMatch = profile.match(/^\s*(\d(?:\.\d)?)\s+(\d+)\s+Reviews?\b/i);
  // A lone "4 stars from 1 review" sits on hundreds of profiles: a placeholder.
  const site = siteMatch && Number(siteMatch[2]) >= 2 ? siteMatch : null;
  if (!text && !site) return null;
  const rating = text.match(/(\d(?:\.\d)?)(?:\s*(?:[-–]|to)\s*(\d(?:\.\d)?))?\s*\/\s*5\b/);
  const all = sentences(text);
  const find = (re, not) => all.find((s) => re.test(s) && !(not && not.test(s))) || "";
  const likes = find(/prais|appreciat|\blikes?\b|positive|commend|appreciate|laud|value/i, /critic|complain|drawback/i);
  const dislikes = find(/critic|complain|drawback|concern|negative|downside|issues?\b|lack/i);
  const overall = find(/overall|sentiment|recommend/i);
  return {
    rating: rating ? (rating[2] ? `${rating[1]}–${rating[2]} / 5` : `${rating[1]} / 5`) : "",
    siteRating: site ? `${site[1]} / 5 from ${site[2]} review${site[2] === "1" ? "" : "s"} on VidyaVision` : "",
    likes: likes ? shorten(likes, 240) : "",
    dislikes: dislikes && dislikes !== likes ? shorten(dislikes, 240) : "",
    overall: overall && overall !== likes && overall !== dislikes ? shorten(overall, 240) : "",
    summary: text ? shorten(all[0] || text, 240) : "",
  };
}

// ---- FAQs -------------------------------------------------------------------

function parseFaqPairs(text) {
  return String(text || "")
    .split(/\bQ\d+\.\s*/)
    .slice(1)
    .map((part) => {
      const [q, ...rest] = part.split(/\bAns(?:wer)?\.?\s*:?\s*/);
      return { q: String(q || "").trim(), a: rest.join(" ").trim() };
    })
    .filter((f) => f.q && f.a);
}

// FAQ pairs are parsed from the raw section, then template pairs (same
// question and answer on 20+ colleges, or empty template slots) are dropped.
function getFaqs(college, max = 6) {
  const index = getBoilerplateIndex();
  return parseFaqPairs(rawSectionText(college, "faqs"))
    .filter((f) => !TEMPLATE_GAP_RE.test(f.q) && !TEMPLATE_GAP_RE.test(f.a))
    .filter((f) => (index.faqPairs.get(normSentence(`${f.q} ${f.a}`, college)) || 0) < BOILERPLATE_MIN_COLLEGES)
    .map((f) => ({ q: f.q, a: shorten(f.a, 280) }))
    .slice(0, max);
}

// ---- public API -------------------------------------------------------------

function getCollegeHighlights(college) {
  if (!college) return null;
  return {
    name: college.name,
    rankings: getRankings(college),
    naac: getNaac(college),
    recognitions: getRecognitions(college),
    reviews: getReviews(college),
    facilities: getFacilities(college),
    faqs: getFaqs(college),
  };
}

// Sections asked for in the question (empty when it names none of them).
function requestedSections(question) {
  const q = String(question || "");
  return Object.keys(SECTION_PATTERNS).filter((key) => SECTION_PATTERNS[key].test(q));
}

function naacLabel(naac) {
  if (naac.grade) return `Accredited, grade ${naac.grade}${naac.cgpa ? ` (CGPA ${naac.cgpa})` : ""}`;
  if (naac.accredited) return "Accredited (grade not listed)";
  return NOT_LISTED;
}

function sectionTable(key, h) {
  switch (key) {
    case "rankings": {
      if (h.rankings.rows.length) {
        return table(["Ranking", "Category", "Rank"], h.rankings.rows.map((r) => [r.body, r.category || "—", r.rank]));
      }
      if (h.rankings.text) return table(["Ranking", "Details"], [["Rankings", shorten(h.rankings.text, 300)]]);
      return table(["Ranking", "Rank"], [["NIRF", NOT_LISTED]]);
    }
    case "naac": {
      const rows = [["NAAC accreditation", naacLabel(h.naac)]];
      if (h.naac.cgpa && !h.naac.grade) rows.push(["NAAC CGPA", h.naac.cgpa]);
      return table(["Accreditation", "Status"], rows);
    }
    case "recognitions": {
      if (!h.recognitions.length) return table(["Body", "Status"], [["Recognitions", NOT_LISTED]]);
      return table(
        ["Body", "Full name", "Status"],
        h.recognitions.map((r) => [r.body, r.fullName || "—", r.body.toUpperCase() === "NAAC" ? naacLabel(h.naac) : r.status])
      );
    }
    case "reviews": {
      const r = h.reviews;
      const live = h.liveRating;
      const rows = [];
      // Star ratings published on the college's vidyavision.com page.
      if (live && live.value != null) {
        rows.push(["VidyaVision rating", ratingLabel(live)]);
        for (const [key, label] of Object.entries(CATEGORY_LABELS)) {
          if (key !== "overall" && live.categories && live.categories[key] != null) rows.push([label, `${live.categories[key].toFixed(1)} / 5`]);
        }
      } else if (r && r.siteRating) {
        rows.push(["VidyaVision rating", r.siteRating]);
      }
      if (r) {
        if (r.rating) rows.push(["Rating mentioned in the profile", r.rating]);
        if (r.likes) rows.push(["What students like", r.likes]);
        if (r.dislikes) rows.push(["What students criticise", r.dislikes]);
        if (r.overall) rows.push(["Overall", r.overall]);
        if (!r.likes && !r.dislikes && r.summary) rows.push(["Summary", r.summary]);
      }
      return table(["Reviews", "Details"], rows.length ? rows : [["Student reviews", NOT_LISTED]]);
    }
    case "facilities": {
      if (h.facilities.rows.length) return table(["Facility", "Details"], h.facilities.rows.map((f) => [f.name, f.detail]));
      return table(["Facility", "Details"], [["Facilities", NOT_LISTED]]);
    }
    case "faqs": {
      if (h.faqs.length) return table(["Question", "Answer"], h.faqs.map((f) => [f.q, f.a]));
      return table(["Question", "Answer"], [["FAQs", NOT_LISTED]]);
    }
    default:
      return "";
  }
}

// One-table overview with all six sections, used for "tell me about X".
// "★ 4.3 / 5 (7 reviews)"
function ratingLabel(rating) {
  const count = rating.count != null ? ` (${rating.count} review${rating.count === 1 ? "" : "s"})` : "";
  return `★ ${Number(rating.value).toFixed(1)} / 5${count}`;
}

// `options.rating`: the live (or saved) vidyavision.com rating for this college.
function buildHighlightsSummaryTable(college, options = {}) {
  const h = getCollegeHighlights(college);
  if (!h) return "";
  h.liveRating = options.rating || null;
  const nirf = h.rankings.rows.find((r) => /^NIRF/.test(r.body));
  const otherRank = h.rankings.rows.find((r) => !/^NIRF/.test(r.body));
  const rows = [
    ["NIRF ranking", nirf ? `${nirf.rank}${nirf.category ? ` (${nirf.category})` : ""} — ${nirf.body}` : NOT_LISTED],
    ["Other rankings", otherRank ? `${otherRank.body}: ${otherRank.rank}${otherRank.category ? ` (${otherRank.category})` : ""}` : NOT_LISTED],
    ["NAAC", naacLabel(h.naac)],
    ["Recognitions", h.recognitions.length ? h.recognitions.map((r) => r.body).join(", ") : NOT_LISTED],
    ["Rating", h.liveRating && h.liveRating.value != null
      ? ratingLabel(h.liveRating)
      : h.reviews ? (h.reviews.rating || h.reviews.siteRating || "Student reviews listed") : NOT_LISTED],
    ["Facilities", h.facilities.rows.length ? h.facilities.rows.map((f) => f.name).join(", ") : NOT_LISTED],
    ["FAQs", h.faqs.length ? `${h.faqs.length} answered question${h.faqs.length === 1 ? "" : "s"} — ask "FAQs of ${h.name}"` : NOT_LISTED],
  ];
  return table(["Highlight", "Details"], rows);
}

// Answer for a question about one or more highlight sections of a college.
// Returns null when the question asks for none of them.
function buildHighlightsAnswer(college, question, options = {}) {
  const keys = requestedSections(question);
  if (!college || !keys.length) return null;
  const h = getCollegeHighlights(college);
  h.liveRating = options.rating || null;
  // A NAAC question also shows the recognitions it sits among.
  if (keys.includes("naac") && !keys.includes("recognitions") && /\bnaac\b/i.test(question)) keys.push("recognitions");
  const parts = keys.map((key) => `**${SECTION_TITLES[key]} — ${h.name}**\n\n${sectionTable(key, h)}`);
  const anyListed = keys.some((key) => !sectionTable(key, h).includes(NOT_LISTED));
  const note = anyListed
    ? "Source: the college's VidyaVision profile. Check the official website for the latest figures."
    : `VidyaVision's profile for ${h.name} doesn't list this yet, so I won't guess. Check the college's official website or talk to a counsellor.`;
  const others = Object.keys(SECTION_TITLES).filter((key) => !keys.includes(key) && key !== "naac");
  const label = { rankings: "NIRF ranking", recognitions: "Recognitions", reviews: "Reviews", facilities: "Facilities", faqs: "FAQs" };
  return {
    text: `${parts.join("\n\n")}\n\n${note}`,
    suggestions: others.slice(0, 3).map((key) => `${label[key]} of ${h.name}`),
  };
}

// Up to `max` short bullet points from a long summary (scholarships,
// placements) for the college card. Template sentences and a sentence cut off
// mid-way by an earlier "…" truncation are skipped.
//
// The most informative sentences win (figures, amounts, waivers, packages,
// recruiters); a generic "X, located in Y, maintains a strong …" opener or a
// "source of information" line loses. Chosen points keep their original order.
const FILLER_RE = /source of (?:this |the )?information|following tables?|tables? below|read more|for more (?:details|information)|visit the official/i;
const INFORMATIVE_RE = /\d|%|₹|\binr\b|\brs\.?|lpa|crore|lakh|waiver|merit|need-based|concession|stipend|package|recruit|compan|placed|placement rate|highest|average|median/gi;

function summaryPoints(text, max = 3, maxLength = 130) {
  // A summary cut off with "..." ends on a half sentence: drop that tail.
  const clean = cleanText(text)
    .replace(/^.{0,120}?\b(?:Scholarships?|Placements?)\s+20\d\d\s+/i, "") // scraped section title
    .replace(/\s*(?:\.{3}|…)\s*$/, "\u0000");
  // A long sentence often packs several facts ("Top recruiters include X,
  // with packages up to Y, while averages are Z"): split it into one point
  // per fact so nothing is cut off mid-way.
  const parts = sentences(clean).flatMap((s) => {
    if (s.replace(/\u0000$/, "").length <= maxLength) return [s];
    const pieces = s
      .split(/,\s+(?=(?:while|whereas|with|and with|alongside|plus)\s)|;\s+/)
      .map((p) => p.replace(/^(?:while|whereas|with|and with|alongside|plus)\s+/i, "").trim())
      .filter((p) => p.replace(/\u0000$/, "").length >= 25);
    return pieces.length > 1 ? pieces.map((p) => p.charAt(0).toUpperCase() + p.slice(1)) : [s];
  });
  const candidates = parts
    .map((raw, index) => {
      const truncated = raw.endsWith("\u0000");
      const s = raw.replace(/\u0000$/, "").replace(/[.;:]$/, "").trim();
      let score = (s.match(INFORMATIVE_RE) || []).length;
      if (/^[^,]{3,90},\s*(?:located|situated|based)\b|\bmaintains an? (?:strong|active|robust)\b/i.test(s)) score -= 2;
      return { s, index, truncated, score };
    })
    .filter((c) => c.s.length >= 25 && !c.truncated && !TEMPLATE_GAP_RE.test(c.s) && !FILLER_RE.test(c.s));
  return candidates
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, max)
    .sort((a, b) => a.index - b.index)
    .map((c) => shorten(c.s, maxLength));
}

module.exports = {
  NOT_LISTED,
  summaryPoints,
  getCollegeHighlights,
  requestedSections,
  buildHighlightsAnswer,
  buildHighlightsSummaryTable,
  // exported for tests
  getRankings,
  getNaac,
  getRecognitions,
  getFacilities,
  getReviews,
  getFaqs,
};
