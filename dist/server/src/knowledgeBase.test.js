const test = require("node:test");
const assert = require("node:assert");
const { buildFeeRows, formatINR, getCollegeProfilePrograms, retrieveContext } = require("./knowledgeBase");

test("workbook program fees are kept only when one course maps to one amount", () => {
  const medical = getCollegeProfilePrograms("acsr-government-medical-college");
  assert.ok(medical.length && medical.every((program) => program.fee));

  // SSR/aggregated rows list many courses and amounts in one cell: no fee.
  const aggregated = getCollegeProfilePrograms("sri-sathya-sai-institute-of-higher-learning-sssihl");
  assert.ok(aggregated.length && aggregated.every((program) => !program.fee));
});

test("exam data is retrievable from the corpus", () => {
  // Exams-tab chips ask about dates/results/eligibility; the retrieval corpus
  // must contain exams.json's own fields (dates, conducting body), not only
  // college data that happens to mention an exam name.
  const ctx = retrieveContext("When is the AP EAMCET 2026 counselling and application deadline?");
  assert.match(ctx, /application start: March 2026/i, "exam date fields missing from retrieval context");
  assert.match(ctx, /application deadline: April 2026/i, "exam deadline missing from retrieval context");
  assert.match(ctx, /JNTU Kakinada/i, "exam conducting body missing from retrieval context");
  const tg = retrieveContext("When is the TS EAMCET 2026 exam date?");
  assert.match(tg, /JNTU Hyderabad/i, "TS exam content missing from retrieval context");
});

test("buildFeeRows formats scraped rows and caps the list", () => {
  const rows = buildFeeRows({ courses: [{ name: "B.Tech", fee: 180800, feeDisplay: "Rs. 1,80,800.00", duration: "4 Year(s)" }] });
  assert.deepStrictEqual(rows, [{ name: "B.Tech", fee: "Rs. 1,80,800.00", duration: "4 Year(s)" }]);
  assert.strictEqual(buildFeeRows({ courses: Array.from({ length: 12 }, (_, i) => ({ name: "C" + i, feeDisplay: "Rs. 1" })) }).length, 8);
});

test("buildFeeRows returns nothing for an unscraped entry", () => {
  assert.deepStrictEqual(buildFeeRows({ fees: "old prose only" }), []);
});

test("formatINR uses Indian digit grouping", () => {
  assert.strictEqual(formatINR(180800), "Rs. 1,80,800");
});

test("college card carries short bullet previews and See-more links to the profile sections", () => {
  const { getCollegeCard } = require("./knowledgeBase");
  const card = getCollegeCard("kl-university");
  for (const points of [card.scholarshipsPoints, card.placementsPoints]) {
    assert.ok(Array.isArray(points) && points.length <= 3);
    assert.ok(points.every((p) => p.length <= 131), "each point is short");
  }
  assert.ok(card.scholarshipsPoints.length > 0);
  assert.ok(!card.scholarshipsPoints.some((p) => /source of information|following tables/i.test(p)), "filler skipped");
  assert.match(card.links.profile, /^https:\/\/www\.vidyavision\.com\/college\//);
  assert.strictEqual(card.links.scholarships, `${card.links.profile}#sectionScholarships`);
  assert.strictEqual(card.links.placements, `${card.links.profile}#sectionPlacements`);
  assert.strictEqual(card.links.reviews, `${card.links.profile}#sectioninfoReviewsRatings`);
});

test("summary points split packed sentences and keep figures", () => {
  const { summaryPoints } = require("./collegeHighlights");
  const points = summaryPoints(
    "X University Placements 2027 X University runs a placement cell. Top recruiters include Hitachi and Toyota, with high-end packages reaching up to INR 35.36 LPA for core roles, while average packages settle around INR 4,00,000 per annum. Read More"
  );
  assert.ok(points.some((p) => /Hitachi/.test(p)));
  assert.ok(points.some((p) => /35\.36 LPA/.test(p)));
  assert.ok(points.some((p) => /4,00,000/.test(p)));
  assert.ok(points.every((p) => !/Placements 2027/.test(p)), "section title removed");
});
