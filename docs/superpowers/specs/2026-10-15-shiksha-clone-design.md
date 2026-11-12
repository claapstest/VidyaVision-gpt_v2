# Shiksha-Clone for VidyaVision Chatbot — Design (2026-10-15)

Approach: A Evolve stack (approved). No new deps, no DB, no vector search.
Source of truth: vidyavision.com only (site pages + user-provided CSV/Excel).

## 1. Architecture & scope
- Keep: Express + JSON KB + Groq/OpenRouter (`openai/gpt-oss-120b`) + `leads.jsonl` + single-script `widget/embed.js`.
- New: `server/src/retrieval.js` (pure functions, no deps).
- KB additive only: `universities[].fees`, `universities[].cutoffs[]`, `universities[].placements`, `links{apply,brochure}`, new `predictors.json` (per-exam cutoff tables). Missing fields hide UI row, never break.
- Flow: `POST /api/chat {sessionId,message}` → normalize → intent+entities → searchKB / predictor engine → systemPrompt (grounded context only) → LLM → parser (`[[LEAD]]`, cards, suggestions, faqs) → widget.
- Out of scope: WhatsApp, login, vector DB, CRM webhook (seams left, not built).

## 2. Retrieval, intent, predictor (v3 — Excel reality, GATE only, approved)
- Excel source: `C:\Users\Karthik\Downloads\College ProfileData and College Predictor Data.xlsx`
  - `College profile Data` (104 rows): CollegeName|StateName|DistrictName|Estd|CollegeTypeName|CoEd|Minority|Recognition|ScholarshipsInfo|PlacementsInfo|FullPublicURL|CourseNames|SpecializationNames → feeds profile cards + courses. No fees in file.
  - `College predictor Gate 2026` (1782 rows): SrNo|Round|Institute|PG Program|Group|Category|Max GATE Score|Min GATE Score → feeds GATE predictor only. No UG (EAMCET/JEE/ICET) cutoffs.
- `normalizeHinglish(text)`: lowercase, ~40-entry Hinglish map, GATE/Graduate Aptitude alias, plural/typo strip.
- `classifyIntent(text)`: order gate-predictor (gate/score/predict + number) → counselling → placements/scholarships/admissions/courses/faqs. UG predictor intents disabled (return suggestions + counselling, no fake ranks).
- Predictor engine (deterministic): filter `where program~=X && category==Y && userScore >= MinScore` (score-above-min = eligible, Shiksha-style), sort by (userScore-MinScore) asc, top 8 with `{institute, program, round, category, minScore, maxScore, chance}`.
- Fees: not in Excel → fee card shows "Fees not in sheet — View VidyaVision profile ↗" link, never invented. Fee tabular upgrade waits on user fee docs.
- Import: extend `scripts/import-colleges.ps1` to read both sheets (Sheet1 → universities merge, Sheet2 → `predictors-gate.json`); keep existing widget/server behavior intact (additive only).

## 3. Widget UI (v3 best-guess — Shiksha layout, GATE focus)
- `renderGateResults`: table `Institute | Program | Round | Category | Min–Max GATE score | Your score vs cutoff | Chance` + [Details] (vidyavision URL when matched, else Shiksha-neutral text) + [Compare].
- Fee button: profile-link fallback (no fake table). College card keeps [View Details][Cutoffs][Compare][Free Counselling]; [Fee Breakdown] hidden until fee docs arrive (avoids fake data).
- Compare tray (max 2): side-by-side fees/cutoff/placements/location. Reuse `vv-card` styles, plain DOM, no libs.
- Every answer appends `suggestions[]` + `faqs[]` (existing `renderSuggestions` reused).

## 4. Grounding, errors, leads
- `systemPrompt.js`: intent-aware, includes only retrieved rows; rule: answer ONLY from rows, cite `vidyavisionProfileUrl`, never invent fees/ranks.
- Predictor/cutoff numbers bypass LLM ranking (engine output is authoritative).
- No hit → "I don't have that on VidyaVision yet" + 3 suggestions + counselling CTA. LLM fail → fallback + retry. Invalid rank → inline form error.
- Leads: keep `[[LEAD]]` marker; counselling intent auto-offers `leadForm`; `leadsStore.js` unchanged.

