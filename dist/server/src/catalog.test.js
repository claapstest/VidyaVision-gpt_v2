const test = require("node:test");
const assert = require("node:assert");
const { normalizeProfileUrl, mergeColleges } = require("./catalog");

test("normalizeProfileUrl treats URL variants as one key", () => {
  assert.strictEqual(normalizeProfileUrl("https://www.vidyavision.com/college/foo/"), "vidyavision.com/college/foo");
  assert.strictEqual(normalizeProfileUrl("http://vidyavision.com/college/foo"), "vidyavision.com/college/foo");
  assert.strictEqual(normalizeProfileUrl("  HTTPS://WWW.VIDYAVISION.COM/college/foo// "), "vidyavision.com/college/foo");
  assert.strictEqual(normalizeProfileUrl("https://www.vidyavision.com/college/foo bar"), "vidyavision.com/college/foo-bar");
});

test("merge keeps the curated id and fields, unions arrays", () => {
  const curated = [{ id: "kept-id", name: "Same College", vidyavisionProfileUrl: "https://www.vidyavision.com/college/same", type: "Deemed", courses: ["MBA"], profileText: "detail" }];
  const imported = [{ id: "same", name: "Same College", vidyavisionProfileUrl: "https://www.vidyavision.com/college/same/", type: "Private", courses: ["B.Tech"], specializations: ["CSE"] }];
  const [merged] = mergeColleges(curated, imported);
  assert.strictEqual(merged.id, "kept-id");
  assert.strictEqual(merged.type, "Deemed");
  assert.deepStrictEqual(merged.courses.sort(), ["B.Tech", "MBA"]);
  assert.deepStrictEqual(merged.specializations, ["CSE"]);
  assert.strictEqual(merged.profileText, "detail");
});

test("merge replaces template placeholder text with the clean source", () => {
  const curated = [{ id: "kept", name: "Same", vidyavisionProfileUrl: "https://www.vidyavision.com/college/same", scholarshipsSummary: "Students at [COLLEGENAME] get aid." }];
  const workbook = [{ id: "same", name: "Same", vidyavisionProfileUrl: "https://www.vidyavision.com/college/same", scholarshipsSummary: "Students at Same get aid." }];
  const [merged] = mergeColleges(curated, workbook);
  assert.strictEqual(merged.scholarshipsSummary, "Students at Same get aid.");
});

test("merge keeps colleges with no URL separate", () => {
  const a = [{ id: "a", name: "A" }];
  const b = [{ id: "b", name: "B" }];
  const merged = mergeColleges(a, b);
  assert.deepStrictEqual(merged.map((c) => c.id).sort(), ["a", "b"]);
});

test("merge keeps profilePrograms from both sources", () => {
  const curated = [{ id: "kept", name: "Same", vidyavisionProfileUrl: "https://www.vidyavision.com/college/same", profilePrograms: [{ course: "MBA" }] }];
  const workbook = [{ id: "same", name: "Same", vidyavisionProfileUrl: "https://www.vidyavision.com/college/same", profilePrograms: [{ course: "B.Tech", fee: "100" }], sourceSheets: ["Sheet1"] }];
  const [merged] = mergeColleges(curated, workbook);
  assert.deepStrictEqual(merged.profilePrograms, [{ course: "MBA" }, { course: "B.Tech", fee: "100" }]);
  assert.deepStrictEqual(merged.sourceSheets, ["Sheet1"]);
});
