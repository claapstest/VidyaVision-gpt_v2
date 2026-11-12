const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");

const DATA_DIR = path.join(__dirname, "..", "data");
const LEADS_FILE = path.join(DATA_DIR, "leads.jsonl");

// Synchronous setup is fine here: this runs once at module load (server
// startup), not per-request, so it doesn't block the event loop during
// normal operation.
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(LEADS_FILE)) {
  fs.writeFileSync(LEADS_FILE, "");
}

/**
 * Leads are stored as JSON-Lines (one JSON object per line) in server/data/leads.jsonl.
 * This is a deliberately simple, dependency-free store so setup has zero
 * native build steps. Swap this module out later for Postgres/Google
 * Sheets/a CRM webhook — every other file only calls saveLead() / listLeads().
 */
async function saveLead(lead) {
  const record = {
    id: `lead_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    capturedAt: new Date().toISOString(),
    name: lead.name || "",
    email: lead.email || "",
    phone: lead.phone || "",
    interest: lead.interest || "",
    notes: lead.notes || "",
    sessionId: lead.sessionId || "",
  };
  await fsp.appendFile(LEADS_FILE, JSON.stringify(record) + "\n");
  return record;
}

async function listLeads() {
  const content = await fsp.readFile(LEADS_FILE, "utf8");
  return content
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .reverse(); // newest first
}

function leadsToCsv(leads) {
  const columns = ["id", "capturedAt", "name", "email", "phone", "interest", "notes", "sessionId"];
  const escape = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
  const rows = [columns.join(",")];
  for (const lead of leads) {
    rows.push(columns.map((col) => escape(lead[col])).join(","));
  }
  return rows.join("\n");
}

module.exports = { saveLead, listLeads, leadsToCsv };
