const test = require("node:test");
const assert = require("node:assert");
const { parseRatings, hasAllRatings } = require("./vidyavisionPage");

// Trimmed copy of the markup on a vidyavision.com college profile page.
const PAGE = `
<script type="application/ld+json">
{ "@type": "CollegeOrUniversity", "name": "Aditya University",
 "address": { "addressLocality": "Surampalem,,Andhra Pradesh,INDIA.,", },
"aggregateRating":{
"@type" : "AggregateRating",
"bestRating":"5",
"ratingValue":"4.3",
"reviewCount":"7",
"worstRating":"1"}}
</script>
<script type="text/javascript">
  $('#overallratingheader').barrating({ theme: 'fontawesome-stars-o', readonly: true, initialRating: "4.3" });
  $('#overallrating_info').barrating({ theme: 'fontawesome-stars-o'
      , readonly: true
      , initialRating: "4.3"
      , showSelectedRating: false });
  $('#infrarating_info').barrating({ readonly: true, initialRating: "4.5" });
  $('#campusrating_info').barrating({ readonly: true, initialRating: "4.4" });
  $('#facrating_info').barrating({ readonly: true, initialRating: "4.1" });
  $('#exporating_info').barrating({ readonly: true, initialRating: "4.1" });
  $('#placerating_info').barrating({ readonly: true, initialRating: "4.3" });
  $('#feerating_info').barrating({ readonly: true, initialRating: "4" });
</script>`;

test("reads the overall rating, review count and all six category ratings", () => {
  assert.deepStrictEqual(parseRatings(PAGE), {
    value: 4.3,
    count: 7,
    categories: { overall: 4.3, infrastructure: 4.5, campus: 4.4, faculty: 4.1, exposure: 4.1, placements: 4.3, affordability: 4 },
    placeholder: false,
  });
  assert.strictEqual(hasAllRatings(PAGE), true);
});

test("the site's seeded one-review 4/5 rating is flagged as a placeholder", () => {
  const seeded = PAGE.replace('"ratingValue":"4.3"', '"ratingValue":"4"').replace('"reviewCount":"7"', '"reviewCount":"1"').replace(/initialRating: "[\d.]+"/g, 'initialRating: "4"');
  assert.strictEqual(parseRatings(seeded).placeholder, true);
});

test("a page without ratings gives null, and a partial page is not complete yet", () => {
  assert.strictEqual(parseRatings("<html><body>No ratings here</body></html>"), null);
  const partial = PAGE.slice(0, PAGE.indexOf("#facrating_info"));
  assert.strictEqual(hasAllRatings(partial), false);
  assert.deepStrictEqual(Object.keys(parseRatings(partial).categories), ["overall", "infrastructure", "campus"]);
});

test("out-of-range or junk values are ignored", () => {
  const junk = `"aggregateRating":{"ratingValue":"9.9","reviewCount":"x"} $('#infrarating_info').barrating({ initialRating: "0" });`;
  assert.strictEqual(parseRatings(junk), null);
});
