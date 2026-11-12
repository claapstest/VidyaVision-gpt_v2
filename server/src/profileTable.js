const FIELD_CONFIG = [
  { pattern: /course|branch/i, label: "Course", key: "course", list: true },
  { pattern: /speciali[sz]|branch/i, label: "Specialization", key: "specialization", list: true },
  { pattern: /fee|tuition|cost|charges?|how much|expense/i, label: "Fee (as listed)", key: "fee", list: true },
  { pattern: /eligib/i, label: "Eligibility", key: "eligibility" },
  { pattern: /admission|apply|procedure/i, label: "Admission procedure", key: "admissionProcedure" },
];

function splitList(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item && !/^(null|none|nan)$/i.test(item));
}

function cleanValue(value) {
  return String(value || "")
    .replace(/\|/g, "\\|")
    .replace(/\s+/g, " ")
    .trim();
}

// Scraped scholarship/placement summaries run to several paragraphs. Keep the
// first sentences so the answer stays a short fact row, not a wall of text.
function shorten(value, maxLength = 160) {
  const text = cleanValue(value);
  if (text.length <= maxLength) return text;
  const cut = text.slice(0, maxLength);
  const sentenceEnd = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "));
  return (sentenceEnd > 60 ? cut.slice(0, sentenceEnd + 1) : cut.replace(/\s+\S*$/, "")) + "…";
}

// Scraped eligibility cells join one statement per program with "., " (or ". ,").
// Split them so the answer reads as points, not one wall of text.
function eligibilityPoints(value) {
  const text = String(value || "");
  const points = [];
  let depth = 0;
  let start = 0;
  const startsEligibilityStatement = (index) =>
    /^(?:(?:the\s+)?candidates?\b|you\b|must\b|have\b|pass(?:ed)?\b|a\s+(?:bachelor|master|minimum|relevant|recognized|recognised)\b|an\s+(?:applicant|candidate|eligible|undergraduate|graduate|equivalent|recognized|recognised)\b|b\.?\s*tech\b|m\.?\s*(?:tech|sc|a|com)\b|mba\b|mca\b|minimum\b|qualif\w*\b|completed\b|applicants?\b|students?\b|eligible\b|admission\b|should\b)/i.test(
      text.slice(index).trimStart()
    );

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if ((ch === "." || ch === ",") && depth === 0) {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) j++;
      if (ch === "." && text[j] === ",") {
        points.push(text.slice(start, i));
        start = j + 1;
        i = j;
      } else if (startsEligibilityStatement(j)) {
        points.push(text.slice(start, i));
        start = j;
        i = j - 1;
      }
    }
  }
  points.push(text.slice(start));
  return points
    .map((point) => cleanValue(point.replace(/^[\s.,;]+|[\s.,;]+$/g, "")))
    .filter((point) => point.length > 2);
}

function renderEligibility(value, maxPoints = 5) {
  const all = eligibilityPoints(value);
  if (!all.length) return "";
  const shown = all.slice(0, maxPoints);
  const sub = shown.map((point) => `  - ${point}`).join("\n");
  return `- Eligibility:\n${sub}`;
}

function isAggregatedProgram(programs) {
  if (programs.length !== 1) return false;
  return ["course", "specialization", "fee"].some(
    (key) => splitList(programs[0][key]).length > 1
  );
}

function formatAggregateValue(program, field) {
  const value = String(program[field.key] || "").trim();
  if (!value) return "";
  if (!field.list) return cleanValue(value);

  const entries = splitList(value).map((entry) =>
    field.key === "fee" ? formatFee(entry) : entry
  );
  // A cell holding 40 semicolon-separated items is a wall of text, not a table.
  const shown = entries.slice(0, 12);
  if (entries.length > shown.length) shown.push(`+${entries.length - shown.length} more`);
  return cleanValue(shown.join("; "));
}

function buildAggregateProgramsTable(program, fields) {
  // Aggregated rows list many courses/amounts in one cell. formatAggregateValue
  // already caps long lists at 12 items with a "+N more" note, so just render
  // each item as a sub-bullet; never guess which fee matches which course.
  const bullets = fields
    .map((field) => {
      if (field.key === "eligibility") return renderEligibility(program.eligibility);
      const value = formatAggregateValue(program, field);
      if (!value) return null;
      if (field.list) {
        const items = value.split("; ").filter(Boolean);
        if (items.length === 0) return null;
        const sub = items.map((item) => `  - ${item}`).join("\n");
        return `- ${field.label}:\n${sub}`;
      }
      return `- ${field.label}: ${value}`;
    })
    .filter(Boolean);
  if (!bullets.length) return "";
  bullets.push(
    "The source lists these details separately, so it does not show which fee or eligibility belongs to each course."
  );
  return bullets.join("\n");
}

function isFullProfileQuestion(question) {
  return /\b(all|everything|full|complete|entire|excel|spreadsheet|workbook)\b/i.test(question) ||
    /\b(all|full|complete)\s+(the\s+)?(data|details|information|profile)\b/i.test(question) ||
    /\babout\s+(the\s+)?college\b/i.test(question);
}

