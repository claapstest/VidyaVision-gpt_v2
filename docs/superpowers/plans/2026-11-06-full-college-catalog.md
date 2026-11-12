# Full College Catalog + Correct Fees Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Load all 17,910 workbook colleges into the chatbot and answer fee questions from each college's published per-course fee data.

**Architecture:** A PowerShell importer writes `college-profiles.json`. A Node catalog module merges it with the curated colleges by normalized profile URL. The fee scraper parses each college's `/courses` page into per-course rows. The chatbot answers fee questions deterministically from those rows and the widget renders a fee table.

**Tech Stack:** Node 18+ (CommonJS), Express, plain JSON knowledge base, PowerShell + Excel COM for the workbook, `node:test` for tests. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-06-full-college-catalog-design.md`

## Global Constraints

- No new runtime dependency.
- Never display an Excel fee. Fees come only from VidyaVision profile pages.
- Never render `0` or `0.00` as a fee.
- A missing fee is "not verified yet"; a page that publishes no fee is "not published".
- Curated college IDs never change; `college-fees.json` is keyed by them.
- This directory is not a git repository. Skip commit steps; use the stated verification as the checkpoint.

## Review Focus

These are the failure modes most likely to hurt a real user:

1. A college absent from the new catalog still opens its card and says "not found" — the merge must keep all curated colleges.
2. A fee from the workbook is attached to the wrong course — the import must not write fee rows at all.
3. A page with `-` or a range fee produces `₹0` or a midpoint — the parser must return `fee: null` and keep the display text.
4. A repeated name such as "Government Polytechnic" silently picks a random campus — the route must ask for name plus district.
5. The old 106 fee entries break after the schema change — `getCollegeFeeText` must keep the legacy `fees` prose working.

---

### Task 1: Import all four sheets

**Files:**
- Modify: `server/scripts/import-colleges.ps1`
- Output: `server/knowledge-base/college-profiles.json` (generated)
- Test: built-in self-check in the script

**Interfaces:**
- Produces: `college-profiles.json`, an array of
  `{ id, name, location, established, type, coEdStatus, minorityStatus, recognition[], courses[], specializations[], scholarshipsSummary, placementsSummary, eligibility, admissionProcedure, vidyavisionProfileUrl }`.
- Produces: `id` from the profile URL slug, unique across the file.

- [ ] **Step 1: Add the output parameter**

Add `[string]$ProfilesOutputPath = (Join-Path $PSScriptRoot "..\knowledge-base\college-profiles.json")` next to the existing output parameters.

- [ ] **Step 2: Replace the single-sheet read with a sheet loop**

For each worksheet:

- Read `A1`. If its trimmed text is `CollegeName`, build the header map from row 1 and start at row 2. Otherwise use the fixed 17-column order and start at row 1.
- Skip a row when the name is empty.
- Require the URL to start with `https://www.vidyavision.com/college/`; otherwise count it as invalid and skip it.
- Use the URL slug as `id`. If that ID is already used, use the district slug, then `-2`, `-3`.
- Capture `CourseDuration`, `CourseFee`, `Eligibility`, and `AdmissionProcedure` only as cleaned text fields; do not build per-course fee rows.

Keep the existing `Get-PlainText` and `Get-List` helpers. Add `[CourseCategoryName]` to the placeholder cleanup alongside `[COLLEGENAME]`, `[CityName]`, `[STATE]`.

- [ ] **Step 3: Detect the GATE sheet instead of assuming Sheet 2**

Look for a sheet whose row 1 contains both `Institute` and `PG Program`. Run the existing GATE block only for that sheet. If none exists, leave `predictors-gate.json` untouched.

- [ ] **Step 4: Write the profiles file and self-check**

Write `college-profiles.json` sorted by name. Then print and assert:

- total rows read and written,
- per-sheet row counts,
- duplicate IDs = 0,
- missing names = 0,
- missing/invalid URLs = 0,
- one sample row name and state.

