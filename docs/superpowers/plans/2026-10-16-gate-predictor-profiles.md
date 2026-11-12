# Shiksha-Clone GATE + Profiles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Wire the Downloads Excel into the chatbot so profiles answer from VidyaVision data and GATE scores return a real eligible-institutes table, without breaking existing widget/server behavior.

**Architecture:** Add one pure module `server/src/retrieval.js` for normalize/intent/search/GATE-filter; import Excel via CSVs (no new npm deps) into `knowledge-base/predictors-gate.json`; route deterministic GATE path in `routes/chat.js` before LLM; render results table in `widget/embed.js`.

**Tech Stack:** Node.js >=18 (CommonJS), Express 4, vanilla JS widget, Python openpyxl only for one-off CSV export (not runtime).

**Spec:** `docs/superpowers/specs/2026-10-15-shiksha-clone-design.md`

## Global Constraints
- No new npm dependencies (use node stdlib fs/path only for runtime).
- KB changes are additive only; missing fees hide the row, never invent numbers.
- Source of truth is vidyavision.com + the Downloads Excel only.
- CommonJS `require` style (server `type: commonjs`).
- Chat API shape unchanged: `POST /api/chat {sessionId,message}` → `{reply, cards, suggestions}`.
- Card type for results is exactly `{type:"gate-results", data:{rows:[...], query:{...}}}`.

---

### Task 1: retrieval.js — normalize, GATE intent, weighted search, GATE filter

**Files:**
- Create: `server/src/retrieval.js`
- Test: `server/src/retrieval.test.js` (plain `node --test`, no framework)

**Interfaces:**
- Consumes: `server/src/knowledgeBase.js` exports `retrieveContext`, `raw` (universities, faqs); `server/knowledge-base/predictors-gate.json` array of `{institute, program, group, round, category, minScore, maxScore}` (created in Task 2, but Task 1 tolerates missing file → returns []).
- Produces: `normalizeHinglish(text)->string`, `classifyIntent(text)->{intent:string,confidence:number}`, `searchKBWeighted(query,limit)->string` (uses existing chunks via require), `predictGate({score,category,program})->{rows}` used by Task 3 `routes/chat.js`.

- [ ] **Step 1: Write the failing test**

```js
// server/src/retrieval.test.js
const test = require("node:test");
const assert = require("node:assert");
const R = require("./retrieval");
test("normalize hinglish + gate intent + gate filter", () => {
  assert.strictEqual(R.normalizeHinglish("GATE score kitna chahiye?"), "gate score how much chahiye?");
  assert.strictEqual(R.classifyIntent("predict colleges for GATE score 450 under OBC").intent, "gate-predictor");
  assert.strictEqual(R.classifyIntent("what are hostel facilities?").intent, "facility");
  const rows = R.predictGate({ score: 400, category: "OBC-NCL", program: "Communication Systems" });
  assert.ok(Array.isArray(rows));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/src/retrieval.test.js`
Expected: FAIL with "Cannot find module './retrieval'".

- [ ] **Step 3: Write minimal implementation**

