// Tests for the college/exam export import and the answers built from it.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { htmlToMarkdown } = require("./htmlContent");
const { readScript, forEachInsert } = require("../scripts/lib/sqlServerInserts");
const { toRecord, formatFees } = require("../scripts/import-college-export");
const { validDate, dateRange } = require("../scripts/import-entrance-exams");
const { applyCollegeExport } = require("./catalog");
const { parseExamDates, parseMarkdownDateTables } = require("./examPage");
const { findExam, examTopic, buildExamAnswer } = require("./examKnowledge");
const live = require("./liveExamDates");
const P = require("./collegeProfile");

test("CMS HTML becomes chat markdown: headings, lists, tables, links, entities", () => {
  const md = htmlToMarkdown(`<h2 style="x"><span>Fees &ndash; 2026</span></h2><p style="text-align:justify">Pay&nbsp;online at <a href="https://example.com/pay">the portal</a>.</p>
    <ul><li>Step one</li><li><strong>Step</strong> two</li></ul><ol><li>First</li><li>Second</li></ol>
    <table><tbody><tr><td>Category</td><td>Fee</td></tr><tr><td>OC | BC</td><td>INR 1,200</td></tr></tbody></table><script>alert(1)</script>`);
  assert.strictEqual(md, [
    "**Fees – 2026**",
    "Pay online at [the portal](https://example.com/pay).",
    "- Step one\n- Step two",
    "1. First\n2. Second",
    "| Category | Fee |\n| --- | --- |\n| OC \\| BC | INR 1,200 |",
  ].join("\n\n"));
});

test("SQL Server scripts are read whatever the encoding, quotes and CASTs", () => {
  const sql = "USE [X]\nGO\nINSERT [dbo].[T] ([Name], [Note], [N], [When], [Missing]) VALUES (N'O''Brien College', N'line one\nline two, (with) commas', 4.5, CAST(N'2026-05-12T00:00:00' AS SmallDateTime), NULL)\nINSERT [dbo].[T] ([Name], [Note], [N], [When], [Missing]) VALUES (N'Second', N'', 1, CAST(N'1990-01-01T00:00:00' AS SmallDateTime), NULL)\n";
  const file = path.join(os.tmpdir(), `sql-${process.pid}.sql`);
  fs.writeFileSync(file, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(sql, "utf16le")]));
  const rows = [];
  const n = forEachInsert(readScript(file), (row) => rows.push(row));
  fs.unlinkSync(file);
  assert.strictEqual(n, 2);
  assert.deepStrictEqual(rows[0], { Name: "O'Brien College", Note: "line one\nline two, (with) commas", N: 4.5, When: "2026-05-12T00:00:00", Missing: null });
  assert.strictEqual(validDate(rows[1].When), "", "1990 placeholder dates are dropped");
  assert.deepStrictEqual(dateRange("2026-05-12T00:00:00", "2025-05-18T00:00:00"), { from: "2026-05-12", to: "" }, "an end before the start is dropped");
});

const ROW = {
  CollegeName: "Sample University", collegeShortName: "SU", StateName: "Andhra Pradesh", DistrictName: "Guntur", Estd: "2001",
  CollegeTypeName: "Private University", CoEdStatusName: "Co-Education", MinorityStatusName: "Non Minority", NAACRatingName: "a++",
  OVERALLRating: "4.3", INFRARating: "4.5", FacultyRating: "4.1", PlacementRating: "4.3", CampusFacilityRating: "4.5",
  CAMPUSRatingRating: "4.4", CAMPUSLIFERating: "4.4", IndustryExposureRating: "4.1", FeeRating: "4", Recommends: 7, NotRecommends: 0,
  FacilityNames: "Library, Lab, Library", RecognitionNames: "Approved By AICTE, Recognized By UGC", FullPublicURL: "https://www.vidyavision.com/college/sample-university",
  CourseNames: "B.Tech, MBA", SpecializationName: "CSE, ECE", CourseDuration: "2, 4", CourseFee: "1340000.00, 150000",
  Eligibility: "<p>10+2 with <strong>60%</strong></p>", AdmissionProcedure: null, AboutCollegecontent: "<p>About text.</p>",
  AdmissionsContent: "", PlacementsContent: "<h3>Placements</h3><p>Top recruiters: TCS.</p>", ScholarshipsContent: null,
  FacultyContent: null, FecilityContent: null, RankingsRatingContent: "<p>NIRF 2025: 120.</p>",
};

