const test = require("node:test");
const assert = require("node:assert");
const { inferRows } = require("./scrape-cutoffs");

const courseTable = `<table><tr><th>Course</th><th>2025 Closing Rank</th><th>2024</th><th>2023</th></tr>
<tr><td>BTech CSE</td><td>50,911</td><td>106,454</td><td>44,540</td></tr>
<tr><td>Mechanical Engg</td><td>167,350</td><td>169,223</td><td>148,285</td></tr></table>`;

const categoryTable = `<table><tr><th>Category</th><th>MBA 2025</th><th>MCA 2025</th></tr>
<tr><td>OC</td><td>27,174</td><td>25,770</td></tr>
<tr><td>SC</td><td>20,232</td><td>29,262</td></tr></table>`;

test("course x year table -> EAPCET ranks", () => {
  const cells = [...courseTable.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((m) => m[1].trim());
  const { rows, exam, confidence } = inferRows(cells);
  assert.strictEqual(exam, "EAPCET");
  assert.strictEqual(confidence, "high");
  assert.ok(rows.some((r) => r.program === "BTech CSE" && r.year === 2025 && r.value === 50911 && r.kind === "rank"));
  assert.strictEqual(rows.length, 6);
});

test("category x program table -> ICET ranks", () => {
  const cells = [...categoryTable.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((m) => m[1].trim());
  const { rows, exam } = inferRows(cells);
  assert.strictEqual(exam, "ICET");
  assert.ok(rows.some((r) => r.program === "MBA" && r.category === "OC" && r.value === 27174));
});

test("junk table -> no rows", () => {
  const { rows } = inferRows(["a", "b", "c"]);
  assert.strictEqual(rows.length, 0);
});

test("specialization header + expected column skipped", () => {
  const t = `<table><tr><th>B.Tech Specialization</th><th>2024 Closing Rank</th><th>2025 Closing Rank</th><th>2026 Expected Range</th></tr><tr><td>CSE</td><td>16,873</td><td>6,368</td><td>6,300 - 6,400</td></tr></table>`;
  const cells = [...t.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((m) => m[1].trim());
  const { rows, exam } = inferRows(cells);
  assert.strictEqual(exam, "EAPCET");
  assert.ok(rows.some((r) => r.program === "CSE" && r.year === 2025 && r.value === 6368));
  assert.ok(!rows.some((r) => r.year === 2026));
});