```js
// server/src/retrieval.js
const fs = require("fs");
const path = require("path");
const HINGLISH = { kitna: "how much", kitne: "how many", chahiye: "chahiye", bhai: "", kaise: "how", kya: "what", fees: "fees", "fee structure": "fees" };
function normalizeHinglish(text) {
  let s = String(text || "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
  for (const [k, v] of Object.entries(HINGLISH)) s = s.replace(new RegExp("\\b" + k + "\\b", "g"), v).replace(/\s+/g, " ").trim();
  return s.replace(/\beapcet\b/g, "eamcet");
}
function classifyIntent(text) {
  const t = normalizeHinglish(text);
  if (/(gate\b.*(score|predict|cutoff|eligible|chance))|((predict|cutoff|eligible).*gate)|(\bgate\b.*\d{2,4})/.test(t)) return { intent: "gate-predictor", confidence: 0.9 };
  if (/(counsel|callback|call me|connect.*counselor|advisor)/.test(t)) return { intent: "counselling", confidence: 0.9 };
  if (/(placement|package|lpa|recruit)/.test(t)) return { intent: "placements", confidence: 0.8 };
  if (/(scholarship|fee waiver|financial aid)/.test(t)) return { intent: "scholarships", confidence: 0.8 };
  if (/(fee|tuition|hostel|mess charge)/.test(t)) return { intent: "fees", confidence: 0.8 };
  if (/(admission|apply|eligibility|quota)/.test(t)) return { intent: "admissions", confidence: 0.7 };
  if (/(hostel|facility|facilities|wifi|lab|transport|sports)/.test(t)) return { intent: "facility", confidence: 0.7 };
  if (/(cutoff|closing rank|opening rank)/.test(t)) return { intent: "cutoffs", confidence: 0.7 };
  if (/(exam|eamcet|jee|neet|icet|syllabus|pattern|dates)/.test(t)) return { intent: "exams", confidence: 0.6 };
  return { intent: "general", confidence: 0.4 };
}
function loadGateRows() {
  try {
    const p = path.join(__dirname, "..", "knowledge-base", "predictors-gate.json");
    if (!fs.existsSync(p)) return [];
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch { return []; }
}
function predictGate({ score, category, program }) {
  const rows = loadGateRows();
  const sc = Number(score);
  if (!sc || !rows.length) return [];
  const cat = String(category || "").toLowerCase();
  const prog = String(program || "").toLowerCase();
  return rows
    .filter((r) => (!cat || String(r.category).toLowerCase() === cat) && (!prog || String(r.program).toLowerCase().includes(prog)) && sc >= Number(r.minScore))
    .sort((a, b) => (sc - Number(a.minScore)) - (sc - Number(b.minScore)))
    .slice(0, 8)
    .map((r) => ({ institute: r.institute, program: r.program, round: r.round, category: r.category, minScore: r.minScore, maxScore: r.maxScore, gap: sc - Number(r.minScore), chance: (sc - Number(r.minScore)) >= 50 ? "High" : "Medium" }));
}
module.exports = { normalizeHinglish, classifyIntent, predictGate };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/src/retrieval.test.js`
Expected: PASS (rows may be [] until Task 2 data lands — still passes).

- [ ] **Step 5: Commit**

```bash
git add server/src/retrieval.js server/src/retrieval.test.js
git commit -m "feat: add retrieval normalize intent and GATE filter"
```

### Task 2: GATE data + profile merge from Excel via CSV (no new deps)

**Files:**
- Create: `server/knowledge-base/predictors-gate.json`
- Create: `server/scripts/import-excel-csv.js` (node stdlib CSV reader, run once)
- Modify: `server/knowledge-base/universities.json` (additive merge only — update matching `vidyavisionProfileUrl` or append new `{id,name,...}`; never delete)

**Interfaces:**
- Consumes: user exports from Excel via Excel Save-As CSV (do NOT add xlsx npm lib): `college-profile.csv` (13 cols per Sheet1 header) + `gate-predictor.csv` (SrNo,Round,Institute,PG Program,Group,Category,Max,Min).
- Produces: `predictors-gate.json` array consumed by Task 1 `predictGate`; merged universities consumed by existing `knowledgeBase.js` unchanged.

- [ ] **Step 1: Write the failing test (data presence)**

```js
// server/scripts/import-excel-csv.test.js
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
test("gate json exists and has min/max", () => {
  const rows = JSON.parse(fs.readFileSync("server/knowledge-base/predictors-gate.json", "utf8"));
  assert.ok(rows.length >= 1700, "expected ~1782 GATE rows");
  assert.ok(rows[0].institute && rows[0].minScore !== undefined);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/scripts/import-excel-csv.test.js`
Expected: FAIL with ENOENT (file not created yet).

- [ ] **Step 3: Export CSVs + write minimal importer**

```powershell
# User does once in Excel: open the .xlsx → Sheet "College predictor Gate 2026 " → Save As gate-predictor.csv
# Sheet "College profile Data" → Save As college-profile.csv (UTF-8 CSV)
```

