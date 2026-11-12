/*
 * Builds a local, searchable VidyaVision corpus from public pages.
 *
 * Usage:
 *   npm run import:site
 *   $env:MAX_PAGES=500; npm run import:site
 *
 * The importer observes robots.txt and writes only generated knowledge-base/
 * site-crawl.json. Review that file before deploying it.
 */
const fs = require("fs");
const path = require("path");

const ORIGIN = "https://www.vidyavision.com";
const MAX_PAGES = Math.max(1, Number(process.env.MAX_PAGES || 150));
const OUTPUT = path.join(__dirname, "..", "knowledge-base", "site-crawl.json");
const USER_AGENT = "VidyaVisionChatbotKnowledgeImporter/1.0 (+local knowledge-base refresh)";
const REQUEST_TIMEOUT_MS = 12000;

function decodeHtml(value) {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

function textFromHtml(html) {
  return decodeHtml(
    html
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  );
}

function extractTag(html, tag) {
  const match = html.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return match ? textFromHtml(match[1]) : "";
}

function extractDescription(html) {
  const match = html.match(/<meta[^>]+(?:name|property)=["'](?:description|og:description)["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:name|property)=["'](?:description|og:description)["']/i);
  return match ? decodeHtml(match[1]).trim() : "";
}

function unique(values) {
  return [...new Set(values)];
}

function normalizeUrl(value) {
  try {
    const url = new URL(value, ORIGIN);
    if (url.hostname !== "www.vidyavision.com") return null;
    url.hash = "";
    url.search = "";
    return url.href;
  } catch (_) {
    return null;
  }
}

function isPageUrl(url) {
  return !/\.(?:jpg|jpeg|png|gif|svg|webp|pdf|zip|css|js|xml)$/i.test(new URL(url).pathname);
}

function disallowedPaths(robots) {
  const lines = robots.split(/\r?\n/);
  const paths = [];
  let applies = false;
  for (const line of lines) {
    const clean = line.replace(/#.*/, "").trim();
    const [key, ...rest] = clean.split(":");
    const value = rest.join(":").trim();
    if (!key) continue;
    if (key.toLowerCase() === "user-agent") applies = value === "*";
    if (applies && key.toLowerCase() === "disallow" && value) paths.push(value);
  }
  return paths;
}

async function get(url) {
  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
  return response.text();
}

function sitemapLocations(xml) {
  return [...xml.matchAll(/<loc>([\s\S]*?)<\/loc>/gi)]
    .map((match) => decodeHtml(match[1].trim()))
    .map(normalizeUrl)
    .filter(Boolean);
}

async function discoverUrls(robots) {
  const declared = [...robots.matchAll(/^\s*Sitemap:\s*(\S+)/gim)].map((match) => match[1]);
  const candidates = unique([...declared, `${ORIGIN}/sitemap.xml`, `${ORIGIN}/sitemap_index.xml`]);
  const seenSitemaps = new Set();
  const pages = new Set();
  const queue = [...candidates];

  while (queue.length && seenSitemaps.size < 30 && pages.size < MAX_PAGES) {
    const sitemap = queue.shift();
    if (seenSitemaps.has(sitemap)) continue;
    seenSitemaps.add(sitemap);
    try {
      const xml = await get(sitemap);
      for (const location of sitemapLocations(xml)) {
        if (/\.xml$/i.test(new URL(location).pathname)) queue.push(location);
        else if (isPageUrl(location)) pages.add(location);
        if (pages.size >= MAX_PAGES) break;
      }
    } catch (error) {
      console.warn(`Skipping sitemap ${sitemap}: ${error.message}`);
    }
  }

  if (pages.size) return [...pages].slice(0, MAX_PAGES);

  const home = await get(`${ORIGIN}/`);
  return unique([...home.matchAll(/href=["']([^"']+)["']/gi)]
    .map((match) => normalizeUrl(match[1]))
    .filter((url) => url && isPageUrl(url)))
    .slice(0, MAX_PAGES);
}

async function main() {
  let robots = "";
  try { robots = await get(`${ORIGIN}/robots.txt`); } catch (error) { console.warn(`robots.txt unavailable: ${error.message}`); }
  const blocked = disallowedPaths(robots);
  const urls = (await discoverUrls(robots)).filter((url) => !blocked.some((entry) => new URL(url).pathname.startsWith(entry)));
  const pages = [];

  for (const [index, url] of urls.entries()) {
    try {
      const html = await get(url);
      const title = extractTag(html, "title") || new URL(url).pathname;
      const content = (extractDescription(html) + " " + textFromHtml(html)).replace(/\s+/g, " ").trim().slice(0, 5000);
      if (content.length >= 80) pages.push({ id: `vv-page-${index + 1}`, title, content, url, importedAt: new Date().toISOString() });
      console.log(`[${index + 1}/${urls.length}] Imported ${title}`);
    } catch (error) {
      console.warn(`Skipping page ${url}: ${error.message}`);
    }
  }

  fs.writeFileSync(OUTPUT, JSON.stringify(pages, null, 2) + "\n", "utf8");
  console.log(`Saved ${pages.length} pages to ${OUTPUT}`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
