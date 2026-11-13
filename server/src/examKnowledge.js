// Entrance-exam answers built from knowledge-base/entrance-exams.json (the
// VidyaVision exam export) plus live dates from vidyavision.com.
//
// - "When is AP EAPCET?" / "TG EAPCET dates"   -> live important-dates table
// - "AP EAPCET counselling" / "NEET UG syllabus" -> that article, in full
// - "AP EAPCET result"                          -> the exam's result section
// - anything else about an exam                -> dates + overview start,
//                                                 with every topic one tap away
const fs = require("fs");
const path = require("path");

const FILE = path.join(__dirname, "..", "knowledge-base", "entrance-exams.json");

let exams = [];
try {
  exams = JSON.parse(fs.readFileSync(FILE, "utf8")).exams || [];
} catch (e) {
  exams = [];
}

// Alternative names people use.
function normalizeQuestion(text) {
  return ` ${String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9+]+/g, " ")
    .replace(/\beamcet\b/g, "eapcet")
    .replace(/\b(?:ts|telangana)\s+(?=(?:eapcet|icet|ecet|edcet|pgecet|polycet|lawcet|lpcet|pecet|pglcet|deecet|cpget|tet)\b)/g, "tg ")
    .replace(/\b(?:andhra pradesh|andhra)\s+(?=(?:eapcet|icet|ecet|edcet|pgecet|polycet|lawcet|pecet|pglcet|deecet|pgcet)\b)/g, "ap ")
    .replace(/\bjee mains\b/g, "jee main")
    .replace(/\bneet\b(?!\s+(?:pg|mds|ss|ug))/g, "neet ug")
    .replace(/\s+/g, " ")
    .trim()} `;
}

function squash(text) {
  return String(text || "").toLowerCase().replace(/[^a-z0-9+]+/g, " ").replace(/\s+/g, " ").trim();
}

const EXAM_CONTEXT_RE = /\b(exam|entrance|test|20\d\d|dates?|results?|syllabus|pattern|counsel\w*|cut ?offs?|admit|eligib\w*|application|registration|notification|apply|preparation|answer key)\b/i;

const aliasIndex = exams.flatMap((exam) => {
  const names = new Set([exam.shortName, exam.name, String(exam.slug || "").replace(/-/g, " ")].map(squash).filter((n) => n.length >= 2));
  return [...names].map((alias) => ({ alias, exam, wordLike: /^[a-z]{2,5}$/.test(alias) }));
});

// The exam a question is about, or null. Longest matching name wins
// ("jee main" over "jee", "tg eapcet" over "eapcet").
function findExam(message) {
  const q = normalizeQuestion(message);
  const original = String(message || "");
  let best = null;
  for (const entry of aliasIndex) {
    if (!q.includes(` ${entry.alias} `)) continue;
    if (entry.wordLike) {
      // "set", "cat", "mat", "just", "nest" are also ordinary words: count
      // them only when written in capitals or next to an exam word.
      const caps = new RegExp(`\\b${entry.alias.toUpperCase()}\\b`).test(original);
      if (!caps && !EXAM_CONTEXT_RE.test(original)) continue;
    }
    if (!best || entry.alias.length > best.alias.length) best = entry;
  }
  return best ? best.exam : null;
}

const TOPICS = [
  { key: "dates", re: /\b(dates?|when|schedule|timeline|deadline|last date|calendar|notification|exam day|time ?table|starts?|begins?|ends?|release date)\b/i },
  { key: "application", re: /\b(application|apply|registration|register|form|fee to apply)\b/i, article: /application|registration/i },
  { key: "counselling", re: /\bcounsel+ing|seat allot|web options|choice filling\b/i, article: /counsel/i },
  { key: "cutoff", re: /\bcut ?offs?|closing rank|opening rank\b/i, article: /cut ?off/i },
  { key: "eligibility", re: /\beligib\w*|age limit|qualification|who can (?:apply|write)\b/i, article: /eligib/i },
  { key: "pattern", re: /\b(exam )?pattern|marking scheme|number of questions|how many questions|negative marking|duration of (?:the )?exam\b/i, article: /pattern/i },
  { key: "syllabus", re: /\bsyllabus|topics|chapters\b/i, article: /syllabus/i },
  { key: "preparation", re: /\bprepar\w*|tips|strategy|how to crack|books\b/i, article: /prepar|tips/i },
  { key: "admit", re: /\badmit card|hall ticket\b/i, article: /admit|hall ticket/i },
  { key: "result", re: /\bresults?|rank card|score ?card|merit list|toppers?\b/i },
];

function examTopic(message) {
  const text = String(message || "");
  const matches = TOPICS.filter((t) => t.re.test(text)).map((t) => t.key);
  // "When is the AP EAPCET counselling?" is a dates question about counselling;
  // "AP EAPCET counselling process" is the counselling article.
  if (matches.includes("dates") && matches.length > 1 && /\b(when|dates?|schedule|last date|release date)\b/i.test(text)) return "dates";
  return matches.find((k) => k !== "dates") || matches[0] || "overview";
}

