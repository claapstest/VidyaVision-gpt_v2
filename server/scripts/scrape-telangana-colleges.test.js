const test = require("node:test");
const assert = require("node:assert");
const scraper = require("./scrape-telangana-colleges");

test("extracts only Telangana course directory links", () => {
  const html = `
    <a href="/list-of-colleges/engineering/btech/telangana">B.Tech Telangana</a>
    <a href="/list-of-colleges/management/mba/telangana">MBA Telangana</a>
    <a href="/list-of-colleges/engineering/btech/andhra-pradesh">B.Tech Andhra Pradesh</a>
  `;
  const categories = scraper.extractCategories(html);
  assert.deepStrictEqual(categories.map((category) => category.courseId), ["btech", "mba"]);
  assert.strictEqual(categories[0].courseLabel, "Bachelor of Engineering / Technology");
});

test("extracts listing profiles but skips featured colleges and subpages", () => {
  const html = `
    <a href="https://www.vidyavision.com/college/featured-college">Featured</a>
    <a href="../../../college/telangana-engineering-college">College</a>
    <a href="../../../college/telangana-engineering-college/courses">Courses</a>
    <span id="ContentPlaceHolder1_ContentPlaceHolder1_lvDataPager1">Pager</span>
    <a href="../../../college/outside-pager">Not a result</a>
  `;
  assert.deepStrictEqual(
    scraper.extractProfileUrls(html, "https://www.vidyavision.com/list-of-colleges/engineering/btech/telangana"),
    ["https://www.vidyavision.com/college/telangana-engineering-college"]
  );
});

test("reads ASP.NET page numbers and the next numeric pager action", () => {
  const html = `
    <span class="pagercurrent">2</span>
    <input type="submit" name="page-three" value="3" class="pagernumeric" />
    <input type="submit" name="page-dots" value="..." class="pagernext" />
  `;
  assert.strictEqual(scraper.readCurrentPage(html), 2);
  assert.deepStrictEqual(scraper.readNextPageAction(html, 2), {
    target: "page-three",
    argument: "",
    value: "3",
  });
  assert.deepStrictEqual(scraper.readNextPageAction('<span class="pagercurrent">5</span>', 5), null);
});

test("chooses the forward ellipsis instead of the previous pager range", () => {
  const html = `
    <input type="submit" name="previous-range" value="..." class="pagernext" />
    <input type="submit" name="page-six" value="6" class="pagernumeric" />
    <input type="submit" name="page-seven" value="7" class="pagernumeric" />
    <span class="pagercurrent">10</span>
    <input type="submit" name="next-range" value="..." class="pagernext" />
  `;
  assert.deepStrictEqual(scraper.readNextPageAction(html, 10), {
    target: "next-range",
    argument: "",
    value: "...",
  });
});

test("extracts a college profile with complete detail sections", () => {
  const html = `
    <title>Sample College : Ranking, Admissions, Courses</title>
    <meta name="description" content="Profile description">
    <div class="col_logo_pro"><div class="clg-est-date">ESTD:<span> 2001 </span></div></div>
    <h1 class="col_pro_name">Sample College : Ranking, Admissions</h1>
    <div class="col_loca_info"><span>Hyderabad, Telangana</span></div>
    <ul class="col_spl_info">
      <li><span class="clg_label">Co-Ed Status :</span><div><span>Co-Education</span></div></li>
      <li><span class="clg_label">College Type</span><div><span id="ContentPlaceHolder1_lbltype">Public</span></div></li>
      <li><span class="clg_label">Minority Status :</span><div><span id="ContentPlaceHolder1_lblMinority">Non Minority</span></div></li>
    </ul>
    <div class="col_Pro_content_Wrap">
      <div id="sectionAdmissions" class="contentSection">
        <h2 class="clg_sect_header">Admissions</h2><p>Admission details.</p>
      </div>
      <div id="sectionCoursesandFeeContentContent" class="contentSection">
        <h2 class="clg_sect_header">Courses and Fees</h2>
        <table><tr><th>Course</th><th>Category</th><th>Fee</th></tr>
          <tr><td>B.E / B.Tech</td><td>Engineering</td><td>Rs. 50,000</td></tr>
        </table>
      </div>
      <div id="sectionPlacements" class="contentSection">
        <h2 class="clg_sect_header">Placements</h2><p>Placement details.</p>
      </div>
    </div>
  `;
  const record = scraper.extractCollege(
    html,
    "https://www.vidyavision.com/college/sample-college",
    ["Bachelor of Engineering / Technology"]
  );
  assert.strictEqual(record.name, "Sample College");
  assert.strictEqual(record.location, "Hyderabad, Telangana");
  assert.strictEqual(record.established, 2001);
  assert.strictEqual(record.type, "Public");
  assert.strictEqual(record.coEdStatus, "Co-Education");
  assert.ok(record.courses.includes("Bachelor of Engineering / Technology"));
  assert.ok(record.profileDetails.some((section) => section.title === "Admissions"));
  assert.match(record.profileText, /Rs\. 50,000/);
});

test("respects robots disallow rules and merges profile details", () => {
  assert.deepStrictEqual(scraper.robotsDisallows("User-agent: *\nDisallow: /admin\nAllow: /"), ["/admin"]);
  assert.strictEqual(scraper.isAllowed("https://www.vidyavision.com/college/sample", ["/admin"]), true);
  assert.strictEqual(scraper.isAllowed("https://www.vidyavision.com/admin/leads", ["/admin"]), false);
  const merged = scraper.mergeRecord(
    { id: "sample", courses: ["MBA"], profileText: "" },
    { id: "sample", courses: ["B.Tech"], profileText: "Full profile" }
  );
  assert.deepStrictEqual(merged.courses, ["MBA", "B.Tech"]);
  assert.strictEqual(merged.profileText, "Full profile");
});