test("an export row keeps every field; a seeded 4/5 rating is flagged", () => {
  const { record, content } = toRecord(ROW, "test");
  assert.strictEqual(record.naacGrade, "A++");
  assert.deepStrictEqual(record.facilities, ["Library", "Lab"]);
  assert.deepStrictEqual(record.durations, ["2 years", "4 years"]);
  assert.deepStrictEqual(record.fees, ["Rs. 13,40,000", "Rs. 1,50,000"]);
  assert.strictEqual(record.ratings.placements, 4.3);
  assert.strictEqual(record.ratings.campusLife, 4.4);
  assert.strictEqual(record.ratings.placeholder, false);
  assert.strictEqual(record.eligibility, "10+2 with 60%");
  assert.deepStrictEqual(Object.keys(content), ["about", "placements", "rankings"]);
  const seeded = toRecord({ ...ROW, OVERALLRating: 4, INFRARating: 4, FacultyRating: 4, PlacementRating: 4, CampusFacilityRating: 4, CAMPUSRatingRating: 4, CAMPUSLIFERating: 4, IndustryExposureRating: 4, FeeRating: 4, Recommends: 1 }, "test");
  assert.strictEqual(seeded.record.ratings.placeholder, true);
  assert.deepStrictEqual(formatFees("abc, 0"), ["abc", "0"]);
});

test("the export fills existing colleges by page URL and adds the new ones", () => {
  const { record } = toRecord(ROW, "test");
  const fresh = toRecord({ ...ROW, CollegeName: "New College", FullPublicURL: "https://www.vidyavision.com/college/new-college" }, "test").record;
  const curated = { id: "sample", name: "Sample University", type: "Deemed", vidyavisionProfileUrl: "https://vidyavision.com/college/Sample-University/", recognition: ["Approved By AICTE"], courses: ["B.Tech"] };
  const out = applyCollegeExport([curated], [record, fresh]);
  assert.strictEqual(out.length, 2);
  assert.strictEqual(out[0].id, "sample", "curated id kept");
  assert.strictEqual(out[0].type, "Deemed", "curated value wins");
  assert.strictEqual(out[0].naacGrade, "A++");
  assert.deepStrictEqual(out[0].recognition, ["Approved By AICTE", "Recognized By UGC"]);
  assert.deepStrictEqual(out[0].courses, ["B.Tech", "MBA"]);
  assert.strictEqual(out[1].id, "new-college");
  assert.strictEqual(out[1].location, "Guntur, Andhra Pradesh");
});

test("questions go to the right college section", () => {
  const cases = {
    "Placements at Aditya University": "placements",
    "Which companies visit KL University?": "placements",
    "How can I get admission to KL University?": "admissions",
    "Admission procedure at GITAM": "admissionProcedure",
    "What scholarships does GGU offer?": "scholarships",
    "Faculty at JNTU Kakinada": "faculty",
    "What specializations are available at KL University?": "courses",
    "Eligibility at Aditya University": "eligibility",
    "Overview of Aditya University": "about",
    "Full facilities details of Aditya University": "facilitiesFull",
    "Tell me about Aditya University": "",
  };
  for (const [q, want] of Object.entries(cases)) assert.strictEqual(P.questionSection(q), want, q);
});

test("the full profile shows every structured field; a section shows in full", () => {
  const { record, content } = toRecord(ROW, "test");
  const college = applyCollegeExport([], [record])[0];
  const profile = P.buildProfileAnswer(college, content, P.exportRating(college)).text;
  for (const want of ["Guntur, Andhra Pradesh", "| Established | 2001 |", "| NAAC grade | A++ |", "Recognized By UGC", "Library, Lab", "| Campus life | 4.4 / 5 |", "7 recommend · 0 don't", "CSE, ECE", "2 years, 4 years", "Rs. 13,40,000", "- Placements:", "- Rankings:", "- Eligibility:"]) {
    assert.ok(profile.includes(want), want);
  }
  const placements = P.buildSectionAnswer(college, content, "placements").text;
  assert.ok(placements.startsWith("**Placements — Sample University**"));
  assert.ok(placements.includes("Top recruiters: TCS."));
  assert.strictEqual(P.buildSectionAnswer(college, content, "faculty"), null, "no data, no answer");
  const seeded = P.buildProfileAnswer(college, content, { ...P.exportRating(college), placeholder: true }).text;
  assert.ok(seeded.includes("No student ratings yet"));
});

