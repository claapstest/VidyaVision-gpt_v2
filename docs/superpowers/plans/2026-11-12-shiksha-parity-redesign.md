# Shiksha-Parity Redesign (no predictor) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make VidyaVisionGPT a visual + functional twin of Shiksha's chatbot (tabbed welcome, per-answer Related Links / FAQs / "You might be interested in", Get-Free-Counselling footer) with zero predictor traces, on the existing stack.

**Architecture:** Data + small server module for the new per-answer enrichment (`faqs`, `relatedLinks` in the chat response); all UI work in the single-file `widget/embed.js` (restructured PROMPT_DATA, tab bar, sub-pill filtering, enrichment blocks, footer button). No new dependencies.

**Tech Stack:** Node/Express, JSON knowledge base, Groq/OpenRouter, vanilla-JS widget. Tests: `node --test` in `server/`.

**Spec:** `docs/superpowers/specs/2026-11-12-shiksha-parity-redesign-design.md`

## Global Constraints

- No new npm dependencies. All new CSS classes keep the `vv-` prefix.
- Never invent fees, ranks, ratings, or cutoffs; render a field only when the KB has it.
- No predictor UI, intents, or KB content anywhere (client exclusion).
- Brand stays VidyaVision: logo, existing brand color variables, header title "VidyaVisionGPT".
- Disclaimer text is exactly `VidyaVisionGPT is experimental & accuracy might vary` (already present).
- All server tests run with: `cd server && node --test`.

## Review Focus

- Predictor leakage through enrichment: a predictor FAQ/tool URL must never render as a chip or link → Task 1 test, Task 2 tests.
- A welcome chip the KB cannot answer reads as a broken bot → Task 3 pins chip copy to KB-covered phrasings; Task 5 clicks every chip and fails on honest-fallback replies.
- Missing KB fields must hide, never print "undefined"/"null" → Task 4 renders truthy fields only (screenshot check in Task 5).
- Host-site CSS clash → every new class/id prefixed `vv-` (Task 3/4 check steps).
- Older/cached widget against newer server (or vice versa): missing `faqs`/`relatedLinks` in a response must not throw → Task 4 guards with `(data.faqs || [])`.

**Decision recorded:** the email answer-gate from the Oct-16 addendum is no longer present in the current widget/server code; rebuilding it is out of scope for this redesign (spec line "email gate unchanged" was written under a wrong premise). Client question deferred.

---

### Task 1: Remove every predictor trace

**Files:**
- Modify: `server/src/retrieval.js:23-28` (classifyIntent gate-predictor branch)
- Modify: `server/knowledge-base/faqs.json:15-16` (delete the "What is a College Predictor…" FAQ object)
- Modify: `server/knowledge-base/company.json` (delete the `"College predictor tools for various entrance exams"` services entry at line 12 and the whole `collegePredictorTools` array, lines 31-42)
- Modify: `server/knowledge-base/site-content.json:27-32` (delete the `vidyavision-predictor-tools` entry object)
- Modify: `server/knowledge-base/cutoffs-review.json` only if it contains predictor-tool phrasing (grep; cutoff *data* stays)
- Test: `server/src/retrieval.test.js`

**Interfaces:**
- Produces: `classifyIntent` returns no `"gate-predictor"` intent ever; GATE-score questions return `{ intent: "cutoffs" | "general" }`.
- Produces: KB JSON contains no `/predictor/i` matches (grep = 0 in `server/knowledge-base/`).

- [ ] **Step 1: Write the failing test** in `server/src/retrieval.test.js`

```js
test("no gate-predictor intent is produced", () => {
  for (const q of ["I got 320 GATE score predictor", "predict colleges for gate score 85",
    "gate 340 score which colleges", "admission chances with 70 rank in JEE Main"]) {
    const r = classifyIntent(q);
    assert.notEqual(r.intent, "gate-predictor");
    assert.notEqual(r.intent, "admission-chances");
  }
});
```

(Existing tests may assert the old intents — update those assertions to the new expectations in the same step.)

- [ ] **Step 2: Run `cd server && node --test src/retrieval.test.js` — expect FAIL** (intents still produced).
- [ ] **Step 3: Implement** — in `classifyIntent`, delete the `gate-predictor` return (lines 25-27) and the `admission-chances` return (line 32-33) so those inputs fall through to `cutoffs`/`general`/`counselling`. Delete the four KB entries listed above. Cutoff *data* files (`predictors-gate.json`, `cutoffs.json`) stay untouched.
- [ ] **Step 4: Run `cd server && node --test` — expect all PASS.** Also verify `grep -ri "predictor" server/knowledge-base/` returns 0 matches (PowerShell: `Get-ChildItem server\knowledge-base -Filter *.json | Select-String predictor`).
- [ ] **Step 5: Commit** `git commit -m "feat: remove predictor intents and predictor KB content"`

### Task 2: Enrichment module — FAQs + Related Links in the chat response

**Files:**
- Create: `server/src/enrichment.js`
- Create: `server/src/enrichment.test.js`
- Modify: `server/src/routes/chat.js` (require + two call sites + response shape)

