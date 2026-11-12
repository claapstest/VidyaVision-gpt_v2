const test = require("node:test");
const assert = require("node:assert");
const { buildFeeReply, feePeriodNote, formatFeeTable } = require("./feeReply");

test("fee table labels ambiguous amounts without claiming annual or total fees", () => {
  const table = formatFeeTable("X College", [
    { name: "B.Tech", fee: "Rs. 16,33,600", duration: "4 Year(s)" },
  ]);
  assert.match(table, /\| Course \| Duration \| Fee as listed \|/);
  assert.match(table, /does not specify whether these amounts are annual or for the full course/i);
  assert.doesNotMatch(table, /Fee \(this year\)|Total course fee/);
});

test("fee period note respects periods explicitly included in the source", () => {
  assert.match(feePeriodNote("Rs. 1,00,000 per year"), /shown as stated/i);
  assert.match(feePeriodNote("1st year Sem. Fee"), /shown as stated/i);
});

test("fee reply uses the scraped rows and never asks the LLM", () => {
  const reply = buildFeeReply({ id: "x", name: "X College", feeRows: [{ name: "B.Tech", fee: "Rs. 1,80,800", duration: "4 Year(s)" }] });
  assert.match(reply, /1,80,800/);
  assert.match(reply, /\[\[COLLEGE_CARD\]\]/);
});

test("none-published and unscraped produce different wording", () => {
  assert.match(buildFeeReply({ id: "x", name: "X", feeStatus: "none-published" }), /does not publish/i);
  assert.match(buildFeeReply({ id: "x", name: "X", feeStatus: "unscraped" }), /not verified/i);
});

test("legacy prose is shown when there are no structured rows", () => {
  const reply = buildFeeReply({ id: "x", name: "X", feeStatus: "parsed", fees: "B.Tech — Rs. 75,000 (4 Year(s))" });
  assert.match(reply, /75,000/);
});

test("row list is capped at 8", () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ name: "C" + i, fee: "Rs. 1" }));
  const reply = buildFeeReply({ id: "x", name: "X", feeRows: rows });
  assert.match(reply, /C7/);
  assert.doesNotMatch(reply, /C8/);
});
