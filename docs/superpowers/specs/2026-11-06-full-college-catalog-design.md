# Full College Catalog + Correct Fees — Design (2026-11-06)

Approach: extend the current JSON knowledge base (approved). No database, no vector search, no new runtime dependency.

Source of truth: `CollegeprofileData23102026.xlsx` for profile fields, vidyavision.com profile pages for per-course fees.

## 1. Intent

The chatbot should cover every college in the workbook (17,910 rows across 4 sheets) and answer fee questions with the fee the college actually publishes — never a guessed number and never an Excel fee attached to the wrong course.

## 2. What the data actually contains

- Sheet1: 3,870 rows, header row present.
- Sheet2: 10,233 rows, **no header row** (row 1 is data).
- Sheet3: 3,614 rows, header row present.
- Sheet4: 193 rows, **no header row**.
- 17,910 unique profile URLs, 17,111 distinct names (generic repeats such as "Government Polytechnic").
- 35 states; 2,493 distinct course-name strings.
- `CourseFee` is empty for 23.5% of rows. Where present it is a comma list.
- `CourseFee` aligns 1:1 with `CourseNames` on only 9,465 rows (53%); `CourseDuration` on 11,435 (64%). The rest cannot be mapped safely.
- `SpecializationName` is one flat list across all courses, not aligned to fees.
- Scholarship/placement fields contain HTML and `[COLLEGENAME]`, `[CityName]`, `[STATE]` placeholders.

Conclusion: Excel fees alone cannot produce a correct per-course fee structure. The VidyaVision profile pages can.

## 3. Fee source

Each college has a server-rendered `/college/<slug>/courses` page containing course blocks:

```
course-individual
  course-name          B.E / B.Tech
  course-full-name     (Bachelor of Engineering / Technology)
  Course Fee           Rs. 1,80,800.00
  Course Duration      4 Year(s)
  specialization-of-college  Computer Science and Engineering / 120 Seats
```

The main profile page also has a `Course | Category | Course Fee | Eligibility | Exams Accepted` table. The `/courses` page is the primary source; the main page is the fallback.

Some pages publish `-` for a fee (e.g. DMGMCH MBBS). That means "not published", never "free".

robots.txt allows these pages. Use the existing importer UA and a 1.5s delay. One sequential pass over 17,910 pages is about 7.5 hours. The job is resumable, so it can run in the background while the chatbot continues serving Excel data.

## 4. Approaches considered

1. **Excel fees only** — rejected. Half the fee lists cannot be tied to the right course.
2. **Scrape each college's `/courses` page, merge with Excel profile fields** — chosen. Correct per-course fees, existing scraper and KB pattern reused, no new dependency.
3. **Full-site scrape plus embeddings** — rejected. Adds cost and a dependency without fixing the fee mapping.

## 5. How it is built

### 5.1 Import (`server/scripts/import-colleges.ps1`, extended)

- Loop all worksheets.
- Detect a header row by `A1 == "CollegeName"`; otherwise treat row 1 as data. This is what makes Sheet2 and Sheet4 work.
- Accept both `SpecializationName` and `SpecializationNames`.
- HTML-decode, strip tags, collapse whitespace, replace `[COLLEGENAME]`/`[CityName]`/`[STATE]`/`[CourseCategoryName]`, drop `NULL` and `0.00` fee placeholders.
- Write a new `knowledge-base/college-profiles.json`. Do not overwrite `universities.json`; the 106 curated colleges keep their scraped detail and profiles.
- Sheet2/Sheet4 use the same 17 columns in the same order as Sheet1 (verified against the workbook). The importer validates each row (name non-empty, URL starts with `https://www.vidyavision.com/college/`) and aborts the row with a count if not, rather than silently shifting columns.
- GATE: the new workbook has no predictor sheet. The GATE block stays in the script and runs only if a sheet has the old `Institute` / `PG Program` headers; otherwise `predictors-gate.json` is left untouched.
- ID = profile URL slug (unique). Fallback: name + district, then numeric suffix.
- PowerShell self-check at the end: print rows read/written per sheet, duplicate IDs, missing URLs, and fail non-zero if any check fails. Pure assertions, no Pester dependency.
- Merge with existing colleges by normalized profile URL at load time (trim, lowercase, drop trailing slash, ignore `http`/`https` and `www`). This runs in `knowledgeBase.js`.

### 5.2 Fee scrape (`server/scripts/scrape-fees.js`, upgraded)

- Input: the merged college list (full catalog).
- Fetch `<vidyavisionProfileUrl>/courses`.
- Parse each `course-individual` block: course name, full name, fee (numeric + display), duration, specializations, seats.
- Fallback: parse the main profile page fee table.
- Extend `college-fees.json` entries to:

```json
{
  "collegeId": "...",
  "name": "...",
  "url": "...",
  "courses": [
    { "name": "B.E / B.Tech", "fullName": "...", "fee": 180800, "feeDisplay": "Rs. 1,80,800.00",
      "duration": "4 Year(s)", "specializations": ["Computer Science and Engineering"], "seats": 120 }
  ],
  "status": "parsed",
  "fees": "B.E / B.Tech — Rs. 1,80,800.00 (4 Year(s)); ...",
  "source": "courses-page",
  "scrapedAt": "..."
}
```

