// Per-answer enrichment: FAQ chips and Related Links for the chat response.
// Data comes only from the knowledge base — nothing is invented here.
const fs = require("fs");
const path = require("path");

const faqs = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "knowledge-base", "faqs.json"), "utf8"));
const exams = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "knowledge-base", "exams.json"), "utf8"));

// Predictor content is excluded everywhere (client removed predictor functionality).
const predictorFree = faqs.filter((f) => !/predict/i.test(f.q));

// Score = how many of the question's meaningful words appear in the FAQ text.
// Relevant FAQs first (KB order), else the first general FAQs.
function pickFaqs(message) {
  const words = String(message || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 3);
  const scored = predictorFree
    .map((f) => {
      const hay = (f.q + " " + f.a).toLowerCase();
      const score = words.filter((w) => hay.includes(w)).length;
      return { f, score };
    })
    .filter(({ score }) => score > 0)
    // most relevant first; equal scores keep KB order (stable sort)
    .sort((a, b) => b.score - a.score)
    .map(({ f }) => f);
  const list = scored.length ? scored : predictorFree.slice(0, 2);
  return list.slice(0, 3).map((f) => ({ q: f.q, a: f.a }));
}

function buildRelatedLinks({ college, exam } = {}) {
  const links = [];
  if (college && college.vidyavisionProfileUrl) {
    links.push({ label: `${college.name} — VidyaVision profile`, url: college.vidyavisionProfileUrl });
  }
  if (exam && exam.vidyavisionUrl) {
    links.push({ label: `${exam.name} — dates & details`, url: exam.vidyavisionUrl });
  }
  // Nothing matched → still give every answer a real link block, like Shiksha.
  if (!links.length) {
    links.push({ label: "Explore colleges on VidyaVision", url: "https://www.vidyavision.com/" });
  }
  return links.slice(0, 3);
}

// Exam name tokens ("ap", "eamcet", "jee main"…) matched against the message.
// eapcet → eamcet, the same alias mapping retrieval.js normalizes with.
function detectExam(message) {
  const t = String(message || "").toLowerCase().replace(/\beapcet\b/g, "eamcet");
  let best = null;
  let bestScore = 0;
  for (const exam of exams) {
    const tokens = String(exam.id || "")
      .split("-")
      .filter((w) => w.length > 2);
    const score = tokens.filter((w) => t.includes(w)).length;
    if (score > bestScore) {
      best = exam;
      bestScore = score;
    }
  }
  return bestScore > 0 ? best : null;
}

module.exports = { pickFaqs, buildRelatedLinks, detectExam };
