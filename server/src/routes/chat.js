const express = require("express");
const { chatComplete } = require("../llmClient");
const { retrieveContext, getCollegeCard, getCollegeFeeText, getCollegeFeeRows, getCollegeProfilePrograms, getCollegeWorkbookProfile, getCollegesWithCutoffData } = require("../knowledgeBase");
const { classifyIntent, compareColleges, findColleges, topColleges, findSimilarColleges, detectCourse, detectEngineeringBranch, extractLocation, getPreviousCollegeLocation } = require("../retrieval");
const { buildSystemPrompt } = require("../systemPrompt");
const { saveLead } = require("../leadsStore");
const { getSmallTalkReply } = require("../smallTalk");
const { buildRetrievalQuery } = require("../conversationContext");
const { buildCollegeDataTable, buildProfileTable, isFullProfileQuestion, formatFee, cleanValue } = require("../profileTable");
const { feePeriodNote } = require("../feeReply");
const { decideQuestionScope } = require("../scopeGuard");
const { pickFaqs, buildRelatedLinks, detectExam } = require("../enrichment");
const { buildHighlightsAnswer, buildHighlightsSummaryTable, requestedSections } = require("../collegeHighlights");
const { getLiveRating } = require("../liveRatings");
const { findExam, buildExamAnswer, getExams } = require("../examKnowledge");
const { getCollegeContent } = require("../collegeContent");
const { questionSection, buildProfileAnswer, buildSectionAnswer, exportRating, withExportContent, markdownToText } = require("../collegeProfile");
const { summaryPoints } = require("../collegeHighlights");

// Live vidyavision.com rating, completed with what only the export has (the
// recommend counts and the two extra campus categories).
function mergeRatings(live, exported) {
  if (!live) return exported || null;
  if (!exported) return live;
  return {
    ...live,
    recommends: exported.recommends,
    notRecommends: exported.notRecommends,
    categories: { ...exported.categories, ...(live.categories || {}) },
  };
}
const { getExamDates, startExamDateRefresher } = require("../liveExamDates");

// Keep every exam's live dates current in the background (not during tests).
if (process.env.NODE_ENV !== "test" && !process.argv.some((a) => /\.test\.js$|--test/.test(a))) {
  startExamDateRefresher(getExams());
}

const router = express.Router();

const sessions = new Map();

const STREAM_MIN_CHAR_LENGTH = 40;
const STREAM_BASE_MS = 35;
const STREAM_PAUSE_AFTER_PERIOD_MS = 260;
const STREAM_PAUSE_AFTER_COMMA_MS = 120;
const STREAM_PAUSE_AFTER_NEWLINE_MS = 180;
const STREAM_PAUSE_AFTER_TABLE_ROW_MS = 90;
const STREAM_PAUSE_AFTER_BOLD_MS = 120;
// Table cells are short values, so they type faster than prose.
const STREAM_TABLE_WORD_MS = 20;
// Long replies (big tables, FAQ lists) type faster so they don't drag on:
// pacing scales down past this many characters, to at most 5x faster (full
// articles and profiles run to several thousand characters).
const STREAM_PACE_FULL_SPEED_CHARS = 900;
const STREAM_MIN_PACE = 1 / 5;

// Marks the end of the streamed text in a text/plain reply. Anything after it
// is a JSON trailer with the cards and suggestions that belong to the reply,
// so structured parts arrive in the same response as the streamed text.
const STREAM_META_SEPARATOR = "\u001e";
const STREAM_PUNCT_RE = /[.,:;!?)\]}]/;

// True for a reply the LLM wrote that is long enough to be worth streaming.
function isLlmReplyTurn(fromLlm, visibleReply) {
  return Boolean(fromLlm) && String(visibleReply || "").trim().length >= STREAM_MIN_CHAR_LENGTH;
}

// Every reply with text streams word by word: LLM answers (once long enough)
// and the knowledge-base answers too (fee tables, highlight tables, profiles).
// A reply with no text (only a card or a form) is sent as one JSON body.
function shouldStreamReply(fromLlm, visibleReply) {
  const text = String(visibleReply || "").trim();
  return fromLlm ? isLlmReplyTurn(fromLlm, text) : text.length > 0;
}

// "1,00,000" or "8.5" stays one word: punctuation between digits is not a pause.
function isNumericPunct(s, i) {
  return /[.,]/.test(s[i]) && /\d/.test(s[i - 1] || "") && /\d/.test(s[i + 1] || "");
}

function isTableSeparatorLine(line) {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);
}

