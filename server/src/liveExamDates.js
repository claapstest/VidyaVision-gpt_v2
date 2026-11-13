// Live entrance-exam dates from each exam's vidyavision.com page.
//
// How the dates stay current:
// - A background refresher re-reads every exam page when the server starts
//   and every 6 hours (sequential, a few seconds apart), and saves the result
//   to knowledge-base/exam-dates-live.json so a restart keeps it.
// - Every exam question also refreshes that exam when its copy is older than
//   30 minutes. A slightly stale copy is answered at once while the refresh
//   runs in the background; with no live copy yet, the answer waits at most
//   4 seconds for the site.
// - If the site can't be reached at all, the dates table inside the imported
//   exam overview is used and labelled as saved data.
const fs = require("fs");
const path = require("path");
const { parseExamDates, parseMarkdownDateTables, parseUpdatedDate } = require("./examPage");

const USER_AGENT = "VidyaVisionChatbot/1.0 (+exam dates on the VidyaVision website chatbot)";
const FETCH_TIMEOUT_MS = 15000;
const ANSWER_WAIT_MS = 4000;
const FRESH_MS = 30 * 60 * 1000;
const REFRESH_EVERY_MS = 6 * 60 * 60 * 1000;
const REFRESH_GAP_MS = 2000;
const SNAPSHOT = path.join(__dirname, "..", "knowledge-base", "exam-dates-live.json");

const cache = new Map(); // url -> { at, value }
const inFlight = new Map(); // url -> Promise<value|null>
let fetchImpl = (...args) => fetch(...args);
let persist = true;

function isExamUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && /^(www\.)?vidyavision\.com$/i.test(u.hostname) && /^\/entrance-exam\/[^/]+\/?$/i.test(u.pathname);
  } catch (e) {
    return false;
  }
}

function loadSnapshot() {
  if (!persist) return;
  try {
    const saved = JSON.parse(fs.readFileSync(SNAPSHOT, "utf8"));
    for (const [url, entry] of Object.entries(saved || {})) {
      if (entry && entry.value && !cache.has(url)) cache.set(url, { at: Date.parse(entry.value.checkedAt) || 0, value: entry.value });
    }
  } catch (e) {
    // No snapshot yet.
  }
}

let snapshotTimer = null;
function saveSnapshotSoon() {
  if (!persist || snapshotTimer) return;
  snapshotTimer = setTimeout(() => {
    snapshotTimer = null;
    const out = {};
    for (const [url, entry] of cache) if (entry.value) out[url] = { value: entry.value };
    try {
      fs.writeFileSync(`${SNAPSHOT}.tmp`, JSON.stringify(out));
      fs.renameSync(`${SNAPSHOT}.tmp`, SNAPSHOT);
    } catch (e) {
      console.warn("[exam dates] could not save snapshot:", e.message);
    }
  }, 5000);
  if (snapshotTimer.unref) snapshotTimer.unref();
}

// Fetches one exam page; resolves to the live value or null. Never rejects.
function refresh(url) {
  if (inFlight.has(url)) return inFlight.get(url);
  const p = (async () => {
    try {
      const res = await fetchImpl(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();
      const value = { tables: parseExamDates(html), updated: parseUpdatedDate(html), checkedAt: new Date().toISOString(), source: "live" };
      if (value.tables.length) {
        cache.set(url, { at: Date.now(), value });
        saveSnapshotSoon();
        return value;
      }
      return null;
    } catch (err) {
      console.warn("[exam dates] live fetch failed:", url, err.message);
      return null;
    } finally {
      inFlight.delete(url);
    }
  })();
  inFlight.set(url, p);
  return p;
}

function savedDates(exam) {
  const tables = parseMarkdownDateTables(exam?.overview);
  return tables.length ? { tables, updated: exam?.updated || "", checkedAt: "", source: "saved" } : null;
}

// { tables: [{ title, headers, rows }], updated, checkedAt, source: "live" | "saved" } or null.
// `exam` is a record from knowledge-base/entrance-exams.json.
async function getExamDates(exam) {
  const url = String(exam?.url || "").trim();
  if (!isExamUrl(url)) return savedDates(exam);
  if (!cache.size) loadSnapshot();

  const hit = cache.get(url);
  if (hit && hit.value) {
    if (Date.now() - hit.at >= FRESH_MS) refresh(url); // update in the background
    return hit.value;
  }
  // Nothing live yet: wait a little for the site, else use the saved table
  // (the fetch keeps going and fills the cache for the next question).
  const live = await Promise.race([refresh(url), new Promise((r) => setTimeout(() => r(undefined), ANSWER_WAIT_MS).unref?.())]);
  return live || savedDates(exam);
}

// Re-reads every exam page now and then every 6 hours.
function startExamDateRefresher(exams, { everyMs = REFRESH_EVERY_MS, gapMs = REFRESH_GAP_MS } = {}) {
  loadSnapshot();
  const urls = [...new Set((exams || []).map((e) => String(e.url || "").trim()).filter(isExamUrl))];
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    let ok = 0;
    for (const url of urls) {
      const hit = cache.get(url);
      if (hit && Date.now() - hit.at < FRESH_MS) { ok++; continue; }
      if (await refresh(url)) ok++;
      await new Promise((r) => setTimeout(r, gapMs));
    }
    running = false;
    console.log(`[exam dates] refreshed ${ok}/${urls.length} exam pages from vidyavision.com`);
  };
  setTimeout(run, 10000).unref?.(); // let the server finish starting first
  const timer = setInterval(run, everyMs);
  timer.unref?.();
  return { run, stop: () => clearInterval(timer) };
}

module.exports = {
  getExamDates,
  startExamDateRefresher,
  isExamUrl,
  _setFetch(fn) { fetchImpl = fn; },
  _clearCache() { cache.clear(); inFlight.clear(); },
  _disablePersistence() { persist = false; },
};