- `status` is `parsed` (fee rows found), `none-published` (page reached, no fee published), or absent (not scraped yet). This lets the chatbot say "not verified yet" instead of falsely saying "not published".
- `fee` is numeric only for a single parseable amount. Ranges, per-semester amounts and "1.00 - 1.40 Lakhs" stay in `feeDisplay`; `fee` is `null`. Never guess a midpoint.
- Keep the existing `fees` prose field so nothing that reads it breaks.
- Flags: `--limit=N`, `--delay=1500`, `--only-missing`. Re-running skips entries whose `scrapedAt` is newer than the profile's import time.
- Record failures without a fee and without `scrapedAt`, so they retry next run.
- No Excel fee is written to `feeRows`. Correct fees come from the pages only; Excel fees are not displayed at all.

### 5.3 Knowledge base (`server/src/knowledgeBase.js`)

- Load `college-profiles.json`, merge it with `universities.json` + `telangana-colleges.json` by normalized profile URL, expose the merged list as `raw.universities` so existing `findColleges` / `topColleges` work unchanged.
- Merge precedence: curated records win. Keep the curated `id` (the existing `college-fees.json` is keyed by it) and keep curated profile fields. Workbook fields only fill gaps or add new arrays (`courses`, `specializations` are unioned). Workbook-only colleges use the slug ID. This prevents the 106 curated and 648 Telangana entries from being renamed or overwritten.
- Build one summary chunk per college. Include fee rows only when present, capped at 8 rows.
- `getCollegeCard(id)` returns `feeRows` plus the existing `fees` string.
- `getCollegeFeeText(id)` builds a deterministic fee summary from `feeRows`.

### 5.4 Chat flow (`server/src/routes/chat.js`)

- Fee question naming a college: reply deterministically from `feeRows`, attach the college card. No LLM table and no second retry, so the numbers cannot be rewritten.
- Fee entry present with `status: "none-published"`: say VidyaVision does not publish a fee for that college, link the profile, offer counselling.
- No fee entry yet (scrape not run for that college): say the fee is not verified yet, link the profile, offer counselling. Never call it "not published".
- Browse queries ("MBA colleges in Karnataka") use the full merged catalog. Results stay an explore list, never a ranking.
- Generic repeated names ("Government Polytechnic"): prefer an exact/full-name phrase match; if several remain, ask for the full name with district (e.g. "Government Polytechnic, Pune"). No pending-question session state is added; the next query must contain both.

### 5.5 Widget (`widget/embed.js`)

- `renderCollegeCard` renders `feeRows` as a small `Course | Fee | Duration` table, max 8 rows, with "View all on VidyaVision" linking to the profile.
- When `feeRows` is absent, show the status line from §5.4, not the old prose fees.

### 5.6 Errors and honesty rules

- Scrape failure = no entry, retried next run; the bot says "not verified yet", not "not published".
- `-` from the page = `none-published` = "Fee not published".
- Never render `0` or `0.00` as a fee.
- Never display an Excel fee; there is no per-course mapping to trust.
- Every fee display links to the VidyaVision profile.

## 6. Tests

Following the existing `node --test` style:

- Scraper parser: fixture with a fee page, a `-` fee page, a range fee, and a page with no course blocks.
- Loader: merged catalog count, URL-normalized merge keeps curated IDs, feeRows on a college card, `none-published` card, unscraped card.
- Chat: fee query returns the scraped number without calling the LLM; unknown college invents nothing; unscraped and `none-published` produce different replies.
- Browse: `topColleges` finds a college that only exists in the new catalog.
- Import: PowerShell self-check (counts, duplicates, missing URLs, sample rows) because the importer uses Excel COM and is not runnable under `node --test`.

## 7. Files

| File | Change |
|---|---|
| `server/scripts/import-colleges.ps1` | all sheets, header detection, new output file, cleaning |
| `server/scripts/scrape-fees.js` | structured `/courses` parser, resume, fallback |
| `server/scripts/scrape-fees.test.js` | parser fixtures |
| `server/knowledge-base/college-profiles.json` | new, generated |
| `server/knowledge-base/college-fees.json` | regenerated/expanded |
| `server/src/knowledgeBase.js` | load/merge profiles, feeRows, deterministic fee text |
| `server/src/routes/chat.js` | deterministic fee answer, ambiguity handling |
| `server/src/retrieval.js` | only if the repeated-name test proves it needs a tie-break |
| `widget/embed.js` | fee table in college card |
| `README.md` | import + scrape instructions |

## 8. Rollout

1. Import all 4 sheets, verify counts and a few known colleges.
2. Verify browse queries against the full catalog.
3. Run the fee scrape against 20 colleges, check parsed numbers against the live pages.
4. Run the rest in the background (resumable), then restart the server.
5. Spot-check 10 colleges with published, zero, and missing fees.

## 9. My calls (check these when reviewing)

- 1.5s delay, ~7.5h sequential scrape. Lowering to 1s roughly halves it; I chose the polite default.
- Fee is shown per course, not per specialization, because the site publishes one fee per course.
- No Excel fee is shown at all. Until a college is scraped the bot says "not verified yet"; a scraped page that publishes no fee says "not published".
- Fee ranges/semester fees are shown as the page's text, with no numeric midpoint.
- Curated records win on merge; curated IDs stay stable so existing fee keys keep working.
- The full catalog is a new file merged at load time; `universities.json` is not rewritten.
- The GATE predictor file is left untouched by this workbook, and the old GATE import still works if a predictor sheet is present.
- No new dependency; parsing is plain regex/string code with fixtures.
- Import verification is a PowerShell self-check plus manual spot-checks, not `node --test` (Excel COM cannot run there).

## Self-review

No TBDs. Every requirement traces to a file and a test. The one external risk (scrape duration) is stated with a resumable design and a fallback, and no fee is ever invented.