// Word / whitespace / punctuation tokens for one line of prose. A **bold**
// span (section titles) is one token so its asterisks never show half-typed.
function tokenizeProse(s, tokens) {
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (s.startsWith("**", i)) {
      const close = s.indexOf("**", i + 2);
      if (close > i + 2) {
        tokens.push({ text: s.slice(i, close + 2), pauseExtraMs: STREAM_PAUSE_AFTER_BOLD_MS });
        i = close + 2;
        continue;
      }
    }
    if (/\s/.test(ch)) {
      // Any whitespace, including non-breaking and thin spaces (U+00A0,
      // U+202F) that LLMs emit.
      let run = "";
      while (i < s.length && /\s/.test(s[i])) run += s[i++];
      tokens.push({ text: run, pauseExtraMs: 0 });
    } else if (STREAM_PUNCT_RE.test(ch) && !isNumericPunct(s, i)) {
      let run = "";
      while (i < s.length && STREAM_PUNCT_RE.test(s[i])) run += s[i++];
      const sentenceEnd = /[.!?]/.test(run);
      tokens.push({
        text: run,
        pauseExtraMs: sentenceEnd ? STREAM_PAUSE_AFTER_PERIOD_MS : STREAM_PAUSE_AFTER_COMMA_MS,
      });
    } else {
      let run = "";
      while (i < s.length && !/\s/.test(s[i]) && !s.startsWith("**", i) && (!STREAM_PUNCT_RE.test(s[i]) || isNumericPunct(s, i))) run += s[i++];
      // Safety net: always consume at least one character so an unexpected
      // character can never stall the loop.
      if (!run) run = s[i++];
      tokens.push({ text: run, pauseExtraMs: 0 });
    }
  }
}

// One markdown table row: cells fill in word by word with no punctuation
// pauses ("M.sc", "Rs. 1,50,000.00" are values, not sentence ends).
function tokenizeTableRow(line, tokens) {
  for (const part of line.match(/\s+|[^\s]+/g) || []) tokens.push({ text: part, pauseExtraMs: 0, table: true });
}

// Splits a reply into tokens, each with the extra pause to apply after it is
// written. Joining the tokens always gives back the exact input text.
function splitStreamTokens(text) {
  const tokens = [];
  const lines = String(text || "").split("\n");
  lines.forEach((line, index) => {
    const isTableRow = line.trim().startsWith("|");
    if (isTableRow && isTableSeparatorLine(line)) {
      // The "| --- | --- |" line arrives whole so it never renders half-typed.
      tokens.push({ text: line, pauseExtraMs: 0 });
    } else if (isTableRow) {
      tokenizeTableRow(line, tokens);
    } else {
      tokenizeProse(line, tokens);
    }
    if (index < lines.length - 1) {
      tokens.push({ text: "\n", pauseExtraMs: isTableRow ? STREAM_PAUSE_AFTER_TABLE_ROW_MS : STREAM_PAUSE_AFTER_NEWLINE_MS });
    }
  });
  return tokens.filter((t) => t.text.length > 0);
}

// 1 for a normal reply, down to 1/3 for a very long one.
function streamPace(reply) {
  const length = String(reply || "").length;
  return length <= STREAM_PACE_FULL_SPEED_CHARS ? 1 : Math.max(STREAM_MIN_PACE, STREAM_PACE_FULL_SPEED_CHARS / length);
}

// Writes the reply token by token as text/plain with punctuation-aware
// pauses, then the separator and a JSON trailer with cards, suggestions, FAQs
// and related links.
async function sendStreamReply(res, reply, meta) {
  res.status(200);
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();

  let closed = false;
  res.on("close", () => { closed = true; });

  const pace = streamPace(reply);
  for (const token of splitStreamTokens(reply)) {
    if (closed || res.writableEnded) break;
    res.write(token.text);
    // Spaces and line breaks cost no beat of their own (only their pause).
    const beat = /^\s+$/.test(token.text) ? 0 : token.table ? STREAM_TABLE_WORD_MS : STREAM_BASE_MS;
    const delay = Math.round((beat + token.pauseExtraMs) * pace);
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
  }

  if (!closed && !res.writableEnded) {
    res.write(STREAM_META_SEPARATOR + JSON.stringify(meta || {}));
    res.end();
  }
}

const MAX_HISTORY_MESSAGES = 8;
const SESSION_TTL_MS = 1000 * 60 * 60 * 2;

function getSession(sessionId) {
  const existing = sessions.get(sessionId);
  if (existing) {
    existing.lastUsed = Date.now();
    return existing;
  }
  const fresh = { history: [], lastUsed: Date.now() };
  sessions.set(sessionId, fresh);
  return fresh;
}

setInterval(() => {
  const now = Date.now();
  for (const [id, session] of sessions.entries()) {
    if (now - session.lastUsed > SESSION_TTL_MS) sessions.delete(id);
  }
}, 1000 * 60 * 10).unref();

