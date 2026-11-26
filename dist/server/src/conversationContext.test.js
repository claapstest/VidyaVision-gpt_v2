const test = require("node:test");
const assert = require("node:assert/strict");
const { buildRetrievalQuery } = require("./conversationContext");

test("builds retrieval context from recent user messages, not assistant replies", () => {
  const history = [
    { role: "user", content: "I am looking at colleges in Guntur" },
    { role: "assistant", content: "What course are you interested in?" },
    { role: "user", content: "B.Tech CSE" },
    { role: "assistant", content: "Got it. What else can I help with?" },
    { role: "user", content: "What should I do about my rank?" },
  ];

  assert.equal(
    buildRetrievalQuery(history),
    "I am looking at colleges in Guntur B.Tech CSE What should I do about my rank?"
  );
});

test("limits the retrieval context to the most recent user messages", () => {
  const history = [
    { role: "user", content: "Old unrelated question" },
    { role: "user", content: "I am considering engineering" },
    { role: "user", content: "I got rank 12000" },
    { role: "user", content: "I want CSE in Guntur" },
  ];

  assert.equal(
    buildRetrievalQuery(history),
    "I am considering engineering I got rank 12000 I want CSE in Guntur"
  );
});