**Interfaces:**
- Consumes: `faqs.json` array of `{q, a}`; `exams.json` array with `{name, vidyavisionUrl}`; college objects with `name` and `vidyavisionProfileUrl` (may be undefined).
- Produces: `pickFaqs(message: string) -> Array<{q: string, a: string}>` (≤3, never a predictor FAQ, stable order = KB order when scores tie).
- Produces: `buildRelatedLinks({ college, exam }) -> Array<{label: string, url: string}>` (≤3; only truthy urls).
- Produces: chat response JSON gains `faqs` and `relatedLinks` arrays (smallTalk/early returns send `faqs: [], relatedLinks: []`).

- [ ] **Step 1: Write failing tests** in `server/src/enrichment.test.js`

```js
const { pickFaqs, buildRelatedLinks } = require("./enrichment");
// pickFaqs: returns ≤3; every q matches /^(?!.*predict)/i; questions relevant to
// "fee" query include a fee-related FAQ from faqs.json when one exists.
assert.ok(pickFaqs("What is the fee at KL University?").length <= 3);
assert.ok(pickFaqs("anything").every(f => !/predict/i.test(f.q)));
// buildRelatedLinks: college without profile URL contributes nothing (no undefined).
assert.deepEqual(buildRelatedLinks({ college: { name: "X" } }), []);
assert.deepEqual(buildRelatedLinks({ college: { name: "X", vidyavisionProfileUrl: "https://www.vidyavision.com/u/x" } })[0],
  { label: "X — VidyaVision profile", url: "https://www.vidyavision.com/u/x" });
```

- [ ] **Step 2: Run `cd server && node --test src/enrichment.test.js` — expect FAIL (module missing).**
- [ ] **Step 3: Implement `enrichment.js`:**
  - `pickFaqs(message)`: load `faqs.json`; drop entries where `/predict/i.test(f.q)`; score = count of message words (lowercased, length>3) appearing in `f.q`; keep score>0 in KB order, else first 2 general FAQs; slice(0,3).
  - `buildRelatedLinks({ college, exam })`: push `{label: college.name + " — VidyaVision profile", url: college.vidyavisionProfileUrl}` when url truthy; push `{label: exam.name + " — dates & details", url: exam.vidyavisionUrl}` when truthy; return slice(0,3).
- [ ] **Step 4: Wire into `routes/chat.js`:** require the module; in the final `res.json` (line 412) send `faqs` and `relatedLinks`; compute them once after `parseStructuredReply`: `const matched = matchedColleges[0]` is in scope only inside the lock — return them from the `withSessionLock` callback alongside `visibleReply/cards/suggestions` (smallTalk return adds `faqs: [], relatedLinks: []`).
- [ ] **Step 5: Run `cd server && node --test` — all PASS. Commit** `feat: add faqs and relatedLinks to chat response`

### Task 3: Welcome screen — Shiksha tab layout

**Files:**
- Modify: `widget/embed.js` — PROMPT_DATA (lines 21-93), topic pill bar (lines 446-455), `renderWelcomeScreen` (689-775), `renderPromptListForKey` (873-935), topic-pills click handler, welcome CSS block.

**Interfaces:**
- Consumes: nothing new.
- Produces: `PROMPT_DATA[tab] = { description: string, pills: [{ label, queries: string[] }] }` with `tabs = ["colleges", "exams", "comparisons", "topColleges"]`; welcome DOM: `.vv-tab-desc`, `.vv-subpill-row` with `.vv-subpill.active` buttons, `.vv-prompts-list` chips as today.

- [ ] **Step 1: Restructure PROMPT_DATA** to exactly this shape (chip copy pinned — all KB-answerable; `courses`/`counselling` keys deleted, their queries folded in):
  - `colleges.description` = "Ask your query related to admissions, fees, placements, cutoffs etc"; pills in order: All (existing `colleges.all` 5), Admissions (existing 3 + 2 new: "What is the B.Tech admission process at GITAM Deemed to be University?", "What is the direct admission process at Vignan University?"), Fees (existing 3 + 2 new: "What is the MBA fee at Vignan University?", "Show the fee table for Aditya University"), Facility (existing 3 + 2 new: "What hostel facilities are listed for Aditya University?", "What facilities are listed for SRM University, AP?"), Placements (existing 3 + 2 new: "Which companies visit GITAM Deemed to be University for placements?", "What placement information is listed for Aditya University?"), Scholarships (existing 3 + 2 new: "What scholarships are listed for KL University?", "What merit scholarships does VIT-AP University offer?"), College Cutoffs (replace the 3 admission-phrased ones with: "Which VidyaVision colleges have AP EAPCET cutoff records?", "What GATE cutoff data is listed on VidyaVision?", "Tell me about AP EAPCET cutoff data availability").
  - `exams.description` = "Get answer to your query related to dates, eligibility, results etc"; pills: All (existing 4 + 1 new: "What is the eligibility for AP EAPCET 2026?"), Results (new: "When will the AP EAPCET 2026 result be released?", "What is the NEET UG 2026 result date?"), Important Dates (new: "What are the JEE Main 2026 application dates?", "When is the TS EAMCET 2026 exam?"). (Admit Card / Mock Test / Syllabus pills intentionally omitted — deferred exam data pack.)
  - `comparisons.description` = "Compare colleges and courses"; pills: All (existing 4), Compare Colleges (same 4).
  - `topColleges.description` = "Explore colleges by location, course"; pills: All (existing 4), Colleges by Location (new: "B.Tech colleges in Hyderabad", "MBA colleges in Guntur"), Top Ranked Colleges (new: "Show B.Tech colleges in East Godavari", "Private universities in Andhra Pradesh").
