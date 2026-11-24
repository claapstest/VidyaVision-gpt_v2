# VidyaVision Website Chatbot

A chatbot for vidyavision.com that:
- Answers student questions about courses, universities, exams, and admissions
- Handles greetings and common conversational messages without requiring an LLM API key
- Uses recent conversation details to understand follow-up questions and student situations
- Suggests universities/colleges based on the student's course, budget, or location
- Shares application links and official/predictor tool links
- Collects lead information (name, email/phone, interest) naturally during the conversation
- Provides admission details instantly, grounded in a curated knowledge base (not hallucinated)

## How it works

```
Browser (any website)
   └─ widget/embed.js  →  single <script> tag, floating chat bubble
        │  POST /api/chat { sessionId, message }
        ▼
server/  (Node + Express)
   ├─ knowledgeBase.js   loads knowledge-base/*.json, does keyword retrieval per question
   ├─ systemPrompt.js     builds the instructions + relevant KB facts for this turn
   ├─ llmClient.js        calls Groq or OpenRouter (OpenAI-compatible /chat/completions)
   └─ leadsStore.js       appends captured leads to data/leads.jsonl
```

The model is instructed to answer **only** from the knowledge base content it's given — it will not invent fees, rankings, or dates for anything not in `server/knowledge-base/`.

## 1. Knowledge base (edit this first)

`server/knowledge-base/` contains the chatbot's college, exam, and company data:

| File | Contents |
|---|---|
| `company.json` | About VidyaVision, contact info, services, predictor tools, college counts |
| `universities.json` | Per-university facts: rankings, fees, exams accepted, highlights, links |
| `college-profile-data.json.gz` | Imported workbook profiles with course fees, duration, eligibility, admissions, scholarships, and placements |
| `exams.json` | Entrance exam details: full form, dates, eligibility, links |
| `courses.json` | Course categories and which exams they accept |
| `faqs.json` | Common Q&A pairs |

To merge the college catalog from a supported Excel workbook into the chatbot knowledge base, install Python's `openpyxl` package and run:

```powershell
cd server
py -m pip install openpyxl
py scripts\import-college-profile-data.py "C:\Users\Karthik\Downloads\CollegeprofileData23102026.xlsx"
```

This importer reads all worksheets, including sheets without a header row, and writes compressed data to `server/knowledge-base/college-profile-data.json.gz`. It imports course, specialization, duration, fee, eligibility, admission procedure, scholarship, placement, recognition, and profile-link data. Restart the server after importing. The existing PowerShell importer remains available for older workbooks with its documented layout.

The supplied workbook has been imported: all 17,910 data rows across four sheets were consolidated into 17,908 college profiles. The chatbot searches workbook course, fee, duration, eligibility, admissions, recognition, scholarships, and placements data. Ask about a named college for a readable table, or request its full workbook profile to see all available fields and program rows. Questions to try:
- What is the eligibility, duration, and listed fee for MBBS at Deben Mahata Government Medical College and Hospital?
- What courses, durations, and eligibility are listed for GITAM Deemed to be University?
- What course fees and admission procedures are listed for Aditya University?
- What specializations are listed at KL University?
- What scholarships are listed for A.J.K. Mass Communication Research Centre?
- What placement information is listed for Damodaram Sanjivayya National Law University?
- Show all Excel data for GITAM Deemed to be University.
- Which engineering colleges can I explore in Telangana?
- What is the eligibility and fee for MBBS at Deben Mahata Government Medical College and Hospital?
- Show colleges in Guntur with B.Tech courses.

Engineering college searches can also filter by the branches listed in each university's `specializations`, including common abbreviations such as CSE, ECE, and EEE. The chatbot shows the matching branch on each result when available.

To refresh Telangana college profiles from VidyaVision's public B.Tech, MBA, PGDM, and LLB directories, run `cd server` followed by `npm run import:telangana`. The importer checks `robots.txt`, pages through each directory, waits between requests, saves full profile text and detail sections to `server/knowledge-base/telangana-colleges.json`, and makes those colleges available to chatbot search. Use `node scripts/scrape-telangana-colleges.js --discover-only` from `server/` to count the directory entries without fetching profiles.

If a previous import was interrupted, run `npm run import:telangana -- --resume` from `server/` to reuse profiles already saved in `telangana-colleges.json` and fetch only missing profiles.