function buildCollegeDataTable(college, question) {
  if (!college) return "";
  const fullProfile = isFullProfileQuestion(question);
  const fields = [
    { pattern: /location|address|district|state/i, label: "Location", value: college.location },
    { pattern: /state/i, label: "State", value: college.state },
    { pattern: /district/i, label: "District", value: college.district },
    { pattern: /establish|founded|year/i, label: "Established", value: college.established },
    { pattern: /college type|private|government|deemed|type/i, label: "College type", value: college.type },
    { pattern: /co.?ed|gender/i, label: "Co-ed status", value: college.coEdStatus },
    { pattern: /minority/i, label: "Minority status", value: college.minorityStatus },
    { pattern: /recognition|accredit|approved|approval/i, label: "Recognition", value: (college.recognition || []).join(", ") },
    { pattern: /scholarship|financial aid/i, label: "Scholarships", value: college.scholarshipsSummary, summary: true },
    { pattern: /placement|package|recruit/i, label: "Placements", value: college.placementsSummary, summary: true },
    { pattern: /source sheet/i, label: "Workbook sheet(s)", value: (college.sourceSheets || []).join(", ") },
    { pattern: /profile link|official link|website|url/i, label: "Profile URL", value: college.vidyavisionProfileUrl },
  ];
  const selected = fields.filter((field) =>
    (fullProfile || field.pattern.test(question)) && String(field.value || "").trim()
  );
  // General college query (e.g. "Tell me about X"): show all available details
  const displayFields = selected.length
    ? selected
    : fields.filter((field) => String(field.value || "").trim());
  if (fullProfile) {
    for (const [label, values] of [
      ["Courses", college.courses],
      ["Specializations", college.specializations],
    ]) {
      if (Array.isArray(values) && values.length) {
        displayFields.splice(label === "Courses" ? 7 : 8, 0, {
          label,
          value: values.join("; "),
        });
      }
    }
  }
  if (!displayFields.length) return "";
  // A lone "College type" row is filler next to the real answer/table.
  if (displayFields.length === 1 && displayFields[0].label === "College type") return "";
  // Everything as bullets with sub-bullets for list items — no tables, no long
  // paragraphs. List fields cap at 8 items with a "+N more" note.
  function listItems(value) {
    return value.split(/;\s*|,\s*/).filter(Boolean);
  }
  const bullets = displayFields.map((field) => {
    let value = field.summary ? shorten(field.value) : cleanValue(field.value);
    if (/^Course(s)?$/.test(field.label) || /^Specialization(s)?$/.test(field.label)) {
      const items = listItems(value);
      if (items.length === 0) return "";
      const shown = items.slice(0, 8);
      const sub = shown.map((item) => `  - ${item}`).join("\n");
      const rest = items.length > 8 ? `\n  - +${items.length - 8} more` : "";
      return `- ${field.label}:\n${sub}${rest}`;
    }
    return `- ${field.label}: ${value}`;
  }).filter(Boolean);
  return bullets.join("\n");
}

function buildFullProgramsTable(programs) {
  const rows = (programs || []).filter((program) => Object.values(program).some((value) => String(value || "").trim()));
  if (!rows.length) return "";
  const fields = [
    ["course", "Course"],
    ["specialization", "Specialization"],
    ["fee", "Fee (as listed)"],
    ["eligibility", "Eligibility"],
    ["admissionProcedure", "Admission procedure"],
  ];
  if (isAggregatedProgram(rows)) {
    return buildAggregateProgramsTable(
      rows[0],
      fields.map(([key, label]) => ({
        key,
        label,
        list: ["course", "specialization", "fee"].includes(key),
      }))
    );
  }
  return rows
    .map((program) =>
      fields
        .map(([key, label]) => {
          if (key === "eligibility") return renderEligibility(program[key]);
          const value = key === "fee" ? formatFeeList(program[key]) : program[key];
          return `- ${label}: ${cleanValue(value)}`;
        })
        .filter(Boolean)
        .join("\n")
    )
    .join("\n\n");
}

function formatFee(value) {
  const amount = String(value || "").trim();
  const match = amount.match(/^(-?)(\d+)(\.\d+)?$/);
  if (!match) return cleanValue(amount);

  const digits = match[2];
  const lastThree = digits.slice(-3);
  const prefix = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  const groupedInteger = prefix ? `${prefix},${lastThree}` : lastThree;
  return `${match[1]}${groupedInteger}${match[3] || ""}`;
}

function formatFeeList(value) {
  return String(value || "")
    .split(/,\s+(?=-?\d)/)
    .map(formatFee)
    .join(", ");
}

function buildProfileTable(programs, question) {
  const availablePrograms = (programs || []).filter((program) =>
    Object.values(program).some((value) => String(value || "").trim())
  );
  if (isFullProfileQuestion(question)) return buildFullProgramsTable(availablePrograms);
  const requestedFields = FIELD_CONFIG.filter((field) => field.pattern.test(question));
  if (!requestedFields.length) return "";
  const hasRequestedData = requestedFields.some((field) =>
    availablePrograms.some((program) => String(program[field.key] || "").trim())
  );
  if (!hasRequestedData) return "";
  if (!requestedFields.some((field) => field.key === "course")) {
    requestedFields.unshift(FIELD_CONFIG[0]);
  }

  if (isAggregatedProgram(availablePrograms)) {
    return buildAggregateProgramsTable(availablePrograms[0], requestedFields);
  }

  const rows = availablePrograms.filter((program) =>
    requestedFields.some((field) => String(program[field.key] || "").trim())
  );
  if (!rows.length) return "";

  return rows
    .map((program) =>
      requestedFields
        .map((field) => {
          if (field.key === "eligibility") return renderEligibility(program[field.key]);
          const value = field.key === "fee" ? formatFeeList(program[field.key]) : program[field.key];
          return `- ${field.label}: ${cleanValue(value)}`;
        })
        .filter(Boolean)
        .join("\n")
    )
    .join("\n\n");
}

module.exports = { buildCollegeDataTable, buildProfileTable, isFullProfileQuestion, formatFee, cleanValue };