Throw a non-zero exit when any assert fails.

- [ ] **Step 5: Run the importer on the real workbook**

Run:
```powershell
cd "C:\Users\Karthik\Desktop\chatbot website\server"
powershell -File .\scripts\import-colleges.ps1 -SourcePath "C:\Users\Karthik\Downloads\CollegeprofileData23102026.xlsx"
```
Expected: `17910` rows written, 0 duplicate IDs, 0 invalid URLs, Sheet1 3870 / Sheet2 10233 / Sheet3 3614 / Sheet4 193.

- [ ] **Step 6: Spot-check two rows**

Read the generated JSON and confirm:
- `Deben Mahata Government Medical College and Hospital` has `West Bengal`, `Public`, `courses` containing `Bachelor of Medicine and Bachelor of Surgery`.
- A `Government Polytechnic` row has a unique ID derived from its URL, not a numeric suffix collision.

Checkpoint: importer self-check passes on the real workbook.

---

### Task 2: Catalog merge module

**Files:**
- Create: `server/src/catalog.js`
- Test: `server/src/catalog.test.js`

**Interfaces:**
- `normalizeProfileUrl(url: string) -> string` — lowercase, strip `http(s)://`, `www.`, trailing slash.
- `mergeColleges(...lists: College[][]) -> College[]` — dedupe by normalized URL; earlier lists win scalar fields and `id`; `courses`, `specializations`, `recognition` are unioned; `profileDetails` / `profileText` keep the first non-empty value.
- `loadCatalog() -> College[]` — reads `universities.json`, `telangana-colleges.json`, and `college-profiles.json` from `server/knowledge-base`, then merges in that order.

- [ ] **Step 1: Write the failing tests**

Create `server/src/catalog.test.js`:

```js
const test = require("node:test");
const assert = require("node:assert");
const { normalizeProfileUrl, mergeColleges } = require("./catalog");

test("normalizeProfileUrl treats URL variants as one key", () => {
  assert.strictEqual(normalizeProfileUrl("https://www.vidyavision.com/college/foo/"), "vidyavision.com/college/foo");
  assert.strictEqual(normalizeProfileUrl("http://vidyavision.com/college/foo"), "vidyavision.com/college/foo");
});

test("merge keeps the curated id and fields, unions arrays", () => {
  const curated = [{ id: "kept-id", name: "Same College", vidyavisionProfileUrl: "https://www.vidyavision.com/college/same", type: "Deemed", courses: ["MBA"], profileText: "detail" }];
  const imported = [{ id: "same", name: "Same College", vidyavisionProfileUrl: "https://www.vidyavision.com/college/same/", type: "Private", courses: ["B.Tech"], specializations: ["CSE"] }];
  const [merged] = mergeColleges(curated, imported);
  assert.strictEqual(merged.id, "kept-id");
  assert.strictEqual(merged.type, "Deemed");
  assert.deepStrictEqual(merged.courses.sort(), ["B.Tech", "MBA"]);
  assert.deepStrictEqual(merged.specializations, ["CSE"]);
  assert.strictEqual(merged.profileText, "detail");
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test server/src/catalog.test.js`
Expected: FAIL with "Cannot find module './catalog'".

- [ ] **Step 3: Implement `server/src/catalog.js`**

