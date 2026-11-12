const test = require("node:test");
const assert = require("node:assert");
const R = require("./retrieval");

test("normalize hinglish + intents", () => {
  assert.strictEqual(R.normalizeHinglish("GATE score kitna chahiye?"), "gate score how much chahiye");
  // predictor functionality removed per client: no gate-predictor/admission-chances intents
  assert.notStrictEqual(R.classifyIntent("predict colleges for GATE score 450 under OBC").intent, "gate-predictor");
  assert.notStrictEqual(R.classifyIntent("What are my chances with AP EAMCET rank 12000 under BC-B?").intent, "admission-chances");
  assert.strictEqual(R.classifyIntent("what are hostel facilities?").intent, "facility");
});
test("no predictor intents are produced", () => {
  for (const q of ["I got 320 GATE score predictor", "predict colleges for gate score 85",
    "gate 340 score which colleges", "admission chances with 70 rank in JEE Main"]) {
    const r = R.classifyIntent(q);
    assert.notStrictEqual(r.intent, "gate-predictor");
    assert.notStrictEqual(r.intent, "admission-chances");
  }
});
test("parity intents: compare, chances, top-colleges, scholarships", () => {
  assert.strictEqual(R.classifyIntent("GGU Rajahmundry vs Aditya University placements?").intent, "compare");
  assert.strictEqual(R.classifyIntent("Which has better placements, IIT Bombay or IIT Delhi?").intent, "compare");
  assert.strictEqual(R.classifyIntent("B.Tech colleges in East Godavari").intent, "top-colleges");
  assert.strictEqual(R.classifyIntent("Top B.Tech colleges in Mumbai").intent, "top-colleges");
  assert.strictEqual(R.classifyIntent("Show colleges for CSE").intent, "top-colleges");
  assert.strictEqual(R.classifyIntent("Which colleges offer Civil Engineering?").intent, "top-colleges");
  assert.strictEqual(R.classifyIntent("Which colleges accept AP EAPCET?").intent, "top-colleges");
  assert.strictEqual(R.classifyIntent("What need-based scholarships are available?").intent, "scholarships");
  // regression: old intents unchanged
  assert.strictEqual(R.classifyIntent("What are hostel facilities?").intent, "facility");
  assert.strictEqual(R.classifyIntent("Which companies visited LPU for placements?").intent, "placements");
});

test("compareColleges matches KB names, never invents", () => {
  const res = R.compareColleges("Which has better placements, Godavari Global University or Aditya University?");
  assert.strictEqual(res.colleges.length, 2);
  assert.ok(res.colleges.every((c) => c.name && c.applyUrl !== undefined));
  // hyphenated / comma names must still match ("VIT-AP", "SRM University, AP")
  const hyphen = R.compareColleges("Which college has better facilities, GITAM University or Vignan University?");
  assert.strictEqual(hyphen.colleges.length, 2);
  assert.ok(/VIT-AP|Vignan/i.test(R.compareColleges("Compare KL University and VIT-AP University").colleges.map((c) => c.name).join(",")));
  const none = R.compareColleges("Compare qzxqv987 vs vvvzq612");
  assert.strictEqual(none.colleges.length, 0);
});

test("findColleges matches a named KB college and ignores unknown names", () => {
  const hit = R.findColleges("What is the fee structure of GGU Rajahmundry?", 1);
  assert.strictEqual(hit.length, 1);
  assert.strictEqual(hit[0].id, "ggu-rajahmundry");
  assert.strictEqual(R.findColleges("fees of Hogwarts Institute", 1).length, 0);
});

test("compare intent handles 'Compare X and Y' and matches exact names", () => {
  assert.strictEqual(R.classifyIntent("Compare GGU Rajahmundry and Aditya University fees").intent, "compare");
  const res = R.compareColleges("Compare GGU Rajahmundry and Aditya University fees");
  assert.deepStrictEqual(res.colleges.map((c) => c.id).sort(), ["aditya-university", "ggu-rajahmundry"]);
});

