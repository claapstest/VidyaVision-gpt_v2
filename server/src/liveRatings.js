// Live college ratings from vidyavision.com, fetched when a college card is
// shown and cached for 24 hours.
//
// Only the start of the page is read: the ratings sit in its first ~15 KB, so
// the download stops as soon as they have all been seen (or after 64 KB).
// A failed or slow fetch never breaks an answer: it falls back to the rating
// saved by the profile crawl, or to no rating.
const { parseRatings, hasAllRatings } = require("./vidyavisionPage");

const USER_AGENT = "VidyaVisionChatbot/1.0 (+college ratings on the VidyaVision website chatbot)";
const TIMEOUT_MS = 4000;
const MAX_BYTES = 64 * 1024;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const FAILURE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 2000;

const cache = new Map(); // url -> { at, ttl, rating }
const inFlight = new Map(); // url -> Promise<rating|null>
let fetchImpl = (...args) => fetch(...args);

function isProfileUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && /^(www\.)?vidyavision\.com$/i.test(u.hostname) && /^\/college\/[^/]+\/?$/i.test(u.pathname);
  } catch (e) {
    return false;
  }
}

function remember(url, rating, ttl) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value); // oldest first
  cache.set(url, { at: Date.now(), ttl, rating });
}

async function readRatings(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, { headers: { "User-Agent": USER_AGENT }, signal: controller.signal, redirect: "follow" });
    if (!res.ok || !res.body) return null;
    const reader = res.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let html = "";
    while (html.length < MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      html += decoder.decode(value, { stream: true });
      if (hasAllRatings(html)) break;
    }
    controller.abort(); // stop downloading the rest of the page
    return parseRatings(html);
  } finally {
    clearTimeout(timer);
  }
}

// Rating for a college profile URL: { value, count, categories, source }.
// `fallback` is the crawled rating saved on the college record, if any.
async function getLiveRating(profileUrl, fallback = null) {
  const url = String(profileUrl || "").trim();
  const withFallback = (rating) => rating || (fallback ? { ...fallback, source: "saved" } : null);
  if (!isProfileUrl(url)) return withFallback(null);

  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < hit.ttl) return withFallback(hit.rating);

  if (!inFlight.has(url)) {
    inFlight.set(
      url,
      readRatings(url)
        .then((rating) => {
          const result = rating ? { ...rating, source: "live" } : null;
          remember(url, result, result ? CACHE_TTL_MS : FAILURE_TTL_MS);
          return result;
        })
        .catch((err) => {
          // Retry a failed site sooner than a good answer expires.
          remember(url, null, FAILURE_TTL_MS);
          if (err && err.name !== "AbortError") console.warn("[ratings] fetch failed:", url, err.message);
          return null;
        })
        .finally(() => inFlight.delete(url))
    );
  }
  return withFallback(await inFlight.get(url));
}

module.exports = {
  getLiveRating,
  isProfileUrl,
  // for tests
  _setFetch(fn) { fetchImpl = fn; },
  _clearCache() { cache.clear(); inFlight.clear(); },
};