- [ ] **Step 2: Pill bar** — keep only 4 tabs with labels `Colleges | Exams | Comparisons | Top Colleges` (data-index 0-3), same `vv-topic-pill` classes; delete Courses/Counselling pills. Keep the back-button behaviour keyed to tab index.
- [ ] **Step 3: renderWelcomeScreen** — for the active tab render: description `<p class="vv-tab-desc">`, then the sub-pill row (`All` first + that tab's pill labels, first one `active`), then the active pill's queries as `.vv-prompt-item` chips (existing chip renderer/click handler reused). Sub-pill click re-renders only the chip list (and toggles `.active`). Delete `renderPromptListForKey`'s old switch (lines ~891-935) — it reads from the new shape instead.
- [ ] **Step 4: CSS** — `.vv-tab-desc` (13px, #5b6470), `.vv-subpill` (pill radius, 1px #e3e6ea border, active = brand accent background/white text using the same color values the header already uses), chips unchanged. Verify every new class starts with `vv-`.
- [ ] **Step 5: Verify manually** — open `server/public/widget-host.html` with the server running; switch all 4 tabs; click every sub-pill; each shows ≥2 chips. Commit `feat: shiksha-style tabbed welcome screen (no predictor tab)`

### Task 4: Answer rendering + footer

**Files:**
- Modify: `widget/embed.js` — message rendering (around `renderMessageHtml`/`appendMessage`, lines 137-230 and the send flow at 777-880), `renderCollegeCard` (543-572), `renderSuggestions` (586-599), footer HTML (460-466), CSS block.

**Interfaces:**
- Consumes: response fields `faqs` (Task 2) and `relatedLinks` (Task 2).
- Produces: enrichment DOM blocks `.vv-related` (Related Links list), `.vv-faq-block` (`.vv-faq-item` chips with `➤`), label `.vv-interested` ("You might be interested in:"), footer `#vv-counselling-btn`.

- [ ] **Step 1: Enrichment blocks in the send flow** — after cards render, render in this order: reply text, cards, then if `(data.relatedLinks || []).length`: `<div class="vv-related"><div class="vv-block-title">Related Links</div>` + one `<a target="_blank" rel="noopener">` per link; then if `(data.faqs || []).length`: `<div class="vv-faq-block"><div class="vv-block-title">FAQs</div>` + per item a `<button class="vv-faq-item">➤ {q}</button>` whose click calls `sendMessage(f.q)`; then existing suggestions prefixed with `<div class="vv-interested">You might be interested in:</div>`. Both guards use the `|| []` form (Review Focus).
- [ ] **Step 2: renderCollegeCard restyle** — same data, Shiksha look: no heavy card box; name as bold line (link to `applyUrl` when present), then one plain line per present field: Fees summary, Location, courses count/specializations, scholarships, placements, recognition — each rendered only when truthy; keep the existing buttons row (View Details / Check Cutoffs / Compare / Free Counselling). Missing fields render nothing (no "undefined").
- [ ] **Step 3: Footer** — above the input bar add `<button id="vv-counselling-btn">Get Free Counselling</button>` (brand accent, full width) whose click runs the existing counselling flow (`sendMessage("I want free counselling")` — same target the Counselling pill used). Keep the disclaimer div as the last footer line.
- [ ] **Step 4: Verify** — widget still loads on `widget-host.html`; ask "What course fees are listed for Aditya University?" and see Related Links + FAQs + interested-in + footer button, no console errors. Commit `feat: shiksha-style answer blocks, counselling footer`

### Task 5: End-to-end verification + screenshots

**Files:** none (verification + final commit).

- [ ] **Step 1: `cd server && node --test` — all PASS.**
- [ ] **Step 2: Start the server (`npm start`), open `http://localhost:3000/widget-host.html` in Playwright.** (user opted out of screenshots — verification is functional only)
- [ ] **Step 3: Click every tab, then the FIRST chip of every tab and of every sub-pill of the Colleges tab; assert the reply is NOT the honest-fallback ("doesn't list", "couldn't find", "I can only help")** — a fallback means that chip's phrasing needs to change to a KB-covered phrasing; fix chip copy and re-click.
- [ ] **Step 4: Ask a named-college fee question; assert in the DOM** the fee table, college card, Related Links block, FAQs block, "You might be interested in:" label, and footer counselling button are present (count elements via `document.querySelectorAll`), no console errors.
- [ ] **Step 5: `grep` widget source for `vv-` compliance and no `predictor` string; commit any chip-copy fixes** `test: verify shiksha-parity widget end to end`