function findArticle(exam, topic) {
  const spec = TOPICS.find((t) => t.key === topic);
  if (!spec || !spec.article) return null;
  return (exam.articles || []).find((a) => spec.article.test(a.title)) || null;
}

function cell(value) {
  return String(value == null || value === "" ? "—" : value).replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ").trim();
}

function datesTables(dates) {
  return dates.tables
    .map((t) => {
      const head = `| ${t.headers.map(cell).join(" | ")} |\n| ${t.headers.map(() => "---").join(" | ")} |`;
      const body = t.rows.map((r) => `| ${r.map(cell).join(" | ")} |`).join("\n");
      return `${t.title && dates.tables.length > 1 ? `${t.title}\n\n` : ""}${head}\n${body}`;
    })
    .join("\n\n");
}

function indiaTime(iso) {
  try {
    return new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  } catch (e) {
    return "";
  }
}

function datesNote(exam, dates) {
  const page = exam.url ? `[${exam.shortName} page](${exam.url})` : "VidyaVision";
  if (dates.source === "live") {
    return `Live from the ${page} on vidyavision.com${dates.updated ? ` (page updated ${dates.updated}` : " ("}${dates.checkedAt ? `${dates.updated ? "; " : ""}checked ${indiaTime(dates.checkedAt)} IST` : ""}). Dates marked tentative can still change.`.replace("( ", "(").replace("()", "");
  }
  return `I couldn't reach vidyavision.com just now, so these dates are from the saved ${exam.shortName} page${dates.updated ? ` (updated ${dates.updated})` : ""}. Check the latest on the ${page}.`;
}

// First paragraphs of a long text, ending on a paragraph boundary.
function opening(markdown, maxChars) {
  const parts = String(markdown || "").split(/\n{2,}/);
  const out = [];
  let used = 0;
  for (const p of parts) {
    if (out.length && used + p.length > maxChars) break;
    // Skip the CMS's navigation lines ("Results | Counselling | …").
    if (/^[^.!?]{0,200}(\|[^|]+){3,}$/.test(p) && !p.trim().startsWith("|")) continue;
    out.push(p);
    used += p.length;
  }
  return out.join("\n\n");
}

function topicSuggestions(exam, current) {
  const labels = { dates: "important dates", application: "application form", counselling: "counselling", cutoff: "cut offs", eligibility: "eligibility", pattern: "exam pattern", syllabus: "syllabus", preparation: "preparation tips", result: "result" };
  return Object.keys(labels)
    .filter((key) => key !== current)
    .filter((key) => key === "dates" || key === "result" ? true : findArticle(exam, key))
    .slice(0, 4)
    .map((key) => `${exam.shortName} ${labels[key]}`);
}

// { text, suggestions, topic } for a question about `exam`.
// `getDates(exam)` returns live/saved dates (see liveExamDates.js).
async function buildExamAnswer(exam, message, getDates) {
  const topic = examTopic(message);
  const title = exam.name && exam.name.toLowerCase() !== exam.shortName.toLowerCase() ? `${exam.shortName} (${exam.name})` : exam.shortName;

  if (topic === "dates") {
    const dates = await getDates(exam);
    if (dates && dates.tables.length) {
      return { topic, text: `**Important dates — ${title}**\n\n${datesTables(dates)}\n\n${datesNote(exam, dates)}`, suggestions: topicSuggestions(exam, topic) };
    }
  }

  const article = findArticle(exam, topic);
  if (article && article.content) {
    const source = article.url ? `Source: [${article.title}](${article.url})${article.updated ? ` · updated ${article.updated}` : ""}` : "";
    return { topic, text: `**${article.title}**\n\n${article.content}${source ? `\n\n${source}` : ""}`, suggestions: topicSuggestions(exam, topic) };
  }

  if (topic === "result" && exam.result) {
    return { topic, text: `**${exam.shortName} result**\n\n${exam.result}${exam.url ? `\n\nSource: [${exam.shortName} on vidyavision.com](${exam.url})` : ""}`, suggestions: topicSuggestions(exam, topic) };
  }

  // Overview: live dates first, then the start of the exam overview.
  const dates = await getDates(exam);
  const parts = [`**${title}**`];
  if (dates && dates.tables.length) parts.push(`**Important dates**\n\n${datesTables(dates)}\n\n${datesNote(exam, dates)}`);
  const intro = opening(exam.overview, 1800);
  if (intro) parts.push(intro);
  if (exam.url) parts.push(`Full details: [${exam.shortName} on vidyavision.com](${exam.url})`);
  return { topic: "overview", text: parts.join("\n\n"), suggestions: topicSuggestions(exam, "overview") };
}

module.exports = { findExam, examTopic, findArticle, buildExamAnswer, normalizeQuestion, getExams: () => exams };