test("topColleges filters by location without fake ranks", () => {
  const list = R.topColleges({ location: "Godavari", limit: 6 });
  assert.ok(list.length >= 1 && list.length <= 6);
  assert.ok(list.every((c) => /godavari/i.test(c.location)));
});

test("findSimilarColleges returns two other colleges for the discussed course", () => {
  const KB = require("./knowledgeBase");
  const current = KB.raw.universities.find((college) => college.id === "kl-university");
  assert.ok(current);

  const result = R.findSimilarColleges(current.id, "What are the MBA fees at KL University?");
  assert.equal(result.course, "MBA");
  assert.equal(result.colleges.length, 2);
  assert.ok(result.colleges.every((college) => college.id !== current.id));

  const mba = R.detectCourse("MBA colleges").course;
  assert.ok(result.colleges.every((college) => {
    const candidate = KB.raw.universities.find((entry) => entry.id === college.id);
    return candidate.courses.some((course) => mba.test(course));
  }));
});

test("findSimilarColleges follows the searched B.Tech course, not another course at the same college", () => {
  const KB = require("./knowledgeBase");
  const current = KB.raw.universities.find((college) => college.id === "kl-university");
  const btech = R.detectCourse("B.Tech colleges").course;
  const result = R.findSimilarColleges(
    current.id,
    "Show me B.Tech colleges, including colleges that also offer MBA"
  );

  assert.equal(result.course, "B.Tech");
  assert.equal(result.colleges.length, 2);
  assert.ok(result.colleges.every((college) => college.id !== current.id));
  assert.ok(result.colleges.every((college) => {
    const candidate = KB.raw.universities.find((entry) => entry.id === college.id);
    return candidate.courses.some((course) => btech.test(course));
  }));
});

test("findSimilarColleges prefers colleges from the same location as the user's preference", () => {
  const KB = require("./knowledgeBase");
  const current = KB.raw.universities.find(
    (college) => college.id === "audisankara-college-of-engineering-and-technology-gudur"
  );
  assert.ok(current);

  // No location in the question: fall back to the current college's district.
  const nearby = R.findSimilarColleges(current.id, "What are the B.Tech fees at Audisankara?");
  assert.equal(nearby.colleges.length, 2);
  assert.ok(nearby.colleges.every((college) => /nellore/i.test(college.location)));

  // A location named in the question wins over the current college's district.
  const guntur = R.findSimilarColleges(current.id, "B.Tech colleges in Guntur");
  assert.equal(guntur.colleges.length, 2);
  assert.ok(guntur.colleges.every((college) => /guntur/i.test(college.location)));
});

test("topColleges filters engineering branches from specializations", () => {
  const cseBranch = R.detectEngineeringBranch("Show colleges for CSE");
  assert.strictEqual(cseBranch.label, "Computer Science and Engineering");
  const cseColleges = R.topColleges({ specializationTerms: cseBranch.terms, limit: 6 });
  assert.ok(cseColleges.length > 0);
  assert.ok(cseColleges.every((college) =>
    college.specializations.some((specialization) => /computer science/i.test(specialization))
  ));

  const civilBranch = R.detectEngineeringBranch("Civil Engineering colleges");
  const civilColleges = R.topColleges({ specializationTerms: civilBranch.terms, limit: 6 });
  assert.ok(civilColleges.length > 0);
  assert.ok(civilColleges.every((college) =>
    college.specializations.some((specialization) => /civil/i.test(specialization))
  ));

  const powerBranch = R.detectEngineeringBranch("Power Engineering colleges");
  assert.strictEqual(powerBranch.label, "Power Engineering");
  assert.ok(R.topColleges({ specializationTerms: powerBranch.terms, limit: 3 }).length > 0);

  assert.strictEqual(R.detectEngineeringBranch("MBA colleges"), null);
  const mbaCourse = R.detectCourse("MBA colleges");
  const mbaColleges = R.topColleges({ courseRe: mbaCourse.course, limit: 6 });
  const universitiesById = new Map(require("./knowledgeBase").raw.universities.map((college) => [college.id, college]));
  assert.ok(mbaColleges.length > 0);
  assert.ok(mbaColleges.every((college) =>
    universitiesById.get(college.id).courses.some((course) => mbaCourse.course.test(course))
  ));
});

