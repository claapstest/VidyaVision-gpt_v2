const test = require("node:test");
const assert = require("node:assert");
const { buildRecord, SECTION_MAX_CHARS } = require("./scrape-college-profiles");
const { applyCrawledProfiles } = require("../src/catalog");

const URL = "https://www.vidyavision.com/college/example-college";
const PAGE = `<html><head>
<script type="application/ld+json">{"aggregateRating":{"@type":"AggregateRating","ratingValue":"4.2","reviewCount":"9"}}</script>
<script>$('#overallrating_info').barrating({ initialRating: "4.2" });
$('#placerating_info').barrating({ initialRating: "3.9" });</script></head><body>
<div class="col_Pro_content_Wrap">
  <div id="sectionScholarships"><h2>Example Scholarships 2027</h2><p>Merit waivers up to 50% for toppers.</p></div>
  <div id="sectionFaculty"><h2>Faculty</h2><p>Not kept by the crawler.</p></div>
  <div id="sectionFAQs"><h2>FAQs</h2><p>Q1. Is there a hostel? Ans. Yes. ${"x".repeat(5000)}</p></div>
</div></body></html>`;

test("a crawled page keeps its rating and only the sections the chatbot uses", () => {
  const record = buildRecord(PAGE, URL);
  assert.strictEqual(record.vidyavisionProfileUrl, URL);
  assert.strictEqual(record.rating.value, 4.2);
  assert.strictEqual(record.rating.count, 9);
  assert.strictEqual(record.rating.categories.placements, 3.9);
  const ids = record.profileDetails.map((s) => s.id);
  assert.ok(ids.includes("sectionScholarships") && ids.includes("sectionFAQs"));
  assert.ok(!ids.includes("sectionFaculty"), "unused sections are dropped");
  assert.ok(record.profileDetails.every((s) => s.text.length <= SECTION_MAX_CHARS), "sections are capped");
  assert.ok(!("profileText" in record), "full page text is not stored");
});

test("crawled data fills gaps only and never adds or overwrites colleges", () => {
  const curated = { id: "example", name: "Example College", vidyavisionProfileUrl: "https://vidyavision.com/college/Example-College/", rating: null, profileDetails: [] };
  const scraped = { id: "telangana", name: "Has Sections", vidyavisionProfileUrl: "https://www.vidyavision.com/college/has-sections", profileDetails: [{ id: "sectionFAQs", text: "curated" }], rating: { value: 3.5 } };
  const crawled = [
    { vidyavisionProfileUrl: URL, rating: { value: 4.2, count: 9, categories: {} }, profileDetails: [{ id: "sectionFAQs", text: "crawled" }] },
    { vidyavisionProfileUrl: "https://www.vidyavision.com/college/has-sections", rating: { value: 4.9 }, profileDetails: [{ id: "sectionFAQs", text: "crawled" }] },
    { vidyavisionProfileUrl: "https://www.vidyavision.com/college/not-in-catalog", rating: { value: 5 }, profileDetails: [] },
  ];
  const result = applyCrawledProfiles([curated, scraped], crawled);
  assert.strictEqual(result.length, 2, "no new colleges");
  assert.strictEqual(result[0].rating.value, 4.2, "URL match ignores www, case and trailing slash");
  assert.strictEqual(result[0].profileDetails[0].text, "crawled");
  assert.strictEqual(result[0].profileDetailsSource, "crawl");
  assert.strictEqual(result[1].rating.value, 3.5, "existing rating kept");
  assert.strictEqual(result[1].profileDetails[0].text, "curated", "existing sections kept");
  assert.strictEqual(result[1].profileDetailsSource, undefined);
});
