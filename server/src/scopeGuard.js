const COMPANY_QUERY =
  /\bvidyavision\b|\babout\s+(?:the\s+)?(?:company|portal|website)\b|\bservices?\b(?=.*\b(?:here|portal|website|company)\b)|\bcontact\s+(?:vidyavision|us|the\s+company)\b|\bphone\s+number\b|\bemail\s+address\b|\bwebsite\b|\bportal\b|\bcollege\s+predictor\b|\bstudy\s+abroad\b|\beducation\s+loan\b|\bcareer\s+guidance\b/i;

const EDUCATION_QUERY =
  /\bcolleges?\b|\buniversit(?:y|ies)\b|\binstitutes?\b|\bcourses?\b|\bprograms?\b|\bdegrees?\b|\bspeciali[sz]\w*\b|\beligib\w*\b|\badmissions?\b|\bapply\b|\bfees?\b|\btuition\b|\bcost\b|\bcharges?\b|\bhow much\b|\bcutoffs?\b|\bplacements?\b|\bpackages?\b|\bscholarships?\b|\bhostels?\b|\bfacilit\w*\b|\bcampus\b|\bentrance exams?\b|\bexams?\b|\bjee\b|\bneet\b|\beapcet\b|\beamcet\b|\bicet\b|\bresults?\b|\bexam notifications?\b|\btimetables?\b|\brankings?\b|\bnirf\b|\brecognition\b|\baccreditation\b|\blocation\b|\bdistrict\b|\bstate\b|\bcounsel(?:ing|ling)?\b|\badvis(?:or|er)\b|\bcompare\b|\bcomparison\b|\bpredictor\b|\babout\b.*\bcollege\b/i;

const UNSUPPORTED_REQUEST =
  /\b(?:translate|code|recipe|poem|joke|fiction|roleplay|pretend)\b|\b(?:write|compose)\s+(?:a\s+)?(?:story|poem|joke|song|recipe)\b/i;

function decideQuestionScope(message, intent, knowledgeContext) {
  const text = String(message || "");
  if (UNSUPPORTED_REQUEST.test(text)) return "out-of-scope";
  if (COMPANY_QUERY.test(text)) return "company";

  const supportedIntent = intent && intent !== "general";
  if (!supportedIntent && !EDUCATION_QUERY.test(text)) return "out-of-scope";
  if (!String(knowledgeContext || "").trim()) return "no-source";

  return "knowledge";
}

module.exports = { decideQuestionScope };
