const test = require("node:test");
const assert = require("node:assert");
const { decideQuestionScope } = require("./scopeGuard");

test("allows company questions using the approved company knowledge", () => {
  assert.strictEqual(
    decideQuestionScope("What services can I get here?", "general", ""),
    "company"
  );
  assert.strictEqual(
    decideQuestionScope("How do I contact VidyaVision?", "general", ""),
    "company"
  );
});

test("allows education questions only when retrieved knowledge is available", () => {
  assert.strictEqual(
    decideQuestionScope("What is the fee at GITAM?", "fees", "College: GITAM. Fees: ..."),
    "knowledge"
  );
  assert.strictEqual(
    decideQuestionScope("What are the fees at an unknown college?", "fees", ""),
    "no-source"
  );
});

test("blocks unrelated and creative requests even if they mention a college", () => {
  assert.strictEqual(decideQuestionScope("What is the weather today?", "general", "College: X"), "out-of-scope");
  assert.strictEqual(decideQuestionScope("Write a poem about GITAM", "general", "College: GITAM"), "out-of-scope");
  assert.strictEqual(decideQuestionScope("Create a list of B.Tech colleges", "top-colleges", "College data"), "knowledge");
});
