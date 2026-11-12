const test = require("node:test");
const assert = require("node:assert/strict");
const { buildCollegeDataTable, buildProfileTable, isFullProfileQuestion } = require("./profileTable");

test("shows aggregated workbook fields as bullets and omits duration", () => {
  const bullets = buildProfileTable(
    [{
      course: "B.Tech, MBA",
      specialization: "Computer Science, Data Science",
      duration: "4, 2",
      fee: "500000, 300000",
      eligibility: "Passed 10+2, with Physics and Mathematics.",
    }],
    "Show courses, specializations, duration, fee and eligibility"
  );

  assert.ok(bullets.includes("- Course:\n  - B.Tech\n  - MBA"));
  assert.ok(bullets.includes("- Fee (as listed):\n  - 5,00,000\n  - 3,00,000"));
  assert.ok(bullets.includes("- Eligibility:\n  - Passed 10+2, with Physics and Mathematics."));
  assert.ok(!bullets.includes("Duration"));
  assert.ok(bullets.includes("does not show which fee or eligibility belongs to each course."));
  assert.ok(!bullets.includes("Not listed"));
});

test("returns no table when no requested workbook field has data", () => {
  assert.equal(buildProfileTable([{ course: "B.Tech" }], "Show eligibility"), "");
  assert.equal(buildProfileTable([{ course: "B.Tech" }], "Tell me about this college"), "");
});

test("escapes table delimiters in workbook text", () => {
  const bullets = buildProfileTable(
    [{ eligibility: "Score A | B and pass 10+2" }],
    "What is the eligibility?"
  );
  assert.ok(bullets.includes("  - Score A \\| B and pass 10+2"));
});

test("splits eligibility criteria into readable points and shows at most five", () => {
  const criteria = [
    "A relevant Master's degree (such as an MBA or equivalent postgraduate degree in a commerce/management discipline) from a recognized university with a minimum aggregate of 55% marks.",
    "A relevant Master's degree (e.g., M.A. in English) from a recognized university with a minimum aggregate of 55% marks (or an equivalent CGPA grade).",
    "A relevant Master's degree such as M.Tech/M.E. in CSE/IT, an MCA, or an M.Sc. in Computer Science/Information Technology from a recognized university.",
    "Candidate must have passed the qualifying examination.",
    "Minimum 50% marks are required.",
    "Applicants must also qualify in the entrance examination.",
  ].join(", ");
  const answer = buildProfileTable([{ course: "Postgraduate courses", eligibility: criteria }], "Show eligibility");
  const eligibility = answer.slice(answer.indexOf("- Eligibility:"));
  const points = eligibility.split("\n").filter((line) => line.startsWith("  - "));

  assert.equal(points.length, 5);
  assert.ok(points[0].includes("commerce/management discipline"));
  assert.ok(points[1].includes("M.A. in English"));
  assert.ok(points[2].includes("M.Tech/M.E. in CSE/IT"));
  assert.ok(points[3].includes("qualifying examination"));
  assert.ok(points[4].includes("Minimum 50% marks"));
  assert.ok(!eligibility.includes("+1 more"));
});

test("keeps actual per-course rows without inventing missing cells", () => {
  const table = buildProfileTable(
    [
      { course: "B.Tech", duration: "4", fee: "500000" },
      { course: "MBA" },
    ],
    "Show courses, fee and duration"
  );
  assert.ok(table.includes("| Course | Fee (as listed) |"));
  assert.ok(table.includes("| B.Tech | 5,00,000 |"));
  assert.ok(table.includes("| MBA |  |"));
  assert.ok(!table.includes("Duration"));
  assert.ok(!table.includes("Not listed"));
});

test("does not include duration from aggregated program data", () => {
  const bullets = buildProfileTable(
    [{ course: "Course A, Course B, Course C", duration: "3, 4", fee: "100000, 200000, 300000" }],
    "Show course fees and duration"
  );
  assert.ok(bullets.includes("- Course:\n  - Course A\n  - Course B\n  - Course C"));
  assert.ok(bullets.includes("- Fee (as listed):\n  - 1,00,000\n  - 2,00,000\n  - 3,00,000"));
  assert.ok(!bullets.includes("Duration"));
  assert.ok(bullets.includes("does not show which fee or eligibility belongs to each course."));
  assert.ok(!bullets.includes("Not listed"));
});