## 2. Set up the server

Requires Node.js 18+.

```sh
cd server
npm install
cp .env.example .env
```

Edit `server/.env`:

- `LLM_PROVIDER` — `groq` (free tier, start here) or `openrouter` (pay-as-you-go, switch later)
- `LLM_API_KEY` — from [console.groq.com/keys](https://console.groq.com/keys) or [openrouter.ai/keys](https://openrouter.ai/keys)
- `LLM_MODEL` — defaults to `openai/gpt-oss-120b`, which is available on **both** Groq and OpenRouter, so switching providers later is just changing `LLM_PROVIDER` + `LLM_API_KEY` — no other code changes needed.
- `ADMIN_TOKEN` — a long random string, used to view captured leads
- `ALLOWED_ORIGINS` — comma-separated list of domains allowed to embed the widget (e.g. `https://www.vidyavision.com`); use `*` while testing locally

Run it:

```sh
npm start
```

You should see:
```
VidyaVision chatbot server listening on http://localhost:3000
LLM provider: groq  model: openai/gpt-oss-120b
```

## 3. Embed the widget on the website

Before deploying, install the root development dependency and build the widget:

```sh
npm install
npm run build:widget
```

The build writes an obfuscated bundle to `widget/dist/`. The server serves that
bundle at `/widget/embed.js`; without a built bundle, it falls back to the
readable source at `widget/embed.js`.

For the assembled distribution, run `npm run build` from the repository root.
It copies readable server source to `dist/server/src`, copies the demo pages to
`dist/server/public`, and places the widget bundle and assets under `dist/widget`.

Add this one line before `</body>` on any page of vidyavision.com:

```html
<script src="https://YOUR-SERVER-DOMAIN/widget/embed.js" data-api-base="https://YOUR-SERVER-DOMAIN"></script>
```

That's it — a floating chat bubble appears bottom-right. It works on any site regardless of what it's built with (WordPress, static HTML, React, etc.) because it's plain JavaScript that injects its own DOM and styles, namespaced so it won't clash with existing site CSS.

For local testing, open `server/data/../..` — i.e. just open any local HTML file with:
```html
<script src="http://localhost:3000/widget/embed.js" data-api-base="http://localhost:3000"></script>
```

## 4. View captured leads

Leads are saved to `server/data/leads.jsonl` (plain text, one JSON record per line — easy to inspect, back up, or import elsewhere later).

The admin token must be sent as an `X-Admin-Token` header (not a `?token=` query
parameter — query strings end up in server logs and browser history):

- View as JSON: `curl -H "X-Admin-Token: YOUR_ADMIN_TOKEN" http://localhost:3000/api/admin/leads`
- Download as CSV: `curl -H "X-Admin-Token: YOUR_ADMIN_TOKEN" http://localhost:3000/api/admin/leads/csv -o leads.csv`

This file-based store has no database setup required. When you're ready for something more permanent (a real database, Google Sheets, or a CRM webhook), only `server/src/leadsStore.js` needs to change — every route calls `saveLead()` / `listLeads()` and doesn't care how they're implemented.

## 5. Switching from Groq (free) to OpenRouter (paid) later

Since `LLM_MODEL=openai/gpt-oss-120b` exists on both providers, switching is just:

```
LLM_PROVIDER=openrouter
LLM_API_KEY=sk-or-...   # from openrouter.ai
```

Restart the server — no other changes needed. You can also try `openai/gpt-oss-20b` (smaller/faster/cheaper) on either provider by changing `LLM_MODEL`.

## Notes / next steps

- The lead-capture protocol asks the model to emit a hidden `[[LEAD]]{...}[[/LEAD]]` marker once it has a name + contact method; the server strips this before showing the reply to the user and saves it to `leads.jsonl`. This works with any OpenAI-compatible chat model without relying on provider-specific "function calling" support.
- Conversation history is kept in-memory per browser session (`localStorage` session id) for up to 2 hours of inactivity. For multi-server deployments, move this to Redis.
- Knowledge retrieval is a simple keyword-overlap search — fine for a knowledge base of this size (dozens–low hundreds of entries). If the KB grows into the thousands of entries, consider a real vector/embedding search instead.