const DATES_PAGE = `<script type="application/ld+json">{"dateModified": "Jul 01, 2026"}</script>
  <h3>AP EAPCET 2026 Exam Dates</h3>
  <table><tr><td>Event</td><td>Date</td></tr>
  <tr><td>Notification Release</td><td>03 February 2026</td></tr>
  <tr><td>Registration</td><td>04 February &ndash; 17 March 2026</td></tr>
  <tr><td>Result Declaration</td><td>July 01, 2026</td></tr></table>
  <table><tr><td>Category</td><td>Fee</td></tr><tr><td>OC</td><td>INR 1,200</td></tr><tr><td>SC</td><td>INR 600</td></tr></table>`;

test("only event/date tables are read as exam dates, from pages and from markdown", () => {
  const tables = parseExamDates(DATES_PAGE);
  assert.strictEqual(tables.length, 1, "the fee table is not a dates table");
  assert.strictEqual(tables[0].title, "AP EAPCET 2026 Exam Dates");
  assert.deepStrictEqual(tables[0].rows[1], ["Registration", "04 February – 17 March 2026"]);
  const md = parseMarkdownDateTables(htmlToMarkdown(DATES_PAGE));
  assert.strictEqual(md.length, 1);
  assert.strictEqual(md[0].rows.length, 3);
});

test("exam names, alternative names and ordinary words", () => {
  const name = (q) => (findExam(q) || {}).shortName || null;
  assert.strictEqual(name("TS EAMCET result"), "TG EAPCET");
  assert.strictEqual(name("When is the Telangana EAPCET exam?"), "TG EAPCET");
  assert.strictEqual(name("neet syllabus"), "NEET UG");
  assert.strictEqual(name("NEET PG dates"), "NEET PG");
  assert.strictEqual(name("jee mains application form"), "JEE Main");
  assert.strictEqual(name("CAT exam dates"), "CAT");
  assert.strictEqual(name("just tell me about KL University"), null);
  assert.strictEqual(name("Can you set a reminder?"), null);
  assert.strictEqual(examTopic("When is AP EAPCET counselling?"), "dates");
  assert.strictEqual(examTopic("AP EAPCET counselling process"), "counselling");
  assert.strictEqual(examTopic("GATE cut off"), "cutoff");
});

test("exam dates come live from the page, cached, and fall back to the saved table", async () => {
  live._disablePersistence();
  live._clearCache();
  const exam = { shortName: "AP EAPCET", name: "AP EAPCET", url: "https://www.vidyavision.com/entrance-exam/ap-eapcet", overview: htmlToMarkdown(DATES_PAGE), updated: "2026-07-01", articles: [] };
  let calls = 0;
  live._setFetch(async () => { calls++; return { ok: true, text: async () => DATES_PAGE.replace("03 February 2026", "05 February 2026") }; });
  const first = await live.getExamDates(exam);
  const again = await live.getExamDates(exam);
  assert.strictEqual(first.source, "live");
  assert.strictEqual(first.updated, "Jul 01, 2026");
  assert.strictEqual(first.tables[0].rows[0][1], "05 February 2026", "the live page wins");
  assert.strictEqual(calls, 1, "cached");
  const answer = await buildExamAnswer(exam, "When is AP EAPCET?", live.getExamDates);
  assert.ok(answer.text.includes("| Notification Release | 05 February 2026 |"));
  assert.match(answer.text, /Live from the \[AP EAPCET page\]/);

  live._clearCache();
  live._setFetch(async () => { throw new Error("offline"); });
  const saved = await live.getExamDates(exam);
  assert.strictEqual(saved.source, "saved");
  assert.strictEqual(saved.tables[0].rows[0][1], "03 February 2026");
  const offline = await buildExamAnswer(exam, "AP EAPCET dates", live.getExamDates);
  assert.match(offline.text, /couldn't reach vidyavision\.com/);
});
