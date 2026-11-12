# VidyaVisionGPT — Shiksha Parity Redesign (no predictor) — Design (2026-11-12)

Reference screenshots captured live from shiksha.com's widget (2026-11-12):
`shiksha-widget-home.png`, `shiksha-widget-answer.png` (workspace root). These are the
pixel reference for the rebuild.

## Intent & why
Client (VidyaVision) wants a visual + functional twin of Shiksha's ShikshaGPT chatbot,
with the VidyaVision logo, minus anything "predictor". Approach B chosen: mimic the
look pixel-for-pixel (layout, typography, spacing, interactions), but branding
(name, logo, brand color) stays VidyaVision. Every college answer must show the data
the KB actually has, formatted the way Shiksha formats it.

## Goals
1. Welcome screen rebuilt as Shiksha's layout: product title + sub-line, tab bar
   (**Colleges | Exams | Comparisons | Top Colleges** — no Predictors tab), per-tab
   description line, sub-filter pill row (All + topic filters), 5 sample-question
   chips per tab. Clicking a sub-pill filters the chips (client-side).
   - Colleges: All, Admissions, Fees, Facility, Placements, Scholarships, College Cutoffs
   - Exams: All, Admit Card, Mock Test, Results, Important Dates, Syllabus
   - Comparisons: All, Compare Colleges
   - Top Colleges: All, Colleges by Location, Top Ranked Colleges
   - Existing extra topics (Courses, Counselling) keep their prompts as chips under
     the closest tab (Courses → Colleges, Counselling → its own pill row on Colleges),
     so no existing functionality is lost.
2. Answer rendering Shiksha-style: plain compact list under an "Answer" header
   (bold college names, links underlined), not card boxes. Structured outputs
   (compare table, top-colleges rows) keep tables but restyled to the same palette.
   College rows show Fees / Location / Rank / Rating lines **only when the KB has
   them** (never invented).
3. Per-answer enrichment blocks, in Shiksha order:
   - **Related Links**: 3–4 links from KB (college profile URL, exam page, VidyaVision
     directory pages). New `relatedLinks[]` from server.
   - **FAQs**: clickable "➤ question" chips (existing `faqs[]`), restyled as the ➤ list.
   - **"You might be interested in:"**: cross-tab sample questions (existing
     `suggestions[]`, labeled).
4. Persistent footer in the panel: **"Get Free Counselling"** button (existing
   counselling flow) + disclaimer line "VidyaVisionGPT is experimental & accuracy
   might vary."
5. Remove every predictor trace: Predictor tab/pills, gate-predictor intents and the
   `[[GATE]]` branch stay out of the welcome UI; direct score→college questions answer
   with cutoff *information* (predictors-gate.json as data) + counselling CTA, never a
   "your chances" verdict.
6. Email gate, lead capture ([[LEAD]]), Hinglish normalize, conversation context,
   scope guard: unchanged.

## Non-goals
- No predictor UI/logic (explicit client exclusion).
- No login, no vector DB, no new server deps, no CRM/WhatsApp.
- No copying of Shiksha's proprietary text, logos, images, or KB content — only
  layout/styling mimicry + VidyaVision's own data.

## Anti-goals (failure even if it works)
- Inventing fees, ranks, ratings, or cutoffs for anything not in the KB.
- Breaking existing features (leads, email gate, compare, exam alerts, profile tables).

## Builder-check resolutions (2026-11-12)
- **No predictor traces anywhere.** `faqs.json`'s "What is a College Predictor…" entry is
  excluded from FAQ blocks and predictor-tool URLs in `company.json` are excluded from
  `relatedLinks[]` (filter list in `chat.js`). Cutoff *information* stays; any
  "Check Cutoffs" action links to cutoff info, never to a predictor tool.
- **College answers keep every KB field.** Shiksha's compact row (Fees / Location /
  Rank / Rating, only when present) is the base; a single-college answer then shows the
  rest of what the KB has (courses, scholarships, placements, recognition, established)
  as Shiksha-styled sub-lines — `renderCollegeCard` is restyled, not deleted.
- **Chips under pills (settled 2026-11-12)** — pills render exactly as Shiksha's (part
  of the mimic), but sample chips under each pill include only questions the KB can
  answer today; existing 4-chip lists topped up to 5 with KB-answerable questions.
  Enabling Admit-Card/Mock-Test/Syllabus chips (exam data pack from the client) is
  explicitly deferred to a follow-up discussion after this redesign ships.

## Constraints
- Data honesty: Shiksha shows "Rating: 4.4/5" from its own database. Our Excel import
  has no ratings column and universities.json has rankings for only some colleges, so
  rating/rank lines render only when present. Client must supply ratings data if they
  want them shown — flagged, not worked around.
- "Every college data shown perfectly whatever they ask" holds exactly as far as the
  KB does: 17,908 college profiles (workbook), fees for the 106 VidyaVision colleges
  (scraped), GATE cutoff data, Telangana directories, exams, FAQs. Anything else gets
  the existing honest "not on VidyaVision yet" reply + suggestions.

## Approaches considered
- **A. Functional parity on current UI** — cheapest, but client explicitly wants the
  mimic. Rejected as final look.
- **B. Pixel-mimic rebuild (CHOSEN)** — Shiksha layout/typography with VidyaVision
  branding; all functionality from A included. Trades more CSS/DOM work for the exact
  client ask.
- **C. B + server "insight API" clone** (getContextualSuggestions-style endpoints) —
  rejected: same visible result with relatedLinks/faqs/suggestions in the existing
  chat response; extra endpoints are dead weight.

## Parts already decided
- Stack unchanged: Express + JSON KB + Groq/OpenRouter, single-file `widget/embed.js`,
  no new dependencies.
- Widget DOM restructured (tabs, pills, enrichment blocks, footer); ~most new work is
  CSS in embed.js. Server: `routes/chat.js` adds `relatedLinks[]` (and passes through
  existing `faqs[]`/`suggestions[]` on every reply); `retrieval.js` exposes rank/rating
  when the KB has them; predictor branches removed from intent dispatch.
- Brand color stays VidyaVision's current widget color; layout/spacing/typography
  match the screenshots.

## Left to the builder
- Exact CSS values (measure from screenshots); pill/tab a11y (buttons, aria-selected);
  keeping `vv-` namespace so host-site CSS never clashes; tests: intent cases for
  removed predictor paths, relatedLinks presence, chip-filter logic; `node --test`
  green + widget screenshots for the four tabs and one answer.
