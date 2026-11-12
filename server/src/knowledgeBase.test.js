const test = require("node:test");
const assert = require("node:assert");
const { buildFeeRows, formatINR, getCollegeProfilePrograms } = require("./knowledgeBase");

test("workbook program fees are kept only when one course maps to one amount", () => {
  const medical = getCollegeProfilePrograms("acsr-government-medical-college");
  assert.ok(medical.length && medical.every((program) => program.fee));

  // SSR/aggregated rows list many courses and amounts in one cell: no fee.
  const aggregated = getCollegeProfilePrograms("sri-sathya-sai-institute-of-higher-learning-sssihl");
  assert.ok(aggregated.length && aggregated.every((program) => !program.fee));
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