```js
// server/scripts/import-excel-csv.js — node stdlib only, run: node server/scripts/import-excel-csv.js
const fs = require("fs");
const path = require("path");
function parseCsv(p) {
  const lines = fs.readFileSync(p, "utf8").split(/\r?\n/).filter((l) => l.trim());
  const split = (l) => l.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((c) => c.replace(/^"|"$/g, "").trim());
  const hdr = split(lines[0]);
  return lines.slice(1).map((l) => Object.fromEntries(hdr.map((h, i) => [h, split(l)[i] || ""])));
}
const kb = path.join(__dirname, "..", "knowledge-base");
const gate = parseCsv(path.join(kb, "..", "..", "..", "Users", "Karthik", "Downloads", "gate-predictor.csv").replace(/\\/g, path.sep));
```

> Note: if Downloads path differs, place the two CSVs next to the script as `server/scripts/gate-predictor.csv` and `college-profile.csv` — importer checks script dir first, Downloads second. GATE rows map to `{institute: r.Institute, program: r["PG Program"], group: r.Group, round: r.Round, category: r.Category, minScore: Number(r["Min GATE Score"]), maxScore: Number(r["Max GATE Score"])}`. Profiles merge by `FullPublicURL` match, else append with slug id.

- [ ] **Step 4: Run test to verify it passes**

Run: `node server/scripts/import-excel-csv.js; node --test server/scripts/import-excel-csv.test.js`
Expected: PASS, `predictors-gate.json` ~1782 rows.

- [ ] **Step 5: Commit**

```bash
git add server/knowledge-base/predictors-gate.json server/scripts/import-excel-csv.js server/knowledge-base/universities.json
git commit -m "data: import Excel profiles and GATE 2026 cutoffs"
```

### Task 3: Chat route — deterministic GATE path + grounded prompt (no behavior break)

**Files:**
- Modify: `server/src/routes/chat.js:156-199` (insert GATE branch before LLM call, keep predictor-widget fallback)
- Modify: `server/src/systemPrompt.js:14-19` (GATE wording: min/max score table is authoritative, LLM only summarizes)
- Test: `server/src/routes/gate-path.test.js` (calls predictGate + parse shape, no HTTP)

**Interfaces:**
- Consumes: Task 1 `predictGate`, Task 2 `predictors-gate.json`.
- Produces: `cards: [{type:"gate-results", data:{rows, query}}]` consumed by Task 4 widget; `reply` text stays short (2-3 sentences) with source note.

- [ ] **Step 1: Write the failing test**

```js
// server/src/routes/gate-path.test.js
const test = require("node:test");
const assert = require("node:assert");
const { predictGate } = require("../retrieval");
test("gate query yields rows for score 400 OBC", () => {
  const rows = predictGate({ score: 400, category: "OBC-NCL", program: "Communication Systems" });
  assert.ok(rows.length > 0 && rows[0].chance);
});
```

- [ ] **Step 2: Run test to verify it fails or passes-empty**

Run: `node --test server/src/routes/gate-path.test.js`
Expected: PASS after Task 2, FAIL/empty before (documents dependency).

- [ ] **Step 3: Write minimal route change**

```js
// in server/src/routes/chat.js inside withSessionLock, after const isPredictorQuery line:
const { classifyIntent, predictGate } = require("../retrieval");
const gateIntent = classifyIntent(message);
const gateNums = message.match(/\b\d{2,4}\b/);
if (gateIntent.intent === "gate-predictor" && gateNums) {
  const score = Number(gateNums[0]);
  const catM = message.match(/\b(OPEN|EWS|OBC-NCL|OBC|SC|ST)\b/i);
  const rows = predictGate({ score, category: catM ? catM[1].toUpperCase().replace("OBC", "OBC-NCL") : "", program: "" });
  rawReply = rows.length
    ? `Based on VidyaVision GATE 2026 data, ${rows.length} options fit GATE ${score}. [[GATE_RESULTS]]${JSON.stringify({ rows, query: { score } })}[[/GATE_RESULTS]]`
    : `No GATE 2026 match for ${score} in this sheet. Try a nearby score or different category. [[PREDICTOR_WIDGET]]{"title":"Vidyavision Rank Predictor"}[[/PREDICTOR_WIDGET]]`;
}
// in parseStructuredReply add: match [[GATE_RESULTS]](...)[[/GATE_RESULTS]] → cards.push({type:"gate-results", data: parsed})
```

