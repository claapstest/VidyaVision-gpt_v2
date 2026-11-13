/*
 * Imports Telangana college profiles linked from VidyaVision's public state
 * course directories. Requests are sequential and paced to avoid stressing
 * the site. The source pages allow crawling in robots.txt.
 *
 * Usage:
 *   npm run import:telangana
 *   npm run import:telangana -- --resume
 *   node scripts/scrape-telangana-colleges.js --discover-only
 *   $env:SCRAPE_DELAY_MS=1500; npm run import:telangana
 */
const fs = require("fs");
const path = require("path");

const ORIGIN = "https://www.vidyavision.com";
const USER_AGENT = "VidyaVisionChatbotKnowledgeImporter/1.0 (+local knowledge-base refresh)";
const DELAY_MS = Math.max(1000, Number(process.env.SCRAPE_DELAY_MS) || 1500);
const REQUEST_TIMEOUT_MS = 30000;
const KB_DIR = path.join(__dirname, "..", "knowledge-base");
const OUTPUT = path.join(KB_DIR, "telangana-colleges.json");
const COLLEGES_URL = `${ORIGIN}/colleges`;

const COURSE_LABELS = {
  btech: "Bachelor of Engineering / Technology",
  mtech: "Master of Engineering / Technology",
  polytechnic: "Diploma (Engineering)",
  mba: "Master of Business Administration",
  pgdm: "Post Graduate Diploma in Management",
  llb: "LLB (5-year integrated)",
};

const BRANCHES = [
  { label: "Computer Science and Engineering", pattern: /\bcomputer science(?: and| &)? engineering\b|\bcse\b/i },
  { label: "Computer Science", pattern: /\bcomputer science\b/i },
  { label: "Electronics and Communication Engineering", pattern: /\belectronics and communication engineering\b|\bece\b/i },
  { label: "Electrical and Electronics Engineering", pattern: /\belectrical and electronics engineering\b|\beee\b/i },
  { label: "Information Technology", pattern: /\binformation technology\b/i },
  { label: "Artificial Intelligence and Machine Learning", pattern: /\bartificial intelligence\b|\bmachine learning\b|\bai\s*(?:and|&)?\s*ml\b/i },
  { label: "Data Science", pattern: /\bdata science\b/i },
  { label: "Civil Engineering", pattern: /\bcivil engineering\b/i },
  { label: "Mechanical Engineering", pattern: /\bmechanical engineering\b/i },
  { label: "Electrical Engineering", pattern: /\belectrical engineering\b/i },
  { label: "Electronics Engineering", pattern: /\belectronics engineering\b/i },
  { label: "Chemical Engineering", pattern: /\bchemical engineering\b/i },
  { label: "Aerospace Engineering", pattern: /\baerospace engineering\b/i },
  { label: "Aeronautical Engineering", pattern: /\baeronautical engineering\b/i },
  { label: "Automobile Engineering", pattern: /\bautomobile engineering\b|\bautomotive engineering\b/i },
  { label: "Biotechnology", pattern: /\bbiotechnology\b/i },
  { label: "Biomedical Engineering", pattern: /\bbiomedical engineering\b/i },
  { label: "Instrumentation Engineering", pattern: /\binstrumentation engineering\b/i },
  { label: "Mechatronics Engineering", pattern: /\bmechatronics engineering\b|\bmechatronics\b/i },
  { label: "Robotics Engineering", pattern: /\brobotics engineering\b|\brobotics\b/i },
  { label: "Agricultural Engineering", pattern: /\bagricultural engineering\b|\bagriculture engineering\b/i },
  { label: "Petroleum Engineering", pattern: /\bpetroleum engineering\b/i },
  { label: "Mining Engineering", pattern: /\bmining engineering\b/i },
  { label: "Metallurgical Engineering", pattern: /\bmetallurgical engineering\b|\bmetallurgy\b/i },
  { label: "Textile Engineering", pattern: /\btextile engineering\b/i },
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function decodeHtml(value) {
  const named = {
    "&nbsp;": " ",
    "&amp;": "&",
    "&quot;": '"',
    "&apos;": "'",
    "&#39;": "'",
    "&lt;": "<",
    "&gt;": ">",
    "&ndash;": "-",
    "&mdash;": "-",
    "&rsquo;": "'",
    "&lsquo;": "'",
    "&rdquo;": '"',
    "&ldquo;": '"',
  };
  return String(value || "")
    .replace(/&(?:nbsp|amp|quot|apos|#39|lt|gt|ndash|mdash|rsquo|lsquo|rdquo|ldquo);/gi, (entity) => named[entity.toLowerCase()] || entity)
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)));
}

