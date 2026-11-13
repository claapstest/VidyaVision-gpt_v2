// Long profile sections from the college export (about, admissions,
// placements, scholarships, faculty, facilities, rankings), stored in 64
// gzip files under knowledge-base/college-content and read only when a
// college is asked about. Recently used files stay cached.
const fs = require("fs");
const path = require("path");
const { gunzip } = require("zlib");
const { promisify } = require("util");

const gunzipAsync = promisify(gunzip);
const CONTENT_DIR = path.join(__dirname, "..", "knowledge-base", "college-content");
const CONTENT_SHARDS = 64;
const CACHE_SHARDS = 12;

const cache = new Map(); // shard -> Promise<object>

// Stable shard number for a normalized profile URL.
function contentShard(key) {
  let h = 2166136261;
  for (const ch of String(key || "")) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h % CONTENT_SHARDS;
}

function loadShard(n) {
  if (cache.has(n)) {
    const p = cache.get(n);
    cache.delete(n);
    cache.set(n, p); // most recently used last
    return p;
  }
  const file = path.join(CONTENT_DIR, `${String(n).padStart(2, "0")}.json.gz`);
  const p = fs.promises
    .readFile(file)
    .then((buf) => gunzipAsync(buf))
    .then((buf) => JSON.parse(buf.toString("utf8")))
    .catch(() => ({}));
  cache.set(n, p);
  if (cache.size > CACHE_SHARDS) cache.delete(cache.keys().next().value);
  return p;
}

// { about, admissions, placements, scholarships, faculty, facilities, rankings }
// (only the sections the college has), or {} when none were imported.
async function getCollegeContent(key) {
  if (!key) return {};
  const shard = await loadShard(contentShard(key));
  return shard[key] || {};
}

module.exports = { getCollegeContent, contentShard, CONTENT_SHARDS };