## 5. Testing & files
- Tests: `node --test`-style asserts, no framework: normalize cases, 15 intent samples, predictor fixture, fee-table missing-data render.
- Files: NEW `server/src/retrieval.js`; EDIT `systemPrompt.js`, `routes/chat.js`, `knowledge-base/*.json` (additive), `widget/embed.js`, `scripts/import-colleges.ps1` + `import-vidyavision.js`. Nothing else.
- Data needed: CSV/Excel above from vidyavision.com; else `npm run import:site` verification.

## Self-review
- No TBD/TODO; sections consistent (engine feeds cards widget renders); single-plan scope (retrieval+predictor+fees+cards); ambiguous UI accepted as best-guess per user ("Use your best guess"), flagged for visual check during implementation.

## Addendum 2026-10-16 — Shiksha parity pack (implemented, Excel-free)
- Recon: live shiksha.com widget (`#chat-window.gptVersion`, iframe `/common/ChatPlugin/shikshaGPTBox`, APIs `getGPTResponse`/`getInsightWidgetData`/`getContextualSuggestions`, email-gate enforced, welcome tabs incl. Scholarships/Comparisons/Top Colleges).
- Shipped: `retrieval.js` intents (compare, admission-chances, top-colleges) + `compareColleges`/`topColleges` (KB-only, no invented fees/ranks); `routes/chat.js` deterministic branches + `[[COMPARE]]`/`[[TOP_COLLEGES]]` cards + email-gate (FREE_ANSWERS=3, "May be later" +2, email unlock +5, counselling bypasses); `systemPrompt.js` grounding; `widget/embed.js` 7 pills, Scholarships tab, Compare + Top Colleges cards, Predictor College/Chances tabs, `renderCompare`/`renderTopColleges`, gate "May be later" button.
- Verified: `node --test` 4/4, live API (compare/top/gate/later/email), widget screenshots. Throwaway `parity-demo.html` deleted.

## Addendum 2026-10-18 — Excel import + fee scraping + RAG upgrade (implemented)
- Excel source split by what it actually contains: `College profile Data` (104 colleges; courses/specializations/recognition/scholarship+placement text; **no fees**) and `College predictor Gate 2026` (1782 rows; national NIT GATE cutoffs).
- `scripts/import-colleges.ps1` rewritten: MERGES into `universities.json` (keeps colleges absent from the workbook — the old version overwrote and would drop `gitam-university`, `chalapathi-institute-of-technology`); disambiguates same-name campuses via the unique URL slug (four "AU Campus" rows stay four); writes sheet 2 to `predictors-gate.json`, deduped 1782 → 891 distinct. Result: 19 → 106 colleges.
- `retrieval.js` `predictGate` dedupes GATE output per institute|program|category (workbook lists a program under several paper groups the widget doesn't show).
- Fee data (the one gap Excel could not fill): `scripts/scrape-fees.js` reads each college's VidyaVision profile, slices the real content container `col_Pro_content_Wrap` (skips the repeated site nav), and extracts the fee-section text → `knowledge-base/college-fees.json` (106/106 colleges, real numbers). Polite 1.5s delay, merges by collegeId.
- RAG upgrade in `knowledgeBase.js`: fee text folded into each university chunk; `retrieveContext` now IDF-weighted with a full-name phrase boost (rare tokens outrank common ones). `getCollegeCard` returns fees/courses/specializations/recognition.
- Deterministic college-info answer (works without the LLM): `retrieval.findColleges` (whole-word matching, name-phrase bonus against unstripped text) + a `routes/chat.js` branch that emits the existing `[[COLLEGE_CARD]]` when a named college plus a fact keyword (fees/courses/… ) is present; `widget/embed.js` college card renders a Fees block. Also fixed `classifyIntent` to recognise "Compare X and Y".
- Verified: `node --test` 14/14; live API (GATE score→NIT rows, college fees cards, compare, top-colleges); widget screenshot of the GITAM fee card.
- Known gap (not fixed): matching the alias "Godavari Global University" → `ggu-rajahmundry` needs an alias table; "godavari" is a shared district token across many East Godavari colleges.

