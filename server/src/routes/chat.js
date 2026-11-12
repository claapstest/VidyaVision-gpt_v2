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
const { buildHighlightsAnswer, buildHighlightsSummaryTable } = require("../collegeHighlights");

const router = express.Router();

const sessions = new Map();

const STREAM_MIN_CHAR_LENGTH = 40;
const STREAM_BASE_MS = 35;
const STREAM_PAUSE_AFTER_PERIOD_MS = 260;
const STREAM_PAUSE_AFTER_COMMA_MS = 120;
const STREAM_PAUSE_AFTER_NEWLINE_MS = 180;

// Marks the end of the streamed text in a text/plain reply. Anything after it
// is a JSON trailer with the cards and suggestions that belong to the reply,
// so structured parts arrive in the same response as the streamed text.
const STREAM_META_SEPARATOR = "\u001e";
const STREAM_PUNCT_RE = /[.,:;!?)\]}]/;

// Stream only replies whose text the LLM actually wrote; deterministic
// card/compare/table replies stay as one JSON response.
function isLlmReplyTurn(fromLlm, visibleReply) {
  return Boolean(fromLlm) && String(visibleReply || "").trim().length >= STREAM_MIN_CHAR_LENGTH;
}

// Splits text into word, whitespace, punctuation and newline tokens. Each
// token carries the extra pause to apply after it is written.
// "1,00,000" or "8.5" stays one word: punctuation between digits is not a pause.
function isNumericPunct(s, i) {
  return /[.,]/.test(s[i]) && /\d/.test(s[i - 1] || "") && /\d/.test(s[i + 1] || "");
}

function splitStreamTokens(text) {
  const tokens = [];
  const s = String(text || "");
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === "\n") {
      tokens.push({ text: "\n", pauseExtraMs: STREAM_PAUSE_AFTER_NEWLINE_MS });
      i++;
    } else if (/\s/.test(ch)) {
      // Any whitespace except newline, including non-breaking and thin
      // spaces (U+00A0, U+202F) that LLMs emit.
      let run = "";
      while (i < s.length && s[i] !== "\n" && /\s/.test(s[i])) run += s[i++];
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
      while (i < s.length && !/\s/.test(s[i]) && (!STREAM_PUNCT_RE.test(s[i]) || isNumericPunct(s, i))) run += s[i++];
      // Safety net: always consume at least one character so an unexpected
      // character can never stall the loop.
      if (!run) run = s[i++];
      tokens.push({ text: run, pauseExtraMs: 0 });
    }
  }
  return tokens.filter((t) => t.text.length > 0);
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

  for (const token of splitStreamTokens(reply)) {
    if (closed || res.writableEnded) break;
    res.write(token.text);
    await new Promise((resolve) => setTimeout(resolve, STREAM_BASE_MS + token.pauseExtraMs));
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
        return { visibleReply: smallTalkReply, cards: [], suggestions: [], faqs: [], relatedLinks: [] };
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
        // NIRF / NAAC / recognitions / reviews / facilities / FAQ questions get
        // their own tables from the college's profile (fee questions stay above).
        let highlightSuggestions = null;
        if (!answeredWithTable && !asksFees) {
          const highlights = buildHighlightsAnswer(workbookProfile, message);
          if (highlights) {
            fromLlm = false;
            rawReply = highlights.text;
            highlightSuggestions = highlights.suggestions;
            answeredWithTable = true;
          }
        }

        if (!answeredWithTable) rawReply = "";

        if (!answeredWithTable) {
          const programTable = profilePrograms.length ? buildProfileTable(profilePrograms, message) : "";
          const collegeDataTable = buildCollegeDataTable(workbookProfile, message);
          // "Tell me about X" also gets the one-table highlights overview.
          const asksOverview = /\b(about|overview|details|everything|full profile|complete profile|highlights|profile of)\b/i.test(message);
          const summaryTable = asksOverview ? buildHighlightsSummaryTable(workbookProfile) : "";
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
        const scope = decideQuestionScope(message, gateIntent.intent, kbContext);
        if (scope === "out-of-scope") {
          rawReply = "I can only help with information available from VidyaVision, such as colleges, courses, exams, admissions, and counselling.";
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
        shouldStream: isLlmReplyTurn(fromLlm, visibleReply),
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
module.exports.STREAM_META_SEPARATOR = STREAM_META_SEPARATOR;
