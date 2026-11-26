const test = require("node:test");
const assert = require("node:assert");
const { splitStreamTokens, shouldStreamReply, streamPace } = require("./chat");

const FEE_REPLY = [
  "Published fee information for Aditya University:",
  "",
  "| Course | Duration | Fee as listed |",
  "| --- | --- | --- |",
  "| M.sc | 2 Year(s) | Rs. 1,50,000.00 |",
  "| B.E / B.Tech | 4 Year(s) | Rs. 13,40,000.00 |",
  "",
  "The source does not specify whether these amounts are annual or for the full course.",
].join("\n");

const join = (tokens) => tokens.map((t) => t.text).join("");

test("tokens always join back to the exact reply", () => {
  const samples = [
    FEE_REPLY,
    "**NIRF & other rankings — GITAM University, Hyderabad**\n\n| Ranking | Rank |\n| --- | --- |\n| NIRF 2025 | 88th |",
    "Fees: Rs 1,00,000. Tabs\tand\r\nWindows lines… **unclosed bold",
    "",
  ];
  for (const s of samples) assert.strictEqual(join(splitStreamTokens(s)), s);
  // Random text never stalls or loses characters.
  for (let k = 0; k < 500; k++) {
    let s = "";
    for (let j = 0; j < 60; j++) s += "ab |*-.\n ,1"[Math.floor(Math.random() * 15)] || "x";
    assert.strictEqual(join(splitStreamTokens(s)), s);
  }
});

test("a table streams cell by cell, with the divider line in one piece", () => {
  const tokens = splitStreamTokens(FEE_REPLY);
  assert.ok(tokens.some((t) => t.text === "| --- | --- | --- |"), "divider is one token");
  assert.ok(!tokens.some((t) => /^\|\s*-+$/.test(t.text)), "divider never arrives half-typed");
  // Words inside a row arrive one at a time ...
  for (const word of ["M.sc", "Year(s)", "1,50,000.00", "B.E", "B.Tech"]) {
    assert.ok(tokens.some((t) => t.text === word), word);
  }
  // ... with no sentence pauses for "M.sc" or "Rs." inside cells.
  const rowStart = tokens.findIndex((t) => t.text === "M.sc");
  const rowEnd = tokens.findIndex((t, i) => i > rowStart && t.text === "\n");
  assert.ok(tokens.slice(rowStart, rowEnd).every((t) => t.pauseExtraMs === 0));
  // Prose after the table still pauses at its full stop.
  assert.ok(tokens.some((t) => t.text === "." && t.pauseExtraMs > 0));
});

test("a bold title arrives whole, so no stray ** shows while typing", () => {
  const tokens = splitStreamTokens("**Reviews & ratings — KL University**\n\nText.");
  assert.strictEqual(tokens[0].text, "**Reviews & ratings — KL University**");
});

test("every reply with text streams; LLM replies once long enough", () => {
  assert.strictEqual(shouldStreamReply(false, FEE_REPLY), true, "knowledge-base table answer streams");
  assert.strictEqual(shouldStreamReply(false, "Hi! How can I help?"), true, "short canned reply streams");
  assert.strictEqual(shouldStreamReply(false, "   "), false, "card-only reply stays JSON");
  assert.strictEqual(shouldStreamReply(true, "Short."), false);
  assert.strictEqual(shouldStreamReply(true, "x".repeat(60)), true);
});

test("long replies type faster, but never more than 5x", () => {
  assert.strictEqual(streamPace("x".repeat(500)), 1);
  assert.ok(streamPace("x".repeat(1800)) < 1);
  assert.strictEqual(streamPace("x".repeat(100000)), 1 / 5);
});