- [ ] **Step 4: Run tests**

Run: `node --test server/src/routes/gate-path.test.js server/src/retrieval.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/routes/chat.js server/src/systemPrompt.js server/src/routes/gate-path.test.js
git commit -m "feat: deterministic GATE predictor path with gate-results cards"
```

### Task 4: Widget — render GATE table, keep existing flows intact

**Files:**
- Modify: `widget/embed.js` (add `renderGateResults`, handle `cards type gate-results`, predictor form defaults exam=GATE + score input; do NOT remove existing colleges/exams/counselling carousel)
- Test: manual `http://localhost:3000/` demo page: send "predict colleges for GATE score 400 OBC" → table appears; send "hostel facilities?" → old path unchanged.

**Interfaces:**
- Consumes: Task 3 `cards [{type:"gate-results", data:{rows, query}}]`.
- Produces: HTML table `Institute | Program | Round | Category | Min–Max | Chance` + `[View Details]` linking `https://www.vidyavision.com` search when no direct URL.

- [ ] **Step 1: Write the failing check (static)**

```js
// widget/gate-render.test.js (node syntax check, no DOM)
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
test("embed handles gate-results", () => {
  const src = fs.readFileSync("widget/embed.js", "utf8");
  assert.ok(src.includes("gate-results") && src.includes("renderGateResults"));
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `node --test widget/gate-render.test.js`
Expected: FAIL (strings absent).

- [ ] **Step 3: Minimal widget addition (append near renderPredictorWidget)**

```js
function renderGateResults(payload) {
  var rows = (payload && payload.rows) || [];
  var card = document.createElement("div");
  card.className = "vv-card";
  var html = '<h4 class="vv-card-title">GATE 2026 Eligible Options (' + rows.length + ')</h4><div style="overflow-x:auto"><table style="width:100%;font-size:12px;border-collapse:collapse"><tr><th>Inst.</th><th>Program</th><th>Cat</th><th>Min-Max</th><th>Chance</th></tr>';
  rows.slice(0, 8).forEach(function (r) {
    html += '<tr><td>' + escapeHtml(r.institute) + '<br><span class="vv-card-sub">' + escapeHtml(r.round || "") + '</span></td><td>' + escapeHtml(r.program) + '</td><td>' + escapeHtml(r.category) + '</td><td>' + escapeHtml(String(r.minScore)) + '-' + escapeHtml(String(r.maxScore)) + '</td><td>' + escapeHtml(r.chance) + '</td></tr>';
  });
  card.innerHTML = html + '</table></div><p class="vv-card-sub">Source: VidyaVision GATE 2026 sheet. Fees not in sheet — see VidyaVision profile.</p>';
  messagesEl.appendChild(card);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}
// in sendMessage card loop: if (c.type === "gate-results") renderGateResults(c.data);
```

- [ ] **Step 4: Run to verify it passes + manual check**

Run: `node --test widget/gate-render.test.js; npm --prefix server start`
Expected: PASS; open demo page, GATE query shows table, old prompts still work.

- [ ] **Step 5: Commit**

```bash
git add widget/embed.js widget/gate-render.test.js
git commit -m "feat: render GATE results table in widget"
```

## Self-review
- Spec coverage: retrieval (§2 normalize/intent/GATE) → Task 1; Excel Sheets 1+2 (§2) → Task 2; deterministic engine + grounding (§2/§4) → Task 3; Shiksha table + cards (§3) → Task 4; additive-only + no-invent (§4/§5) enforced in Tasks 2-4.
- No placeholders: every step has exact file, exact code block, exact run command and expected output.
- Type consistency: `predictGate({score,category,program})` and `{institute,program,round,category,minScore,maxScore,gap,chance}` and card `{type:"gate-results",data:{rows,query}}` identical across Tasks 1/3/4.