Use `fs` and `path`, the same `KB_DIR` pattern as `knowledgeBase.js`, and the merge rules in the Interfaces block. Treat a college with no URL as keyed by `id:<id>`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test server/src/catalog.test.js`
Expected: PASS (2 tests).

Checkpoint: merge rules are pinned before they touch the live KB.

---

### Task 3: Structured fee parser

**Files:**
- Modify: `server/scripts/scrape-fees.js`
- Test: `server/scripts/scrape-fees.test.js`

**Interfaces:**
- `parseFeeAmount(text: string) -> { fee: number|null, feeDisplay: string }` — single amount gets a number; a range, per-semester, lakh/crore amount, or `-` gets `fee: null` and the cleaned display text.
- `parseCourseBlocks(html: string) -> CourseRow[]` where `CourseRow = { name, fullName, fee, feeDisplay, duration, specializations: string[], seats: number|null }`.
- `parseProfileFeeTable(html: string) -> CourseRow[]` — fallback parser for `Course | Category | Course Fee | Eligibility | Exams Accepted` rows.

- [ ] **Step 1: Write failing parser tests**

Append to `server/scripts/scrape-fees.test.js`:

```js
const { parseFeeAmount, parseCourseBlocks, parseProfileFeeTable } = require("./scrape-fees");

test("parseFeeAmount keeps ranges as display text and single values as numbers", () => {
  assert.deepStrictEqual(parseFeeAmount("Rs. 1,80,800.00"), { fee: 180800, feeDisplay: "Rs. 1,80,800.00" });
  assert.deepStrictEqual(parseFeeAmount("-"), { fee: null, feeDisplay: "" });
  assert.deepStrictEqual(parseFeeAmount("Rs1.00 - 1.40 Lakhs per year"), { fee: null, feeDisplay: "Rs1.00 - 1.40 Lakhs per year" });
});

test("parseCourseBlocks reads fee, duration, specializations and seats", () => {
  const html = `
    <li class='course-individual'>
      <div class='course-name'>B.E / B.Tech</div>
      <div class='course-full-name'>(Bachelor of Engineering / Technology)</div>
      <span class="head_small">Course Fee</span> Rs. 1,80,800.00
      <span class="head_small">Course Duration</span> 4 Year(s)
      <li class='specialization-of-college'><div class="specialization">Computer Science and Engineering</div><div class='seats'>120 Seats</div></li>
      <li class='specialization-of-college'><div class="specialization">Electrical and Electronics Engineering</div><div class='seats'>60 Seats</div></li>
    </li>`;
  const [row] = parseCourseBlocks(html);
  assert.strictEqual(row.name, "B.E / B.Tech");
  assert.strictEqual(row.fee, 180800);
  assert.strictEqual(row.duration, "4 Year(s)");
  assert.deepStrictEqual(row.specializations, ["Computer Science and Engineering", "Electrical and Electronics Engineering"]);
  assert.strictEqual(row.seats, 120);
});

test("parseCourseBlocks returns nothing for a page without course blocks", () => {
  assert.deepStrictEqual(parseCourseBlocks("<div>Hello</div>"), []);
});

