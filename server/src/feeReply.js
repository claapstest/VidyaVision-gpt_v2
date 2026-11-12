const MAX_ROWS = 8;

function cardMarker(card) {
  return `[[COLLEGE_CARD]]${JSON.stringify({ id: card.id })}[[/COLLEGE_CARD]]`;
}

function feePeriodNote(value) {
  const hasPeriod = /\b(?:per\s+(?:year|annum|semester|term)|annual(?:ly)?|yearly|total\s+(?:course|program)\s+fee|\d+\s*(?:st|nd|rd|th)?\s+year|sem\.?\s*fee)\b/i.test(String(value || ""));
  return hasPeriod
    ? "Fee periods are shown as stated in the source. Confirm any unspecified periods with the college."
    : "The source does not specify whether these amounts are annual or for the full course.";
}

function formatFeeTable(name, rows) {
  const feeRows = (rows || []).map((row) =>
    `| ${String(row.name || "").replace(/\|/g, "\\|")} | ${String(row.duration || "Not listed").replace(/\|/g, "\\|")} | ${String(row.fee || "Not listed").replace(/\|/g, "\\|")} |`
  );
  const note = feePeriodNote((rows || []).map((row) => row.fee).join(" "));

  return `Published fee information for ${name || "this college"}:\n\n${note}\n\n| Course | Duration | Fee as listed |\n| --- | --- | --- |\n${feeRows.join("\n")}`;
}

// Deterministic fee answer: the numbers come from the scraped fee rows only,
// never from the LLM or the workbook's Excel fee column.
function buildFeeReply(card) {
  const name = card.name || "this college";
  const rows = (card.feeRows || []).slice(0, MAX_ROWS);
  let intro;
  const lines = [];

  if (rows.length) {
    intro = `Published fees for ${name} from its VidyaVision profile:`;
    lines.push(...rows.map((row) => `${row.name} — ${row.fee}${row.duration ? ` (${row.duration})` : ""}`));
  } else if (card.feeStatus === "none-published") {
    intro = `VidyaVision does not publish a fee for ${name}.`;
  } else if (card.feeStatus === "unscraped") {
    intro = `The fee for ${name} is not verified yet.`;
  } else if (card.fees) {
    intro = `Published fees for ${name} from its VidyaVision profile:`;
    lines.push(card.fees);
  } else {
    intro = `The fee for ${name} is not verified yet.`;
  }

  const link = card.applyUrl ? `\n\nProfile: ${card.applyUrl}` : "";
  const periodNote = lines.length
    ? `\n\n${feePeriodNote(rows.map((row) => row.fee).join(" "))}`
    : "";
  return `${intro}${lines.length ? "\n\n" + lines.join("\n") : ""}${periodNote}${link}\n\n${cardMarker(card)}\n[[SUGGESTIONS]]["Talk to Counselor","Compare with another college"][[/SUGGESTIONS]]`;
}

module.exports = { buildFeeReply, feePeriodNote, formatFeeTable };