function toText(html) {
  return decodeHtml(String(html || "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeUrl(value, base = ORIGIN) {
  try {
    const url = new URL(decodeHtml(value), base);
    if (url.hostname !== "www.vidyavision.com" || !url.pathname.startsWith("/")) return null;
    url.hash = "";
    url.search = "";
    return url.href;
  } catch {
    return null;
  }
}

function extractAttribute(tag, name) {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*(["'])(.*?)\\1`, "i"));
  return match ? decodeHtml(match[2]) : "";
}

function extractCategories(html) {
  const categories = new Map();
  for (const match of html.matchAll(/<a\b[^>]*href\s*=\s*(["'])(.*?)\1[^>]*>/gi)) {
    const url = normalizeUrl(match[2], COLLEGES_URL);
    if (!url || !/^https:\/\/www\.vidyavision\.com\/list-of-colleges\/[^/]+\/[^/]+\/telangana$/i.test(url)) continue;
    const courseId = new URL(url).pathname.split("/").slice(-2, -1)[0].toLowerCase();
    categories.set(url, { url, courseId, courseLabel: COURSE_LABELS[courseId] || courseId.toUpperCase() });
  }
  return [...categories.values()];
}

function extractProfileUrls(html, listUrl) {
  const pagerPosition = html.indexOf("lvDataPager1");
  const listingHtml = pagerPosition >= 0 ? html.slice(0, pagerPosition) : html;
  const urls = new Set();
  for (const match of listingHtml.matchAll(/href\s*=\s*(["'])(.*?)\1/gi)) {
    const href = decodeHtml(match[2]).trim();
    if (!/^(?:\.\.\/){2,3}college\//i.test(href)) continue;
    const url = normalizeUrl(href, listUrl);
    if (!url || !/^https:\/\/www\.vidyavision\.com\/college\/[^/]+$/i.test(url)) continue;
    urls.add(url);
  }
  return [...urls];
}

function readHiddenFields(html) {
  const fields = new URLSearchParams();
  for (const match of html.matchAll(/<input\b([^>]*?)\/?\s*>/gi)) {
    const attributes = match[1];
    if (!/\btype\s*=\s*["']hidden["']/i.test(attributes)) continue;
    const name = extractAttribute(attributes, "name");
    const value = extractAttribute(attributes, "value");
    if (name) fields.set(name, value);
  }
  return fields;
}

function readCurrentPage(html) {
  const match = html.match(/<span\b[^>]*class=["'][^"']*\bpagercurrent\b[^"']*["'][^>]*>\s*(\d+)/i);
  return match ? Number(match[1]) : 1;
}

function readNextPageAction(html, currentPage) {
  for (const match of html.matchAll(/<input\b([^>]*?)\/?\s*>/gi)) {
    const attributes = match[1];
    if (!/\bclass\s*=\s*["'][^"']*\bpagernumeric\b/i.test(attributes)) continue;
    const name = extractAttribute(attributes, "name");
    const value = extractAttribute(attributes, "value");
    if (name && /^\d+$/.test(value) && Number(value) > currentPage) return { target: name, argument: "", value };
  }

  const currentMatch = html.match(/<span\b[^>]*class=["'][^"']*\bpagercurrent\b[^"']*["'][^>]*>\s*\d+[^<]*<\/span>/i);
  const currentPosition = currentMatch ? currentMatch.index : -1;
  for (const match of html.matchAll(/<input\b([^>]*?)\/?\s*>/gi)) {
    const attributes = match[1];
    if (!/\bclass\s*=\s*["'][^"']*\bpagernext\b/i.test(attributes)) continue;
    if (match.index < currentPosition) continue;
    const name = extractAttribute(attributes, "name");
    const value = extractAttribute(attributes, "value");
    if (name && value === "...") return { target: name, argument: "", value };
  }

  const pager = html.match(/<a\b[^>]*class=["'][^"']*\bpagerlast\b[^"']*["'][^>]*href=["']javascript:__doPostBack\((?:&#39;|&#x27;|')([^&]*?)(?:&#39;|&#x27;|'),(?:&#39;|&#x27;|')([^&]*?)(?:&#39;|&#x27;|')\)["'][^>]*>\s*&gt;&gt;\s*<\/a>/i);
  return pager ? { target: decodeHtml(pager[1]), argument: decodeHtml(pager[2]) } : null;
}

function extractTagText(html, tag, className) {
  const pattern = new RegExp(`<${tag}\\b(?=[^>]*\\bclass=["'][^"']*\\b${className}\\b)[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i");
  const match = html.match(pattern);
  return match ? toText(match[1]) : "";
}

function extractSpanById(html, id) {
  const pattern = new RegExp(`<span\\b(?=[^>]*\\bid=["']${id}["'])[^>]*>([\\s\\S]*?)<\\/span>`, "i");
  const match = html.match(pattern);
  return match ? toText(match[1]) : "";
}

function extractLabelValue(html, label) {
  const pattern = new RegExp(
    `<li\\b[^>]*>[\\s\\S]*?<span\\b[^>]*class=["'][^"']*\\bclg_label\\b[^"']*["'][^>]*>\\s*${label}\\s*:?[\\s\\S]*?<\\/span>([\\s\\S]*?)<\\/li>`,
    "i"
  );
  const match = html.match(pattern);
  return match ? toText(match[1]) : "";
}

function extractElementById(html, id) {
  const openingPattern = new RegExp(`<div\\b(?=[^>]*\\bid=["']${id}["'])[^>]*>`, "i");
  const opening = openingPattern.exec(html);
  if (!opening) return "";
  const start = opening.index;
  const tags = /<\/?div\b[^>]*>/gi;
  tags.lastIndex = start;
  let depth = 0;
  let match;
  while ((match = tags.exec(html))) {
    if (/^<\/div/i.test(match[0])) depth -= 1;
    else depth += 1;
    if (depth === 0) return html.slice(start, tags.lastIndex);
  }
  return html.slice(start);
}

function extractSections(contentHtml) {
  const sections = [];
  const seen = new Set();
  for (const match of contentHtml.matchAll(/<div\b(?=[^>]*\bid=["'](section[^"']+)["'])[^>]*>/gi)) {
    const id = match[1];
    if (seen.has(id)) continue;
    seen.add(id);
    const block = extractElementById(contentHtml.slice(match.index), id);
    if (!block) continue;
    const title = extractTagText(block, "h2", "clg_sect_header") || extractTagText(block, "h3", "clg_sect_header");
    const text = toText(block);
    if (text.length > 10) sections.push({ id, title, text });
  }
  return sections;
}

function extractCourseRows(html) {
  const section = extractElementById(html, "sectionCoursesandFeeContentContent");
  const courses = new Set();
  for (const row of section.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) => toText(cell[1]));
    if (cells.length < 2 || /^(course|course category)$/i.test(cells[0])) continue;
    const name = cells[0].trim();
    if (!name || name.length > 100) continue;
    if (/^(b\.?e\.?\s*\/?\s*b\.?tech|b\.?tech)$/i.test(name)) courses.add(COURSE_LABELS.btech);
    else if (/^(m\.?e\.?\s*\/?\s*m\.?tech|m\.?tech)$/i.test(name)) courses.add(COURSE_LABELS.mtech);
    else if (/^mba\b/i.test(name)) courses.add(COURSE_LABELS.mba);
    else if (/^pgdm\b/i.test(name)) courses.add(COURSE_LABELS.pgdm);
    else courses.add(name);
  }
  return [...courses];
}

function extractCollege(html, url, courseLabels) {
  const contentStart = html.indexOf("col_Pro_content_Wrap");
  if (contentStart < 0) throw new Error("College profile content was not found");
  const outerStart = html.lastIndexOf("<", contentStart);
  const carouselStart = html.indexOf('class="carousel-containertop"', contentStart);
  const contentHtml = html.slice(outerStart >= 0 ? outerStart : contentStart, carouselStart > contentStart ? carouselStart : undefined);
  const pageTitle = extractTagText(html, "h1", "col_pro_name") || ((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "");
  const name = toText(pageTitle).replace(/\s*:\s*Ranking\b[\s\S]*$/i, "").trim();
  const titleMatch = html.match(/<meta\b[^>]*\bname=["']description["'][^>]*\bcontent=["']([^"']*)["'][^>]*>/i) ||
    html.match(/<meta\b[^>]*\bcontent=["']([^"']*)["'][^>]*\bname=["']description["'][^>]*>/i);
  const detailSections = extractSections(contentHtml);
  const profileText = toText(contentHtml);
  const location = extractTagText(html, "div", "col_loca_info").replace(/\s+/g, " ").trim();
  const type = extractSpanById(html, "ContentPlaceHolder1_lbltype");
  const minorityStatus = extractSpanById(html, "ContentPlaceHolder1_lblMinority");
  const affiliatedTo = extractSpanById(html, "ContentPlaceHolder1_lblaffil");
  const establishedMatch = html.match(/class=["'][^"']*\bclg-est-date\b[^"']*["'][^>]*>[\s\S]*?<span[^>]*>\s*(\d{4})/i);
  const courses = new Set([...courseLabels, ...extractCourseRows(html)]);
  const specializations = BRANCHES.filter((branch) => branch.pattern.test(profileText)).map((branch) => branch.label);
  const recognitionSection = detailSections.find((section) => /recognition/i.test(`${section.id} ${section.title}`));
  const placementSection = detailSections.find((section) => /placement/i.test(`${section.id} ${section.title}`));
  const scholarshipSection = detailSections.find((section) => /scholarship/i.test(`${section.id} ${section.title}`));
  const slug = new URL(url).pathname.split("/").pop();

  if (!name) throw new Error("College profile did not provide a name");
  return {
    id: slug.toLowerCase().replace(/[^a-z0-9-]+/g, "-"),
    name,
    location,
    established: establishedMatch ? Number(establishedMatch[1]) : null,
    type,
    coEdStatus: extractLabelValue(html, "Co-Ed Status"),
    minorityStatus,
    affiliatedTo,
    recognition: recognitionSection ? [recognitionSection.text] : [],
    courses: [...courses],
    specializations,
    scholarshipsSummary: scholarshipSection ? scholarshipSection.text : "",
    placementsSummary: placementSection ? placementSection.text : "",
    description: titleMatch ? decodeHtml(titleMatch[1]).trim() : "",
    profileDetails: detailSections,
    profileText,
    vidyavisionProfileUrl: url,
    sourceCategories: [...courseLabels],
    scrapedAt: new Date().toISOString(),
  };
}

function robotsDisallows(robotsText) {
  const blocked = [];
  let applies = false;
  for (const line of robotsText.split(/\r?\n/)) {
    const clean = line.replace(/#.*/, "").trim();
    const [key, ...rest] = clean.split(":");
    const value = rest.join(":").trim();
    if (!key) continue;
    if (key.toLowerCase() === "user-agent") applies = value === "*";
    if (applies && key.toLowerCase() === "disallow" && value) blocked.push(value);
  }
  return blocked;
}

function isAllowed(url, blockedPaths) {
  return new URL(url).hostname === "www.vidyavision.com" &&
    !blockedPaths.some((blocked) => new URL(url).pathname.startsWith(blocked));
}

function mergeRecord(existing, incoming) {
  const merged = { ...existing };
  for (const [key, value] of Object.entries(incoming)) {
    if (Array.isArray(value)) merged[key] = [...new Set([...(merged[key] || []), ...value])];
    else if (value && (key === "profileText" || key === "profileDetails" || !merged[key])) merged[key] = value;
  }
  return merged;
}

// Sequential GET/POST with at least `delayMs` between requests, a timeout, and
// up to 3 attempts on network errors, 429 and 5xx. Shared by the importers.
function createPoliteGet({ delayMs = DELAY_MS, timeoutMs = REQUEST_TIMEOUT_MS, userAgent = USER_AGENT } = {}) {
  let lastRequest = 0;
  return async (url, options = {}) => {
    let attempt = 0;
    while (true) {
      const wait = delayMs - (Date.now() - lastRequest);
      if (lastRequest && wait > 0) await sleep(wait);
      let response;
      try {
        response = await fetch(url, {
          ...options,
          headers: { "User-Agent": userAgent, ...(options.headers || {}) },
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        lastRequest = Date.now();
        if (attempt >= 2) {
          throw new Error(`Network request failed after 3 attempts for ${url}: ${error.message}`);
        }
        const retryDelay = delayMs * (2 ** attempt);
        console.warn(`Request failed; retrying in ${retryDelay}ms: ${url} (${error.message})`);
        attempt += 1;
        await sleep(retryDelay);
        continue;
      }
      lastRequest = Date.now();
      if (!response.ok) {
        if ((response.status === 429 || response.status >= 500) && attempt < 2) {
          const retryDelay = delayMs * (2 ** attempt);
          console.warn(`HTTP ${response.status}; retrying in ${retryDelay}ms: ${url}`);
          attempt += 1;
          await sleep(retryDelay);
          continue;
        }
        throw new Error(`${response.status} ${response.statusText} for ${url}`);
      }
      return response.text();
    }
  };
}

async function main() {
  const resume = process.argv.includes("--resume");
  const previousRecords = resume && fs.existsSync(OUTPUT)
    ? JSON.parse(fs.readFileSync(OUTPUT, "utf8"))
    : [];
  if (!Array.isArray(previousRecords)) {
    throw new Error(`Cannot resume because ${OUTPUT} does not contain a JSON array`);
  }
  const previousByUrl = new Map(previousRecords
    .filter((record) => record.vidyavisionProfileUrl)
    .map((record) => [record.vidyavisionProfileUrl, record]));
  const get = createPoliteGet();

  const robots = await get(`${ORIGIN}/robots.txt`);
  const blockedPaths = robotsDisallows(robots);
  const categoryPage = await get(COLLEGES_URL);
  const categories = extractCategories(categoryPage).filter((category) => isAllowed(category.url, blockedPaths));
  if (!categories.length) throw new Error("No Telangana college category pages were found on VidyaVision");
  console.log(`Found ${categories.length} Telangana program directories.`);

  const profileCategories = new Map();
  const failures = [];
  let listingPages = 0;
  for (const category of categories) {
    let html = await get(category.url);
    let previousPage = 0;
    for (let pageCount = 0; pageCount < 500; pageCount++) {
      const currentPage = readCurrentPage(html);
      if (currentPage <= previousPage) {
        failures.push(`${category.url}: pagination did not advance beyond page ${previousPage}`);
        break;
      }
      previousPage = currentPage;
      listingPages += 1;
      const urls = extractProfileUrls(html, category.url);
      for (const url of urls) {
        if (!isAllowed(url, blockedPaths)) continue;
        if (!profileCategories.has(url)) profileCategories.set(url, new Set());
        profileCategories.get(url).add(category.courseLabel);
      }
      console.log(`[directory ${listingPages}] ${category.courseLabel}, page ${currentPage}: ${urls.length} college profiles`);

      const action = readNextPageAction(html, currentPage);
      if (!action) break;
      const fields = readHiddenFields(html);
      fields.set("__EVENTTARGET", action.target);
      fields.set("__EVENTARGUMENT", action.argument);
      if (action.value) fields.set(action.target, action.value);
      html = await get(category.url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Referer: category.url },
        body: fields,
      });
    }
  }

  console.log(`Found ${profileCategories.size} unique Telangana profiles across ${listingPages} directory pages.`);
  if (process.argv.includes("--discover-only")) {
    if (failures.length) {
      for (const failure of failures) console.error(failure);
      process.exitCode = 1;
    }
    return;
  }

  const records = [];
  let profileIndex = 0;
  for (const [url, categorySet] of profileCategories) {
    profileIndex += 1;
    const previous = previousByUrl.get(url);
    if (resume && previous && previous.profileText && previous.profileDetails?.length) {
      records.push({
        ...previous,
        courses: [...new Set([...(previous.courses || []), ...categorySet])],
        sourceCategories: [...new Set([...(previous.sourceCategories || []), ...categorySet])],
      });
      console.log(`[profile ${profileIndex}/${profileCategories.size}] ${previous.name}: reused existing details`);
      continue;
    }
    try {
      const html = await get(url);
      const record = extractCollege(html, url, [...categorySet]);
      records.push(record);
      console.log(`[profile ${profileIndex}/${profileCategories.size}] ${record.name}: ${record.profileDetails.length} detail sections`);
    } catch (error) {
      failures.push(`${url}: ${error.message}`);
      console.warn(`Failed to import ${url}: ${error.message}`);
    }
  }

  fs.writeFileSync(OUTPUT, `${JSON.stringify(records, null, 2)}\n`, "utf8");
  console.log(`Saved ${records.length} college profiles with full page details to ${OUTPUT}`);
  if (failures.length) {
    for (const failure of failures) console.error(failure);
    console.error(`${failures.length} page(s) failed. See the messages above and rerun the importer to retry.`);
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error("Telangana college import failed:", error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  decodeHtml,
  toText,
  extractCategories,
  extractProfileUrls,
  readCurrentPage,
  readNextPageAction,
  extractSections,
  extractCourseRows,
  extractCollege,
  robotsDisallows,
  isAllowed,
  mergeRecord,
  createPoliteGet,
  ORIGIN,
  DELAY_MS,
};
