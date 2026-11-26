const test = require("node:test");
const assert = require("node:assert");
const { pickFaqs, buildRelatedLinks, detectExam } = require("./enrichment");

test("pickFaqs returns at most 3 and never a predictor FAQ", () => {
  const out = pickFaqs("Tell me something about colleges");
  assert.ok(out.length <= 3);
  assert.ok(out.every((f) => !/predict/i.test(f.q)));
});

test("pickFaqs prefers FAQs relevant to the question", () => {
  const out = pickFaqs("Does VidyaVision process my admission application?");
  assert.ok(out.length >= 1);
  assert.ok(/admission/i.test(out[0].q));
});

test("buildRelatedLinks uses only truthy KB urls", () => {
  // a college object without a profile url still gets the fallback block
  assert.deepEqual(buildRelatedLinks({ college: { name: "X" } }), [
    { label: "Explore colleges on VidyaVision", url: "https://www.vidyavision.com/" },
  ]);
  assert.deepEqual(
    buildRelatedLinks({ college: { name: "X", vidyavisionProfileUrl: "https://www.vidyavision.com/u/x" } })[0],
    { label: "X — VidyaVision profile", url: "https://www.vidyavision.com/u/x" }
  );
  // nothing matched at all → real VidyaVision directory link, so every answer
  // has a Related Links block like Shiksha's
  assert.deepEqual(buildRelatedLinks(), [
    { label: "Explore colleges on VidyaVision", url: "https://www.vidyavision.com/" },
  ]);
  const both = buildRelatedLinks({
    college: { name: "X", vidyavisionProfileUrl: "https://www.vidyavision.com/u/x" },
    exam: { name: "AP EAMCET 2026", vidyavisionUrl: "https://www.vidyavision.com/entrance-exam/ap-eamcet" },
  });
  assert.strictEqual(both.length, 2);
  assert.strictEqual(both[1].url, "https://www.vidyavision.com/entrance-exam/ap-eamcet");
});

test("detectExam matches a KB exam by name tokens and nothing for chatter", () => {
  const exam = detectExam("When is AP EAPCET 2026 counselling?");
  assert.ok(exam && /ap-eamcet/.test(exam.vidyavisionUrl));
  assert.strictEqual(detectExam("hello there friend"), null);
});