// Serializes handling of requests that share a sessionId, so two concurrent
// POSTs for the same session can't interleave pushes to session.history
// around the `await chatComplete()` call.
const sessionLocks = new Map();

async function withSessionLock(sessionId, fn) {
  const prev = sessionLocks.get(sessionId) || Promise.resolve();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  sessionLocks.set(sessionId, prev.then(() => gate));
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (sessionLocks.get(sessionId) === gate) sessionLocks.delete(sessionId);
  }
}

async function parseStructuredReply(rawReplyText, sessionId) {
  let text = rawReplyText;
  const cards = [];

  // Lead
  const leadMatches = [...text.matchAll(/\[\[LEAD\]\]([\s\S]*?)\[\[\/LEAD\]\]/g)];
  for (const match of leadMatches) {
    try {
      const parsed = JSON.parse(match[1]);
      if (parsed.name && (parsed.email || parsed.phone)) {
        await saveLead({ ...parsed, sessionId });
      }
    } catch (e) {}
  }
  text = text.replace(/\[\[LEAD\]\]([\s\S]*?)\[\[\/LEAD\]\]/g, "");

  // Suggestions
  let suggestions = [];
  const sugMatches = text.matchAll(/\[\[SUGGESTIONS\]\]([\s\S]*?)\[\[\/SUGGESTIONS\]\]/g);
  for (const match of sugMatches) {
    try {
      const parsed = JSON.parse(match[1]);
      if (Array.isArray(parsed)) {
        suggestions = parsed.map((s) => String(s).trim()).slice(0, 4);
      }
    } catch (e) {}
  }
  text = text.replace(/\[\[SUGGESTIONS\]\]([\s\S]*?)\[\[\/SUGGESTIONS\]\]/g, "");

  // College Cards
  const collegeMatches = text.matchAll(/\[\[COLLEGE_CARD\]\]([\s\S]*?)\[\[\/COLLEGE_CARD\]\]/g);
  for (const match of collegeMatches) {
    try {
      const parsed = JSON.parse(match[1]);
      const collegeCard = getCollegeCard(parsed.id);
      if (collegeCard) cards.push({ type: "college", data: collegeCard });
    } catch (e) {}
  }
  text = text.replace(/\[\[COLLEGE_CARD\]\]([\s\S]*?)\[\[\/COLLEGE_CARD\]\]/g, "");

  // Compare table (deterministic KB-only output)
  const cmpMatches = text.matchAll(/\[\[COMPARE\]\]([\s\S]*?)\[\[\/COMPARE\]\]/g);
  for (const match of cmpMatches) {
    try {
      const parsed = JSON.parse(match[1]);
      if (parsed && Array.isArray(parsed.colleges)) cards.push({ type: "compare", data: parsed });
    } catch (e) {}
  }
  text = text.replace(/\[\[COMPARE\]\]([\s\S]*?)\[\[\/COMPARE\]\]/g, "");

  // Top colleges explore list (filters only, never ranked)
  const topMatches = text.matchAll(/\[\[TOP_COLLEGES\]\]([\s\S]*?)\[\[\/TOP_COLLEGES\]\]/g);
  for (const match of topMatches) {
    try {
      const parsed = JSON.parse(match[1]);
      if (parsed && Array.isArray(parsed.colleges)) cards.push({ type: "top-colleges", data: parsed });
    } catch (e) {}
  }
  text = text.replace(/\[\[TOP_COLLEGES\]\]([\s\S]*?)\[\[\/TOP_COLLEGES\]\]/g, "");

  // Lead Form
  const leadFormMatches = text.matchAll(/\[\[LEAD_FORM\]\]([\s\S]*?)\[\[\/LEAD_FORM\]\]/g);
  for (const match of leadFormMatches) {
    try {
      const parsed = JSON.parse(match[1]);
      cards.push({ type: "leadForm", data: parsed });
    } catch (e) {
      cards.push({ type: "leadForm", data: { title: "Connect with Counselor" } });
    }
  }
  text = text.replace(/\[\[LEAD_FORM\]\]([\s\S]*?)\[\[\/LEAD_FORM\]\]/g, "");

  // Exam Alert Cards
  const examMatches = text.matchAll(/\[\[EXAM_ALERT_CARD\]\]([\s\S]*?)\[\[\/EXAM_ALERT_CARD\]\]/g);
  for (const match of examMatches) {
    try {
      const parsed = JSON.parse(match[1]);
      cards.push({ type: "examAlert", data: parsed });
    } catch (e) {}
  }
  text = text.replace(/\[\[EXAM_ALERT_CARD\]\]([\s\S]*?)\[\[\/EXAM_ALERT_CARD\]\]/g, "");

  // Live star ratings from each college's vidyavision.com page (cached 24 h;
  // falls back to the crawled rating). Several cards fetch in parallel.
  await Promise.all(
    cards
      .filter((card) => card.type === "college" && card.data)
      .map(async (card) => {
        const profile = getCollegeWorkbookProfile(card.data.id);
        const exported = exportRating(profile);
        card.data.rating = mergeRatings(await getLiveRating(card.data.applyUrl, exported || card.data.rating), exported);
        card.data.naacGrade = (profile && profile.naacGrade) || "";
        // Bullet previews from the full export sections when they say more.
        if (profile && profile.contentKey) {
          const content = await getCollegeContent(profile.contentKey);
          for (const [key, field] of [["scholarships", "scholarshipsPoints"], ["placements", "placementsPoints"]]) {
            const points = content[key] ? summaryPoints(markdownToText(content[key])) : [];
            if (points.length > (card.data[field] || []).length) card.data[field] = points;
          }
        }
      })
  );

  // Thoroughly strip any leftover unclosed/truncated tags
  text = text.replace(/\[\[[A-Z_]+\]\][\s\S]*?\[\[\/[A-Z_]+\]\]/g, "").trim();
  text = text.replace(/\[\[[A-Z_]+\]\][\s\S]*/g, "").trim();
  text = text.replace(/\[\[[\s\S]*/g, "").trim();

  return { text, cards, suggestions };
}

// The widget renders "- " / "1. " lists, **bold** and pipe tables, so they are
// kept; only markdown headings, which it cannot render, are stripped.
function stripMarkdown(text) {
  return text
    .split("\n")
    .map((line) => line.replace(/^\s*#{1,6}\s+/, ""))
    .join("\n")
    .trim();
}

// True when the reply already contains a usable markdown pipe table (header +
// at least two data rows), which the widget renders as a readable table.
function hasFeeTable(text) {
  const rows = String(text || "")
    .split("\n")
    .filter((line) => line.trim().charAt(0) === "|" && (line.match(/\|/g) || []).length >= 3);
  return rows.length >= 3;
}

router.post("/", async (req, res) => {
  try {
    const { sessionId, message } = req.body || {};

    if (!sessionId || typeof sessionId !== "string") {
      return res.status(400).json({ error: "sessionId is required" });
    }
    if (!message || typeof message !== "string" || !message.trim()) {
      return res.status(400).json({ error: "message is required" });
    }
    if (message.length > 2000) {
      return res.status(400).json({ error: "message is too long" });
    }

    const result = await withSessionLock(sessionId, async () => {
      const session = getSession(sessionId);
      session.history.push({ role: "user", content: message });
      if (session.history.length > MAX_HISTORY_MESSAGES) {
        session.history = session.history.slice(-MAX_HISTORY_MESSAGES);
      }

      const smallTalkReply = getSmallTalkReply(message);
      if (smallTalkReply) {
        session.history.push({ role: "assistant", content: smallTalkReply });
        if (session.history.length > MAX_HISTORY_MESSAGES) {
          session.history = session.history.slice(-MAX_HISTORY_MESSAGES);
        }
        return { visibleReply: smallTalkReply, shouldStream: shouldStreamReply(false, smallTalkReply), cards: [], suggestions: [], faqs: [], relatedLinks: [] };
      }

      const kbContext = retrieveContext(buildRetrievalQuery(session.history));
      const systemPrompt = buildSystemPrompt(kbContext);
      const gateIntent = classifyIntent(message);
      const previousHistory = session.history.slice(0, -1);
      const eapcetContext = [...previousHistory, { role: "user", content: message }]
        .some((turn) => /\b(?:eapcet|eamcet)\b/i.test(turn.content));
      const asksForMoreColleges =
        /(other|more|beside|besides|apart from|additional)/i.test(message) &&
        /(college|university|institute)/i.test(message);
      // A query that asks about a specific college's facts (fees, courses,
      // placements, ...) is answered from the KB + scraped fee text as a card,
      // so it works even when the live LLM is unavailable.
      const matchedColleges = findColleges(message, 1);
      const collegeInfoQuery = /(fee|tuition|cost|course|specializ|placement|package|scholarship|hostel|facilit|admission|eligib|cutoff|about|details|all data|everything|full profile|complete profile|excel|spreadsheet|workbook)/i.test(message);

      const examMatch = findExam(message);

      let rawReply;
      // True only when the visible reply text was written by the LLM.
      let fromLlm = false;
      let visibleReply = "";
      let cards = [];
      let suggestions = [];

      if (gateIntent.intent === "compare") {
        const cmp = compareColleges(message);
        if (cmp.colleges.length >= 2) {
          rawReply = `Here's ${cmp.colleges[0].name} vs ${cmp.colleges[1].name} from VidyaVision data (only verified fields shown). [[COMPARE]]${JSON.stringify(cmp)}[[/COMPARE]]\n\nFees and rankings appear only when VidyaVision lists them — otherwise see the profiles. [[SUGGESTIONS]]["Talk to Counselor","Check Cutoffs"][[/SUGGESTIONS]]`;
        } else {
          rawReply = `I could only verify ${cmp.colleges.length ? cmp.colleges[0].name : "none of those names"} on VidyaVision — I won't guess the rest. Name two VidyaVision colleges to compare. [[SUGGESTIONS]]["Talk to Counselor"][[/SUGGESTIONS]]`;
        }
      } else if (eapcetContext && (gateIntent.intent === "top-colleges" || asksForMoreColleges)) {
        const isTelanganaExam = /\b(?:ts|tg|telangana)\s*(?:eapcet|eamcet)\b/i.test(message) ||
          previousHistory.some((turn) => /\b(?:ts|tg|telangana)\s*(?:eapcet|eamcet)\b/i.test(turn.content));
        const colleges = isTelanganaExam ? [] : getCollegesWithCutoffData("EAPCET", 6);
        const locationLabel = isTelanganaExam ? "Telangana" : "Andhra Pradesh";
        rawReply = colleges.length
          ? `Yes, there are more options. VidyaVision currently has AP EAPCET cutoff records for these colleges; this is not a complete list of participating colleges. [[TOP_COLLEGES]]${JSON.stringify({ colleges, location: locationLabel, course: "EAPCET cutoff data" })}[[/TOP_COLLEGES]] [[SUGGESTIONS]]["Check another course","Talk to Counselor"][[/SUGGESTIONS]]`
          : `I don't have Telangana EAPCET cutoff records for more colleges in my current data. The list may not be complete, so check the official counselling portal for participating colleges. [[SUGGESTIONS]]["Talk to Counselor"][[/SUGGESTIONS]]`;
      } else if (gateIntent.intent === "top-colleges") {
        // "best MBA colleges" must filter on the course named in the question,
        // otherwise the list is just the first colleges in the knowledge base.
        const location = extractLocation(message) || getPreviousCollegeLocation(session.history.slice(0, -1));
        const locationLabel = location.replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
        const course = detectCourse(message);
        const branch = detectEngineeringBranch(message);
        const courseRe = branch && course && course.label === "B.Tech" ? null : course ? course.course : null;
        const list = topColleges({
          location,
          course: "",
          courseRe,
          specializationTerms: branch ? branch.terms : null,
          limit: 20,
        });
        const subject = [
          locationLabel ? `near ${locationLabel}` : "",
          branch ? `offering ${branch.label}` : course ? `offering ${course.label}` : "",
        ]
          .filter(Boolean)
          .join(" ");
        rawReply = list.length
          ? `VidyaVision colleges${subject ? " " + subject : ""} to explore (explore list, not a ranking). [[TOP_COLLEGES]]${JSON.stringify({ colleges: list, location: locationLabel, course: branch ? branch.label : course ? course.label : "" })}[[/TOP_COLLEGES]] [[SUGGESTIONS]]["Talk to Counselor"][[/SUGGESTIONS]]`
          : `VidyaVision doesn't list any colleges${branch ? ` with ${branch.label}` : course ? ` with ${course.label} courses` : ""}${locationLabel ? ` in ${locationLabel}` : ""} yet, so I won't guess. Try another course or district, or ask for counselling. [[SUGGESTIONS]]["Talk to Counselor"][[/SUGGESTIONS]]`;
      } else if (examMatch && !matchedColleges.length) {
        // Entrance exams: live dates from vidyavision.com, the matching
        // article (counselling, syllabus, cut-offs, …) or the overview.
        const exam = await buildExamAnswer(examMatch, message, getExamDates);
        rawReply = `${exam.text}\n\n[[SUGGESTIONS]]${JSON.stringify(exam.suggestions)}[[/SUGGESTIONS]]`;
      } else if (matchedColleges.length) {
        const c = matchedColleges[0];
        const workbookProfile = getCollegeWorkbookProfile(c.id);
        const profilePrograms = getCollegeProfilePrograms(c.id);
        const asksFees = /(fee|tuition|cost|charges?|how much|expense)/i.test(message);
        const feeText = getCollegeFeeText(c.id);
        let answeredWithTable = false;

        // Fee answers use only verified data: scraped per-course rows first, then
        // single-course workbook rows, then the LLM formats scraped fee text into
        // a table (numbers come from the text, never invented). Nothing guessed.
        if (asksFees) {
          const feeRows = getCollegeFeeRows(c.id);
          const rows = feeRows.length
            ? feeRows.slice(0, 12).map((row) => ({
                name: row.name,
                duration: row.duration,
                fee: row.fee || `Rs. ${formatFee(row.fee || "")}`,
              }))
            : profilePrograms
                .filter((program) => program.fee)
                .slice(0, 12)
                .map((program) => ({
                  name: program.course || "Course",
                  duration: program.duration,
                  fee: `Rs. ${formatFee(program.fee)}`,
                }));
          if (rows.length) {
            const note = feePeriodNote(rows.map((row) => row.fee).join(" "));
            const feeRows = rows
              .map(
                (row) =>
                  `| ${String(row.name || "").replace(/\|/g, "\\|")} | ${String(
                    row.duration || "Not listed"
                  ).replace(/\|/g, "\\|")} | ${String(row.fee || "Not listed").replace(
                    /\|/g,
                    "\\|"
                  )} |`
              )
              .join("\n");
            rawReply =
              `Published fee information for ${c.name}:\n\n| Course | Duration | Fee as listed |\n| --- | --- | --- |\n${feeRows}\n\n${note}` +
              `\n\n[[COLLEGE_CARD]]{"id":"${c.id}"}[[/COLLEGE_CARD]]\n[[SUGGESTIONS]]["Talk to Counselor","Check Cutoffs","Compare with another college"][[/SUGGESTIONS]]`;
            answeredWithTable = true;
          } else if (feeText) {
            // Scraped fee prose: ask the model to render it as a table. The
            // amounts come from the text, so nothing is invented.
            try {
              const feePrompt = buildSystemPrompt(
                `College: ${c.name}. Location: ${c.location || "India"}. Fee details from the VidyaVision profile: ${feeText}`
              );
              rawReply = fromLlm = await chatComplete([{ role: "system", content: feePrompt }, ...session.history]);
              answeredWithTable = hasFeeTable(rawReply);
              if (!answeredWithTable) {
                rawReply = fromLlm = await chatComplete([
                  { role: "system", content: feePrompt },
                  ...session.history,
                  {
                    role: "user",
                    content:
                      "Show these fees only as a markdown pipe table with the columns: Program / Item | Duration | Fee as listed. Do not infer whether a fee is annual or for the full course. No charts.",
                  },
                ]);
                answeredWithTable = hasFeeTable(rawReply);
              }
              if (answeredWithTable) {
                rawReply = rawReply
                  .replace(/\bFee\s*\(this year\)/gi, "Fee as listed")
                  .replace(/\bTotal course fee\b/gi, "Fee as listed")
                  .replace(/\[\[COLLEGE_CARD\]\][\s\S]*?\[\[\/COLLEGE_CARD\]\]/g, "")
                  .replace(/\[\[SUGGESTIONS\]\][\s\S]*?\[\[\/SUGGESTIONS\]\]/g, "")
                  .trim();
                rawReply += `\n\n${feePeriodNote(feeText)}`;
                rawReply += `\n\n[[COLLEGE_CARD]]{"id":"${c.id}"}[[/COLLEGE_CARD]]`;
                rawReply += '\n[[SUGGESTIONS]]["Talk to Counselor","Check Cutoffs","Compare with another college"][[/SUGGESTIONS]]';
              }
            } catch (e) {
              console.error("[chat] fee table LLM failed:", e.message);
            }
          }
          if (!answeredWithTable) {
            fromLlm = false;
            rawReply =
              `VidyaVision does not publish a verified fee for ${c.name}.\n\n[[COLLEGE_CARD]]{"id":"${c.id}"}[[/COLLEGE_CARD]]\n[[SUGGESTIONS]]["Talk to Counselor","Check Cutoffs","Compare with another college"][[/SUGGESTIONS]]`;
            answeredWithTable = true;
          }
        }
        // The college's long sections from the profile export (about,
        // admissions, placements, …), read from disk only when asked about.
        const content = workbookProfile && workbookProfile.contentKey ? await getCollegeContent(workbookProfile.contentKey) : {};
        const college = withExportContent(workbookProfile, content);
        const hasExport = !!(workbookProfile && workbookProfile.exportSource);
        const highlightKeys = asksFees ? [] : requestedSections(message);
        const section = asksFees ? "" : questionSection(message);
        // "Tell me about X" also gets the one-table highlights overview.
        const asksOverview = /\b(about|overview|details|everything|full profile|complete profile|highlights|profile of)\b/i.test(message);
        const generalQuestion = !asksFees && !section && !highlightKeys.length;
        // Reviews, overviews and general questions show the college's live
        // vidyavision.com rating (the export's rating is the fallback).
        const liveRating =
          workbookProfile && !asksFees && (asksOverview || generalQuestion || highlightKeys.includes("reviews"))
            ? mergeRatings(await getLiveRating(workbookProfile.vidyavisionProfileUrl, exportRating(workbookProfile) || workbookProfile.rating), exportRating(workbookProfile))
            : null;
        let highlightSuggestions = null;
        const answerWith = (answer) => {
          fromLlm = false;
          rawReply = answer.text;
          highlightSuggestions = answer.suggestions;
          answeredWithTable = true;
        };

        // 1. "Full facilities / rankings details of X": that section in full.
        if (!answeredWithTable && (section === "facilitiesFull" || section === "rankingsFull")) {
          const full = buildSectionAnswer(college, content, section);
          if (full) answerWith(full);
        }
        // 2. NIRF / NAAC / recognitions / reviews / facilities / FAQ tables.
        if (!answeredWithTable && highlightKeys.length) {
          const highlights = buildHighlightsAnswer(college, message, { rating: liveRating });
          if (highlights) {
            const more = [];
            if (highlightKeys.includes("facilities") && content.facilities) more.push(`Full facilities details of ${c.name}`);
            if (highlightKeys.includes("rankings") && content.rankings) more.push(`Full rankings details of ${c.name}`);
            answerWith({ text: highlights.text, suggestions: [...more, ...highlights.suggestions].slice(0, 4) });
          }
        }
        // 3. Placements / admissions / scholarships / faculty / eligibility /
        //    courses / overview of X: that section in full.
        if (!answeredWithTable && section && hasExport) {
          const full = buildSectionAnswer(college, content, section);
          if (full) {
            // Courses: add the workbook's per-programme table when it has one.
            const programs = section === "courses" && profilePrograms.length ? buildProfileTable(profilePrograms, message) : "";
            answerWith(programs ? { ...full, text: `${full.text}\n\n${programs}` } : full);
          }
        }
        // 4. Anything else about the college: its complete profile.
        if (!answeredWithTable && hasExport && (generalQuestion || asksOverview)) {
          answerWith(buildProfileAnswer(college, content, liveRating));
        }

        if (!answeredWithTable) rawReply = "";

        if (!answeredWithTable) {
          const programTable = profilePrograms.length ? buildProfileTable(profilePrograms, message) : "";
          const collegeDataTable = buildCollegeDataTable(workbookProfile, message);
          const summaryTable = asksOverview ? buildHighlightsSummaryTable(workbookProfile, { rating: liveRating }) : "";
          const tables = [
            summaryTable && `**Key highlights — ${c.name}**\n\n${summaryTable}`,
            collegeDataTable,
            programTable,
          ].filter(Boolean).join("\n\n");
          if (tables) {
            const fullProfile = isFullProfileQuestion(message);
            rawReply = `Here is the ${fullProfile ? "workbook profile" : "information"} listed for ${c.name}. Check the official profile for updates.\n\n${tables}\n\n[[COLLEGE_CARD]]{"id":"${c.id}"}[[/COLLEGE_CARD]]`;
          }
        }

        if (answeredWithTable) {
          // The model's own card/suggestion markers may carry a guessed id, so
          // drop them and attach the card the knowledge base actually has.
          rawReply = rawReply
            .replace(/\[\[COLLEGE_CARD\]\][\s\S]*?\[\[\/COLLEGE_CARD\]\]/g, "")
            .replace(/\[\[SUGGESTIONS\]\][\s\S]*?\[\[\/SUGGESTIONS\]\]/g, "")
            .trim();
          rawReply += `\n\n[[COLLEGE_CARD]]{"id":"${c.id}"}[[/COLLEGE_CARD]]`;
          rawReply += `\n[[SUGGESTIONS]]${JSON.stringify(highlightSuggestions || ["Talk to Counselor", "Check Cutoffs", "Compare with another college"])}[[/SUGGESTIONS]]`;
        } else if (!rawReply) {
          rawReply = `Here's what VidyaVision lists for ${c.name} (${c.location || "India"}). [[COLLEGE_CARD]]{"id":"${c.id}"}[[/COLLEGE_CARD]]\n\nThe card shows courses, fees and scholarships from the VidyaVision profile — open it for the full official figures. [[SUGGESTIONS]]["Talk to Counselor","Check Cutoffs","Compare with another college"][[/SUGGESTIONS]]`;
        }

        const similarityQuery = [...session.history]
          .reverse()
          .find((turn) =>
            turn.role === "user" &&
            (detectCourse(turn.content) || detectEngineeringBranch(turn.content)) &&
            // Ignore a course asked about a different college earlier.
            (turn.content === message || findColleges(turn.content, 1).some((college) => college.id === c.id))
          )?.content || message;
        const similar = findSimilarColleges(c.id, similarityQuery, 2);
        if (similar.colleges.length) {
          rawReply += `\n\n[[TOP_COLLEGES]]${JSON.stringify({
            title: "Similar colleges",
            course: similar.course,
            colleges: similar.colleges,
          })}[[/TOP_COLLEGES]]`;
        }
      } else {
        // Check if the user asked about a specific institution that wasn't found.
        const asksAboutInstitution = /(college|university|institute)\b/i.test(message) ||
          /\b(tell me about|about|details of|info on|information about)\b/i.test(message);
        const mentionsSpecificName = /\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*\b/.test(message) ||
          /\b[A-Z]{2,}\b/.test(message);
        const scope = decideQuestionScope(message, gateIntent.intent, kbContext, previousHistory);
        if (scope === "out-of-scope") {
          rawReply = "I can only help with information available from VidyaVision, such as colleges, courses, exams, admissions, and counselling.";
        } else if (scope === "no-source" && asksAboutInstitution && mentionsSpecificName) {
          // Extract what looks like the institution name for a clear message.
          const location = extractLocation(message);
          const nearby = location ? topColleges({ location, limit: 3 }) : [];
          rawReply = nearby.length
            ? `I could not find that institution in VidyaVision's records. Here are some colleges${location ? ` near ${location.replace(/\b[a-z]/g, (ch) => ch.toUpperCase())}` : ""} you can explore instead. [[TOP_COLLEGES]]${JSON.stringify({ colleges: nearby, location: location || "", course: "" })}[[/TOP_COLLEGES]] [[SUGGESTIONS]]["Talk to Counselor"][[/SUGGESTIONS]]`
            : "I could not find that institution in VidyaVision's available records. The name may be spelled differently, or it may not be listed yet. Try the full official name, or ask about a different college.";
        } else if (scope === "no-source") {
          rawReply = "I couldn't find verified information about that in VidyaVision's available data. Try asking about a listed college, course, entrance exam, or admission topic.";
        } else {
          const messages = [{ role: "system", content: systemPrompt }, ...session.history];
          try {
            rawReply = fromLlm = await chatComplete(messages);
            // Shiksha always shows follow-up suggestions; if the model skipped
            // them, fall back to two always-answerable chips.
            if (!/\[\[SUGGESTIONS\]\]/.test(rawReply)) {
              rawReply += '\n\n[[SUGGESTIONS]]["Which engineering colleges can I explore in Telangana?","Talk to Counselor"][[/SUGGESTIONS]]';
            }
          } catch (e) {
            console.error("[chat] LLM failed, using local fallback:", e.message);
            rawReply = "I’m having trouble reaching the answer service right now. Please try again in a moment.";
          }
        }
      }

      ({ text: visibleReply, cards, suggestions } = await parseStructuredReply(rawReply, sessionId));
      visibleReply = stripMarkdown(visibleReply);

      // Store the cleaned, user-visible reply — not the raw LLM output with
      // its [[LEAD]]/[[SUGGESTIONS]]/etc. protocol markers — so those markers
      // don't pollute the prompt on the next turn.
      session.history.push({ role: "assistant", content: visibleReply });
      if (session.history.length > MAX_HISTORY_MESSAGES) {
        session.history = session.history.slice(-MAX_HISTORY_MESSAGES);
      }

      return {
        visibleReply,
        shouldStream: shouldStreamReply(fromLlm, visibleReply),
        cards,
        suggestions,
        faqs: pickFaqs(message),
        relatedLinks: buildRelatedLinks({
          college: matchedColleges.length ? matchedColleges[0] : null,
          exam: detectExam(message),
        }),
      };
    });

    const meta = {
      cards: result.cards,
      suggestions: result.suggestions,
      faqs: result.faqs,
      relatedLinks: result.relatedLinks,
    };

    // LLM-written text streams as text/plain with punctuation-aware pauses;
    // its cards, suggestions, FAQs and related links follow in the same
    // response as a JSON trailer. Deterministic replies stay one JSON body.
    if (result.shouldStream) {
      try {
        await sendStreamReply(res, result.visibleReply, meta);
        return;
      } catch (streamErr) {
        console.error("[chat] stream failed:", streamErr.message);
        if (res.headersSent) {
          if (!res.writableEnded) res.end();
          return;
        }
      }
    }

    res.json({
      reply: result.visibleReply,
      cards: result.cards,
      suggestions: result.suggestions,
      faqs: result.faqs,
      relatedLinks: result.relatedLinks,
    });
  } catch (err) {
    console.error("[chat] error:", err.message);
    res.status(500).json({
      error: "Sorry, something went wrong answering that. Please try again in a moment.",
    });
  }
});

module.exports = router;
module.exports.splitStreamTokens = splitStreamTokens;
module.exports.isLlmReplyTurn = isLlmReplyTurn;
module.exports.shouldStreamReply = shouldStreamReply;
module.exports.streamPace = streamPace;
module.exports.STREAM_META_SEPARATOR = STREAM_META_SEPARATOR;