test("topColleges includes scraped Telangana colleges and branch-specific results", () => {
  const telanganaCse = R.topColleges({
    location: "Telangana",
    specializationTerms: R.detectEngineeringBranch("CSE colleges").terms,
    limit: 6,
  });
  const telanganaEce = R.topColleges({
    location: "Telangana",
    specializationTerms: R.detectEngineeringBranch("ECE colleges").terms,
    limit: 6,
  });

  assert.ok(telanganaCse.length > 0);
  assert.ok(telanganaEce.length > 0);
  assert.ok([...telanganaCse, ...telanganaEce].every((college) => /Telangana/i.test(college.location)));
  assert.ok(telanganaCse.every((college) =>
    college.specializations.some((specialization) => /computer science/i.test(specialization))
  ));
  assert.ok(telanganaEce.every((college) =>
    college.specializations.some((specialization) => /electronics and communication/i.test(specialization))
  ));
});

test("follow-up branch searches retain the previous college-search location", () => {
  const history = [
    { role: "user", content: "Best B.Tech colleges in Guntur" },
    { role: "assistant", content: "Here are colleges to explore." },
  ];
  assert.strictEqual(R.getPreviousCollegeLocation(history), "Guntur");
  assert.strictEqual(R.extractLocation("CSE colleges in Vijayawada"), "Vijayawada");
  assert.strictEqual(
    R.getPreviousCollegeLocation([{ role: "user", content: "What are GITAM's fees?" }]),
    ""
  );
});

test("retrieval corpus is college-only", () => {
  const KB = require("./knowledgeBase");
  const college = KB.retrieveContext("What is the fee structure at GITAM University");
  assert.match(college, /College: .*GITAM/i);
  // Off-topic queries must not pull exam / FAQ / portal-page content (removed from the corpus).
  const offTopic = KB.retrieveContext("AP EAMCET 2026 exam dates eligibility syllabus");
  assert.ok(!/Exam: |Q: .*\| A: |question papers|study abroad/i.test(offTopic));
});

test("EAPCET college suggestions come only from colleges with cutoff records", () => {
  const KB = require("./knowledgeBase");
  const colleges = KB.getCollegesWithCutoffData("EAPCET");

  assert.deepStrictEqual(
    colleges.map((college) => college.id).sort(),
    ["aditya-university", "centurion-university", "ggu-rajahmundry"]
  );
  assert.ok(colleges.every((college) => college.courses.length > 0 && college.applyUrl));
  assert.deepStrictEqual(KB.getCollegesWithCutoffData("TG EAPCET"), []);
});

test("Excel profile data is loaded and searchable by course eligibility", () => {
  const KB = require("./knowledgeBase");
  const college = KB.raw.universities.find((entry) => entry.id === "dmgmch-purulia");

  assert.ok(KB.raw.universities.length > 10000);
  assert.ok(college);
  assert.ok(college.profilePrograms.length > 0);
  assert.match(KB.retrieveContext(
    "Deben Mahata Government Medical College and Hospital MBBS eligibility duration"
  ), /Eligibility: .*NEET-UG/i);
  assert.match(KB.getCollegeFeeText(college.id), /Fee: 0/);
});

test("Excel scholarship and placement data is searchable for named colleges", () => {
  const KB = require("./knowledgeBase");
  const scholarship = KB.retrieveContext(
    "A.J.K. Mass Communication Research Centre scholarship information"
  );
  const placements = KB.retrieveContext(
    "Damodaram Sanjivayya National Law University placements"
  );

  assert.match(scholarship, /Scholarships:/i);
  assert.match(scholarship, /Obaid Siddiqui|Jamia Millia Islamia/i);
  assert.match(placements, /Placements:/i);
  assert.match(placements, /salary|placement|placed/i);
});
