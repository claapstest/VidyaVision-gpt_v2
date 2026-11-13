// Reads the ratings a vidyavision.com college profile page publishes.
//
// Each /college/<slug> page carries:
// - a schema.org "aggregateRating" block (ratingValue, reviewCount) in its
//   JSON-LD, and
// - category star ratings set by jQuery barrating calls:
//     $('#placerating_info').barrating({ … initialRating: "4.3" … })
// Both sit in the first ~15 KB of the page, so a reader can stop early.
//
// The JSON-LD block is not always valid JSON (stray commas in addresses), so
// the rating fields are read directly instead of JSON-parsing the block.

const CATEGORY_IDS = {
  overall: "overallrating_info",
  infrastructure: "infrarating_info",
  campus: "campusrating_info",
  faculty: "facrating_info",
  exposure: "exporating_info",
  placements: "placerating_info",
  affordability: "feerating_info",
};

const CATEGORY_LABELS = {
  overall: "Overall",
  infrastructure: "Infrastructure",
  placements: "Placements",
  faculty: "Faculty",
  campus: "Campus life",
  exposure: "Industry exposure",
  affordability: "Affordability",
};

function toRating(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 && n <= 5 ? Math.round(n * 10) / 10 : null;
}

function parseAggregateRating(html) {
  const block = String(html || "").match(/"aggregateRating"\s*:\s*\{([\s\S]{0,400}?)\}/i);
  if (!block) return null;
  const field = (name) => (block[1].match(new RegExp(`"${name}"\\s*:\\s*"?([\\d.]+)"?`, "i")) || [])[1];
  const value = toRating(field("ratingValue"));
  const count = Number.parseInt(field("reviewCount"), 10);
  if (value == null) return null;
  return { value, count: Number.isFinite(count) && count >= 0 ? count : null };
}

function parseCategoryRatings(html) {
  const text = String(html || "");
  const categories = {};
  for (const [key, id] of Object.entries(CATEGORY_IDS)) {
    const m = text.match(new RegExp(`#${id}['"]\\)\\.barrating\\(\\{[\\s\\S]{0,300}?initialRating\\s*:\\s*["']([\\d.]+)["']`));
    const value = m ? toRating(m[1]) : null;
    if (value != null) categories[key] = value;
  }
  return categories;
}

// { value, count, categories: { overall, infrastructure, … } } or null when
// the page publishes no rating at all.
function parseRatings(html) {
  const aggregate = parseAggregateRating(html);
  const categories = parseCategoryRatings(html);
  const value = aggregate ? aggregate.value : categories.overall ?? null;
  if (value == null && !Object.keys(categories).length) return null;
  const count = aggregate ? aggregate.count : null;
  // vidyavision.com seeds every new college with one review of 4 in every
  // category: that is not a student rating yet.
  const placeholder = (count == null || count <= 1) && value === 4 && Object.values(categories).every((v) => v === 4);
  return { value, count, categories, placeholder };
}

// True once every rating the page could carry has been seen, so a streaming
// reader can stop downloading.
function hasAllRatings(html) {
  const text = String(html || "");
  return /"aggregateRating"\s*:\s*\{[\s\S]{0,400}?\}/i.test(text) &&
    Object.values(CATEGORY_IDS).every((id) => new RegExp(`#${id}['"]\\)\\.barrating\\(\\{[\\s\\S]{0,300}?initialRating`).test(text));
}

module.exports = { parseRatings, hasAllRatings, CATEGORY_IDS, CATEGORY_LABELS };