test("parseProfileFeeTable falls back to the main profile table", () => {
  const html = `<table class="table table-striped"><tbody><tr><td>B.E / B.Tech</td><td>Engineering</td><td>Rs. 1,80,800.00</td><td>10+2</td><td>AP EAPCET</td></tr></tbody></table>`;
  const [row] = parseProfileFeeTable(html);
  assert.strictEqual(row.name, "B.E / B.Tech");
  assert.strictEqual(row.fee, 180800);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test server/scripts/scrape-fees.test.js`
Expected: FAIL with "parseFeeAmount is not a function".

- [ ] **Step 3: Implement the parsers**

Reuse `toText`/`decode`. For blocks, split on `course-individual` and read the first occurrence of each named field in the block. Exclude `course-name` / `course-full-name` from the specialization list. Cap `specializations` at 40 and text fields at 200 characters.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/scripts/scrape-fees.test.js`
Expected: PASS (6 tests, including the two existing tests).

- [ ] **Step 5: Verify against one live page**

Run:
```powershell
node -e "fetch('https://www.vidyavision.com/college/chalapathi-institute-of-technology-guntur/courses',{headers:{'User-Agent':'VidyaVisionChatbotKnowledgeImporter/1.0 (+local knowledge-base refresh)'}}).then(r=>r.text()).then(h=>console.log(JSON.stringify(require('./server/scripts/scrape-fees').parseCourseBlocks(h),null,1)))"
```
Expected: `B.E / B.Tech` at `180800` and `M.E / M.Tech` at `114000`, with specializations listed.

Checkpoint: parser returns the real Chalapathi fees.

---

### Task 4: Resumable fee scraper CLI

**Files:**
- Modify: `server/scripts/scrape-fees.js`
- Output: `server/knowledge-base/college-fees.json`

**Interfaces:**
- Entry shape: `{ collegeId, name, url, courses: CourseRow[], status: "parsed"|"none-published", fees: string, source, scrapedAt }`.
- Flags: `--limit=N`, `--delay=1500`, `--refresh`.
- Consumes: `loadCatalog()` from `server/src/catalog.js`.

- [ ] **Step 1: Replace the input list**

Replace the `universities.json` read with `const { loadCatalog } = require("../src/catalog");` and `const unis = loadCatalog();`.

- [ ] **Step 2: Implement fetch + parse with fallback**

For each college:

- Skip when `byId.has(u.id) && row.scrapedAt && !refresh`.
- Fetch `<url>/courses`; run `parseCourseBlocks`.
- If no rows, fetch `<url>`; run `parseProfileFeeTable`.
- Build `fees` prose from up to 8 rows as `"<name> — <feeDisplay> (<duration>)"`.
- Set `status: rows.length ? "parsed" : "none-published"`.
- On fetch error, do not write an entry; log and continue.

- [ ] **Step 3: Persist safely**

Write the full `college-fees.json` after every 25 completed colleges (and once at the end) so an interrupted run keeps its work. Preserve existing entries for colleges not in this run.

- [ ] **Step 4: Test with 20 colleges**

Run:
```powershell
cd "C:\Users\Karthik\Desktop\chatbot website\server"
node .\scripts\scrape-fees.js --limit=20
```
Expected: 20 entries with `scrapedAt`; at least one has `status: "parsed"` and courses with fees. Compare one against its live page.

- [ ] **Step 5: Verify resume behavior**

Run the same `--limit=20` again. Expected: it skips all 20 with `scrapedAt` and exits quickly.

Checkpoint: 20 real fee entries saved, re-run is a no-op.

---

### Task 5: Knowledge base fee rows

**Files:**
- Modify: `server/src/knowledgeBase.js`
- Test: `server/src/knowledgeBase.test.js`

**Interfaces:**
- `buildFeeRows(entry, max = 8) -> { name, fee, duration }[]` — `fee` is `feeDisplay` or formatted `fee`.
- `formatINR(amount: number) -> string` — `"Rs. 1,80,800"`.
- `getCollegeCard(id)` adds `feeRows` and `feeStatus` (`parsed`, `none-published`, `unscraped`).
- `getCollegeFeeText(id)` returns the row summary, falling back to the legacy `entry.fees` prose.

- [ ] **Step 1: Write failing tests**

Create `server/src/knowledgeBase.test.js`:

```js
const test = require("node:test");
const assert = require("node:assert");
const { buildFeeRows, formatINR } = require("./knowledgeBase");

test("buildFeeRows formats scraped rows and caps the list", () => {
  const rows = buildFeeRows({ courses: [{ name: "B.Tech", fee: 180800, feeDisplay: "Rs. 1,80,800.00", duration: "4 Year(s)" }] });
  assert.deepStrictEqual(rows, [{ name: "B.Tech", fee: "Rs. 1,80,800.00", duration: "4 Year(s)" }]);
  assert.strictEqual(buildFeeRows({ courses: Array.from({ length: 12 }, (_, i) => ({ name: "C" + i, feeDisplay: "Rs. 1" })) }).length, 8);
});

test("buildFeeRows returns nothing for an unscraped entry", () => {
  assert.deepStrictEqual(buildFeeRows({ fees: "old prose only" }), []);
});

test("formatINR uses Indian digit grouping", () => {
  assert.strictEqual(formatINR(180800), "Rs. 1,80,800");
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test server/src/knowledgeBase.test.js`
Expected: FAIL with "buildFeeRows is not a function".

- [ ] **Step 3: Use the catalog and add fee helpers**

Replace the local merge loop with `const universities = loadCatalog();` (keep the `raw.universities` export). Add `buildFeeRows` and `formatINR`.

Update `getCollegeCard` to include:

```js
feeRows: buildFeeRows(fee),
feeStatus: fee ? (fee.status || (fee.courses && fee.courses.length ? "parsed" : "none-published")) : "unscraped",
```

Update the summary chunk to append up to 5 fee rows.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/src/knowledgeBase.test.js`
Expected: PASS (3 tests).

- [ ] **Step 5: Verify the existing curated college still works**

Run:
```powershell
node -e "const kb=require('./server/src/knowledgeBase'); console.log(JSON.stringify(kb.getCollegeCard('chalapathi-institute-of-technology'),null,1))"
```
Expected: the curated ID resolves; `feeRows` has rows after Task 4 rescraped it, or the legacy text is still present.

Checkpoint: full catalog + fee rows load without breaking curated cards.

---

### Task 6: Deterministic fee reply and ambiguity guard

**Files:**
- Create: `server/src/feeReply.js`
- Test: `server/src/feeReply.test.js`
- Modify: `server/src/routes/chat.js`

**Interfaces:**
- `buildFeeReply(card) -> string` — a full reply with `[[COLLEGE_CARD]]{"id":"..."}[[/COLLEGE_CARD]]` and `[[SUGGESTIONS]]...[[/SUGGESTIONS]]`.
- Consumes: `getCollegeCard(id)`.

- [ ] **Step 1: Write failing tests**

Create `server/src/feeReply.test.js`:

```js
const test = require("node:test");
const assert = require("node:assert");
const { buildFeeReply } = require("./feeReply");

test("fee reply uses the scraped rows and never asks the LLM", () => {
  const reply = buildFeeReply({ id: "x", name: "X College", feeRows: [{ name: "B.Tech", fee: "Rs. 1,80,800", duration: "4 Year(s)" }] });
  assert.match(reply, /1,80,800/);
  assert.match(reply, /\[\[COLLEGE_CARD\]\]/);
});

test("none-published and unscraped produce different wording", () => {
  assert.match(buildFeeReply({ id: "x", name: "X", feeStatus: "none-published" }), /does not publish/i);
  assert.match(buildFeeReply({ id: "x", name: "X", feeStatus: "unscraped" }), /not verified/i);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test server/src/feeReply.test.js`
Expected: FAIL with "Cannot find module './feeReply'".

- [ ] **Step 3: Implement `buildFeeReply`**

Three branches:

- `feeRows.length`: list up to 8 `name — fee (duration)` lines, then the card and suggestions.
- `feeStatus === "none-published"`: "VidyaVision does not publish a fee for <name>."
- Otherwise: "I don't have a verified fee for <name> yet."

Always link the profile and include the card marker.

- [ ] **Step 4: Modify the route**

In the `matchedColleges.length && collegeInfoQuery` branch:

- Replace the LLM fee-table block with `rawReply = buildFeeReply(getCollegeCard(c.id))`.
- Keep the non-fee college-info card reply unchanged.
- Before this branch, if `findColleges(message, 3)` returns two matches with the same lowercased name, return: "I found more than one <name>. Type the full name with its district (for example, <name>, Pune) so I pick the right campus." plus suggestions.

Remove the now-unused `hasFeeTable` helper if nothing else calls it.

- [ ] **Step 5: Run tests to verify they pass**

Run: `node --test server/src/feeReply.test.js`
Expected: PASS (2 tests).

Checkpoint: fee answers are deterministic and the LLM is out of the number path.

---

### Task 7: Fee table in the widget

**Files:**
- Modify: `widget/embed.js`

**Interfaces:**
- Consumes: `cardData.feeRows`, `cardData.feeStatus`, `cardData.fees`.

- [ ] **Step 1: Replace the fee paragraph**

In `renderCollegeCard`, replace the single `cardData.fees` block with:

```js
renderFeeBlock(cardData)
```

Add a helper above `renderCollegeCard`:

- `feeRows.length`: an HTML `<table>` with `Course | Fee | Duration`, max 8 rows, inline styles matching the card (`font-size:13px`, border-collapse, muted header).
- No rows and `feeStatus === "none-published"`: "Fee not published on VidyaVision."
- No rows and `feeStatus === "unscraped"`: "Fee not verified yet — view the VidyaVision profile."
- Legacy `fees` prose and no rows: show the existing truncated text (migration path for the 106 curated colleges).

- [ ] **Step 2: Verify escaping and clipping**

Every `name`, `fee`, `duration` goes through `escapeHtml` + `decodeEntities`. Cap long fee strings at 80 characters.

- [ ] **Step 3: Manual check with a real card**

Start the server (`npm start` in `server/`) and open `http://localhost:3000/widget-host.html`. Ask "fees of Chalapathi Institute of Technology". Expected: a 5-row-or-fewer fee table, no raw HTML, no `₹0`.

Checkpoint: card shows the same numbers as the live page.

---

### Task 8: Run the pipeline end to end

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Run all tests**

Run from `server/`:
```powershell
node --test src scripts
```
Expected: all existing tests plus the new catalog, knowledgeBase, feeReply, and scraper tests pass.

- [ ] **Step 2: Run the importer**

```powershell
cd "C:\Users\Karthik\Desktop\chatbot website\server"
powershell -File .\scripts\import-colleges.ps1 -SourcePath "C:\Users\Karthik\Downloads\CollegeprofileData23102026.xlsx"
```
Expected self-check: 17,910 profiles, 0 duplicate IDs, 0 invalid URLs.

- [ ] **Step 3: Dry-run 20 fee pages and inspect**

```powershell
node .\scripts\scrape-fees.js --limit=20
```
Open 3 of the 20 live pages and confirm the parsed numbers match. Confirm one `none-published` page exists or check a known `-` page.

- [ ] **Step 4: Start the full scrape in the background**

```powershell
node .\scripts\scrape-fees.js --delay=1500
```
Expected: ~7.5 hours; resumable. While it runs, the chatbot serves already-scraped colleges and says "not verified yet" for the rest.

- [ ] **Step 5: Spot-check 10 colleges after the run**

Cover: a published single fee, a range, a `-`, a college with many specializations, a curated college, and a college that only exists in the new catalog. Confirm the widget table and the API reply agree with the live page.

- [ ] **Step 6: Update README**

Add:

- the new `college-profiles.json` file and 17,910-college count,
- `scrape-fees.js` structured output and resume flags,
- the rule that fees are shown per course from profile pages and never from the Excel fee column.

Checkpoint: all tests pass, import self-check passes, dry-run numbers match the live site, full scrape running.

---

## Self-Review

- Spec coverage: import (§5.1 → Task 1), scraper (§5.2 → Tasks 3–4), loader (§5.3 → Tasks 2, 5), chat (§5.4 → Task 6), widget (§5.5 → Task 7), errors (§5.6 → Tasks 3, 6), tests (§6 → Tasks 2–6), rollout (§8 → Task 8).
- No TBDs or "handle edge cases" steps.
- Names match across tasks: `mergeColleges`, `loadCatalog`, `parseCourseBlocks`, `parseProfileFeeTable`, `buildFeeRows`, `buildFeeReply`, `feeStatus`.
- Review Focus items are pinned: #1 Task 2 test, #2 Tasks 1/4 (no fee rows from Excel), #3 Task 3 tests, #4 Task 6 route guard, #5 Task 5 fallback.
