const test = require("node:test");
const assert = require("node:assert");
const { raw } = require("./knowledgeBase");
const H = require("./collegeHighlights");

const byName = (name) => raw.universities.find((c) => c.name === name);

test("sections are picked from the question", () => {
  assert.deepStrictEqual(H.requestedSections("What is the NIRF ranking of GITAM?"), ["rankings"]);
  assert.deepStrictEqual(H.requestedSections("NAAC grade and reviews"), ["naac", "reviews"]);
  assert.deepStrictEqual(H.requestedSections("hostel and library facilities"), ["facilities"]);
  assert.deepStrictEqual(H.requestedSections("FAQs of KL University"), ["faqs"]);
  assert.deepStrictEqual(H.requestedSections("What is the B.Tech fee?"), []);
});

test("GITAM Hyderabad: rankings, NAAC, recognitions, reviews, facilities and FAQs come from its profile", () => {
  const h = H.getCollegeHighlights(byName("GITAM University, Hyderabad"));
  assert.ok(h.rankings.rows.some((r) => r.body === "NIRF 2025" && r.rank === "88th"), "NIRF 2025 rank 88th");
  assert.ok(h.rankings.rows.some((r) => r.body === "NIRF 2025" && r.category === "Pharmacy" && r.rank === "33rd"));
  assert.ok(h.rankings.rows.some((r) => /^QS Asia/.test(r.body) && r.rank === "801-850"));
  assert.strictEqual(h.naac.grade, "A+");
  assert.deepStrictEqual(h.recognitions.map((r) => r.body).sort(), ["AICTE", "COA", "NAAC", "NBA", "NCTE", "PCI", "UGC"]);
  assert.strictEqual(h.reviews.rating, "4.0–4.3 / 5");
  assert.match(h.reviews.likes, /praise/i);
  assert.match(h.reviews.dislikes, /criticism/i);
  const facilities = h.facilities.rows.map((f) => f.name);
  for (const name of ["Library", "Boys hostel", "Girls hostel", "Laboratories", "Sports", "Wi-Fi"]) assert.ok(facilities.includes(name), name);
  assert.match(h.facilities.rows.find((f) => f.name === "Laboratories").detail, /\(e\.g\., fluid mechanics, concrete technology\)/);
  assert.ok(h.faqs.length >= 3 && h.faqs.every((f) => f.q.endsWith("?") && f.a));
});

test("template boilerplate never becomes a ranking, rating or FAQ", () => {
  // 572 profiles carry "Features prominently in NIRF within top 100-200";
  // it is template filler, not this college's rank.
  const harshith = H.getCollegeHighlights(byName("Harshith Group of Institutions"));
  assert.strictEqual(harshith.rankings.rows.length, 0);
  assert.ok(!harshith.reviews || !/collegeratings|reputable affiliated with ,/.test(JSON.stringify(harshith.reviews)));
  assert.ok(harshith.faqs.every((f) => !/categorized as a ,/.test(f.a)));
  // "4 stars from 1 review" is a placeholder on ~500 profiles.
  assert.ok(!harshith.reviews || !harshith.reviews.siteRating);
});

test("a NAAC grade held by a parent group is not credited to the college sentence", () => {
  const naac = H.getNaac({
    name: "Example University",
    recognition: ["Building on the legacy of the Example group, which holds NAAC A+ accreditation, it grows."],
  });
  assert.strictEqual(naac.grade, "");
  const own = H.getNaac({ name: "Example University", recognition: ["Example University is NAAC accredited ('A+' Grade)."] });
  assert.strictEqual(own.grade, "A+");
});

test("colleges without profile sections still get every table, marked not listed", () => {
  // A record with only the recognition list, like most colleges before the crawl.
  const college = {
    name: "Sample Engineering College",
    vidyavisionProfileUrl: "https://www.vidyavision.com/college/sample-engineering-college",
    recognition: ["Approved By AICTE", "Accredited By NAAC", "Accredited By NBA", "Recognized By UGC"],
  };
  const answer = H.buildHighlightsAnswer(college, "NIRF ranking, NAAC, recognitions, reviews, facilities and FAQs");
  for (const title of ["NIRF & other rankings", "NAAC accreditation", "Recognitions & approvals", "Reviews & ratings", "Facilities", "FAQs"]) {
    assert.ok(answer.text.includes(`**${title} — Sample Engineering College**`), title);
  }
  assert.match(answer.text, /\| NAAC accreditation \| Accredited \(grade not listed\) \|/);
  assert.match(answer.text, /\| AICTE \| All India Council for Technical Education \| Approved \|/);
  assert.match(answer.text, new RegExp(`\\| NIRF \\| ${H.NOT_LISTED} \\|`));
  const summary = H.buildHighlightsSummaryTable(college);
  assert.match(summary, /\| Highlight \| Details \|/);
  assert.match(summary, /\| Recognitions \| AICTE, NAAC, NBA, UGC \|/);
});

test("the live vidyavision.com rating fills the Reviews table and the summary", () => {
  const college = { name: "Sample Engineering College", recognition: ["Approved By AICTE"] };
  const rating = { value: 4.3, count: 7, categories: { overall: 4.3, infrastructure: 4.5, placements: 3.8, affordability: 4 } };
  const answer = H.buildHighlightsAnswer(college, "reviews", { rating });
  assert.match(answer.text, /\| VidyaVision rating \| ★ 4\.3 \/ 5 \(7 reviews\) \|/);
  assert.match(answer.text, /\| Infrastructure \| 4\.5 \/ 5 \|/);
  assert.match(answer.text, /\| Placements \| 3\.8 \/ 5 \|/);
  assert.match(answer.text, /\| Affordability \| 4\.0 \/ 5 \|/);
  assert.ok(!/Not listed/.test(answer.text));
  assert.match(H.buildHighlightsSummaryTable(college, { rating: { value: 4, count: 1 } }), /\| Rating \| ★ 4\.0 \/ 5 \(1 review\) \|/);
});

test("every college in the catalog builds its tables without errors", () => {
  for (const college of raw.universities) {
    H.buildHighlightsAnswer(college, "nirf naac recognitions reviews facilities faqs");
    H.buildHighlightsSummaryTable(college);
  }
});

test("table cells escape pipes and never break a row", () => {
  const answer = H.buildHighlightsAnswer(
    { name: "Pipe College", recognition: ["Approved By AICTE"], profileDetails: [{ id: "sectionFAQs", title: "", text: "Q1. Is A | B true? Ans. Yes | no." }] },
    "faqs"
  );
  const row = answer.text.split("\n").find((line) => line.startsWith("| Is A"));
  assert.ok(row, "FAQ row present");
  assert.strictEqual(row.split(/(?<!\\)\|/).length - 2, 2, "exactly two cells");
});