test("does not return a duration field for duration-only questions", () => {
  assert.equal(buildProfileTable([{ course: "B.Tech", duration: "2004-02-03 00:00:00" }], "Show duration"), "");
});

test("formats fees with Indian-style comma grouping and preserves decimals", () => {
  const bullets = buildProfileTable(
    [{ course: "B.Tech, MBA", fee: "1340000.00, 150000.00, 0" }],
    "Show course fees"
  );
  assert.ok(bullets.includes("- Course:\n  - B.Tech\n  - MBA"));
  assert.ok(bullets.includes("- Fee (as listed):\n  - 13,40,000.00\n  - 1,50,000.00\n  - 0"));
  assert.ok(!bullets.includes("Not listed"));
});

test("formats college data as bullets with sub-bullets per course", () => {
  const bullets = buildCollegeDataTable({
    scholarshipsSummary: "Merit awards and need-based fee support",
  }, "What scholarships are available?");

  assert.ok(bullets.includes("- Scholarships: Merit awards and need-based fee support"));
});

test("long scraped summaries are trimmed to a short bullet", () => {
  const longText = "Placement cell supports internships and recruitment. " + "More detail here. ".repeat(40);
  const bullets = buildCollegeDataTable({ placementsSummary: longText }, "Tell me about placements");
  const line = bullets.split("\n").find((l) => l.startsWith("- Placements:"));

  assert.ok(line.length < 300, "placement bullet should be trimmed");
  assert.ok(/\.\.\.|…/.test(line), "trimmed bullet should be marked with an ellipsis");
  assert.match(bullets, /- Placements: Placement cell supports internships and recruitment\b/);
});

test("full workbook questions include all available college and program fields", () => {
  const college = {
    location: "Visakhapatnam, Andhra Pradesh",
    state: "Andhra Pradesh",
    district: "Visakhapatnam",
    established: "2008",
    type: "Public",
    coEdStatus: "Co-Education",
    minorityStatus: "Non Minority",
    recognition: ["Recognized By UGC"],
    courses: ["BA", "LLM"],
    specializations: ["Law"],
    scholarshipsSummary: "Merit scholarship",
    placementsSummary: "Placement support",
    sourceSheets: ["Sheet2"],
    vidyavisionProfileUrl: "https://example.com/profile",
  };
  const details = buildCollegeDataTable(college, "Show all Excel data");
  const programs = buildProfileTable([{
    course: "BA, LLM",
    specialization: "Law",
    duration: "3, 2",
    fee: "50000, 70000",
    eligibility: "Relevant degree",
    admissionProcedure: "Entrance test",
  }], "Show all Excel data");

  assert.ok(details.includes("- Location: Visakhapatnam, Andhra Pradesh"));
  assert.ok(details.includes("- Courses:\n  - BA\n  - LLM"));
  assert.ok(details.includes("- Specializations:\n  - Law"));
  assert.ok(details.includes("- Profile URL: https://example.com/profile"));
  assert.ok(programs.includes("- Course:\n  - BA\n  - LLM"));
  assert.ok(!programs.includes("Duration"));
  assert.ok(programs.includes("- Eligibility:\n  - Relevant degree"));
  assert.ok(programs.includes("- Admission procedure: Entrance test"));
});

test("aggregate cells cap long lists with a remainder count", () => {
  const courses = Array.from({ length: 20 }, (_, i) => "Course " + (i + 1)).join(", ");
  const bullets = buildProfileTable([{ course: courses, fee: "500000" }], "Show all Excel data");
  const subLines = bullets.split("\n").filter((l) => l.startsWith("  - Course "));

  assert.ok(subLines.length === 12, "should show 12 course sub-bullets");
  assert.ok(bullets.includes("  - +8 more"));
  assert.ok(!bullets.includes("Course 13"));
});

test("full workbook fee tables keep Indian comma formatting", () => {
  const bullets = buildProfileTable([{
    fee: "1340000.00, 150000.00",
  }], "Show the complete workbook data");

  assert.ok(isFullProfileQuestion("Show all details for this college"));
  assert.ok(bullets.includes("- Fee (as listed):\n  - 13,40,000.00\n  - 1,50,000.00"));
});
