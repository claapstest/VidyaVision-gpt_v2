const test = require("node:test");
const assert = require("node:assert");
const live = require("./liveRatings");

const URL_OK = "https://www.vidyavision.com/college/aditya-university-andhrapradesh";
const HEAD = `"aggregateRating":{"@type":"AggregateRating","ratingValue":"4.3","reviewCount":"7"}
$('#overallrating_info').barrating({ initialRating: "4.3" });
$('#infrarating_info').barrating({ initialRating: "4.5" });
$('#campusrating_info').barrating({ initialRating: "4.4" });
$('#facrating_info').barrating({ initialRating: "4.1" });
$('#exporating_info').barrating({ initialRating: "4.1" });
$('#placerating_info').barrating({ initialRating: "4.3" });
$('#feerating_info').barrating({ initialRating: "4" });`;

// A fake response whose body arrives in chunks; counts how many were read.
function fakeResponse(chunks, stats) {
  let i = 0;
  return {
    ok: true,
    body: {
      getReader() {
        return {
          read: async () => {
            if (i >= chunks.length) return { done: true };
            stats.read++;
            return { done: false, value: new TextEncoder().encode(chunks[i++]) };
          },
        };
      },
    },
  };
}

test("fetches once, then serves the cached rating", async () => {
  live._clearCache();
  const stats = { calls: 0, read: 0 };
  live._setFetch(async () => { stats.calls++; return fakeResponse([HEAD], stats); });
  const [a, b] = await Promise.all([live.getLiveRating(URL_OK), live.getLiveRating(URL_OK)]);
  const c = await live.getLiveRating(URL_OK);
  assert.strictEqual(stats.calls, 1, "concurrent and repeat lookups share one fetch");
  for (const r of [a, b, c]) {
    assert.strictEqual(r.value, 4.3);
    assert.strictEqual(r.count, 7);
    assert.strictEqual(r.categories.placements, 4.3);
    assert.strictEqual(r.source, "live");
  }
});

test("stops reading once every rating has been seen", async () => {
  live._clearCache();
  const stats = { read: 0 };
  const rest = Array.from({ length: 50 }, () => "x".repeat(10000));
  live._setFetch(async () => fakeResponse([HEAD, ...rest], stats));
  const r = await live.getLiveRating(URL_OK);
  assert.strictEqual(r.value, 4.3);
  assert.strictEqual(stats.read, 1, "only the first chunk was read");
});

test("a failed fetch falls back to the saved rating, and other sites are refused", async () => {
  live._clearCache();
  let calls = 0;
  live._setFetch(async () => { calls++; throw new Error("network down"); });
  const saved = { value: 4.1, count: 3, categories: {} };
  assert.deepStrictEqual(await live.getLiveRating(URL_OK, saved), { ...saved, source: "saved" });
  assert.strictEqual(await live.getLiveRating(URL_OK), null);
  assert.strictEqual(await live.getLiveRating("https://evil.example.com/college/x"), null);
  assert.strictEqual(await live.getLiveRating("http://www.vidyavision.com/college/x"), null, "https only");
  assert.strictEqual(calls, 1, "the failure is cached briefly; other sites never fetched");
});
