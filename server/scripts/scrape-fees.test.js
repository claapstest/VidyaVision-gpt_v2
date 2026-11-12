const test = require("node:test");
const assert = require("node:assert");
const { extractFees, parseFeeAmount, parseCourseBlocks, parseProfileFeeTable } = require("./scrape-fees");

const NAV = '<div class="nav">Entrance Exams Board Exams Results</div>';
const PAGE = `${NAV}<div class="col_Pro_content_Wrap">
  <h2>Sample College Info</h2>
  <p>Some overview text about the college.</p>
  <h2>Sample College Fee Structure</h2>
  <ul><li>B.Tech: Rs1.00 - 1.40 Lakhs per year</li><li>Hostel: Rs60,000 annually</li></ul>
  <h2>Sample College Placements 2026</h2>
  <p>Highest package 35 LPA.</p>
</div>`;

test("extractFees returns the fee heading section, not the nav or other sections", () => {
  const fees = extractFees(PAGE);
  assert.match(fees, /Lakhs per year/);
  assert.match(fees, /Hostel/);
  assert.doesNotMatch(fees, /Entrance Exams Board Exams/);
  assert.doesNotMatch(fees, /Highest package 35 LPA/);
});

test("extractFees falls back to fee-ish sentences when no fee heading exists", () => {
  const page = `<div class="col_Pro_content_Wrap"><h2>Info</h2><p>The annual tuition ranges from Rs 75,000.</p><p>Weather is pleasant.</p></div>`;
  const fees = extractFees(page);
  assert.match(fees, /tuition/);
  assert.doesNotMatch(fees, /Weather/);
});

test("parseFeeAmount keeps ranges as display text and single values as numbers", () => {
  assert.deepStrictEqual(parseFeeAmount("Rs. 1,80,800.00"), { fee: 180800, feeDisplay: "Rs. 1,80,800.00" });
  assert.deepStrictEqual(parseFeeAmount("-"), { fee: null, feeDisplay: "" });
  assert.deepStrictEqual(parseFeeAmount("Rs1.00 - 1.40 Lakhs per year"), { fee: null, feeDisplay: "Rs1.00 - 1.40 Lakhs per year" });
});

test("parseCourseBlocks reads fee, duration, specializations and seats", () => {
  const html = `
    <li class='course-individual'>
      <div class='course-name'>B.E / B.Tech</div>
      <div class='course-full-name'>(Bachelor of Engineering / Technology)</div>
      <span class="head_small">Course Fee</span> Rs. 1,80,800.00
      <span class="head_small">Course Duration</span> 4 Year(s)
      <li class='specialization-of-college'><div class="specialization">Computer Science and Engineering</div><div class='seats'>120 Seats</div></li>
      <li class='specialization-of-college'><div class="specialization">Electrical and Electronics Engineering</div><div class='seats'>60 Seats</div></li>
    </li>`;
  const [row] = parseCourseBlocks(html);
  assert.strictEqual(row.name, "B.E / B.Tech");
  assert.strictEqual(row.fee, 180800);
  assert.strictEqual(row.duration, "4 Year(s)");
  assert.deepStrictEqual(row.specializations, ["Computer Science and Engineering", "Electrical and Electronics Engineering"]);
  assert.strictEqual(row.seats, 120);
});

test("parseCourseBlocks returns nothing for a page without course blocks", () => {
  assert.deepStrictEqual(parseCourseBlocks("<div>Hello</div>"), []);
});

test("parseProfileFeeTable falls back to the main profile table", () => {
  const html = `<table class="table table-striped"><tbody><tr><td>B.E / B.Tech</td><td>Engineering</td><td>Rs. 1,80,800.00</td><td>10+2</td><td>AP EAPCET</td></tr></tbody></table>`;
  const [row] = parseProfileFeeTable(html);
  assert.strictEqual(row.name, "B.E / B.Tech");
  assert.strictEqual(row.fee, 180800);
});
