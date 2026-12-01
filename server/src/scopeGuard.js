const COMPANY_QUERY =
  /\bvidyavision\b|\babout\s+(?:the\s+)?(?:company|portal|website)\b|\bservices?\b(?=.*\b(?:here|portal|website|company)\b)|\bcontact\s+(?:vidyavision|us|the\s+company)\b|\bphone\s+number\b|\bemail\s+address\b|\bwebsite\b|\bportal\b|\bcollege\s+predictor\b|\bstudy\s+abroad\b|\beducation\s+loan\b|\bcareer\s+guidance\b/i;

const EDUCATION_QUERY =
  /\bcolleges?\b|\buniversit(?:y|ies)\b|\binstitutes?\b|\bcourses?\b|\bprograms?\b|\bdegrees?\b|\bspeciali[sz]\w*\b|\beligib\w*\b|\badmissions?\b|\bapply\b|\bfees?\b|\btuition\b|\bcost\b|\bcharges?\b|\bhow much\b|\bcutoffs?\b|\bplacements?\b|\bpackages?\b|\bscholarships?\b|\bhostels?\b|\bfacilit\w*\b|\bcampus\b|\bentrance exams?\b|\bexams?\b|\bjee\b|\bneet\b|\beapcet\b|\beamcet\b|\bicet\b|\bresults?\b|\bexam notifications?\b|\btimetables?\b|\brankings?\b|\bnirf\b|\brecognition\b|\baccreditation\b|\blocation\b|\bdistrict\b|\bstate\b|\bcounsel(?:ing|ling)?\b|\badvis(?:or|er)\b|\bcompare\b|\bcomparison\b|\bpredictor\b|\babout\b.*\bcollege\b/i;

const UNSUPPORTED_REQUEST =
  /\b(?:translate|code|recipe|poem|joke|fiction|roleplay|pretend)\b|\b(?:write|compose)\s+(?:a\s+)?(?:story|poem|joke|song|recipe)\b/i;

// Follow-up patterns: pronouns/references that point back to a previous turn.
const FOLLOWUP_RE =
  /\b(it|its|this|that|they|their|them|there|the same|this one|that one|these|those|the college|the university|the institute|the course|the exam)\b/i;

function decideQuestionScope(message, intent, knowledgeContext, history) {
  const text = String(message || "");
  if (UNSUPPORTED_REQUEST.test(text)) return "out-of-scope";
  if (COMPANY_QUERY.test(text)) return "company";

  const supportedIntent = intent && intent !== "general";
  // If the message itself mentions education topics, it's in scope.
  if (supportedIntent || EDUCATION_QUERY.test(text)) {
    if (!String(knowledgeContext || "").trim()) return "no-source";
    return "knowledge";
  }
  // Follow-up check: if the message uses pronouns/references and recent
  // conversation was about education, treat it as a contextual follow-up.
  if (FOLLOWUP_RE.test(text) && history && history.length > 0) {
    const recentEducation = history
      .slice(-4)
      .some((msg) => EDUCATION_QUERY.test(msg.content));
    if (recentEducation) {
      if (!String(knowledgeContext || "").trim()) return "no-source";
      return "knowledge";
    }
  }
  // Questions like "where is it located?" or "what are the fees?" with
  // recent educational context should not be rejected.
  if (/\b(where|what|how|when|which|who|does|do|is|are|can)\b/i.test(text) && history && history.length > 0) {
    const recentEducation = history
      .slice(-4)
      .some((msg) => EDUCATION_QUERY.test(msg.content));
    if (recentEducation && String(knowledgeContext || "").trim()) {
      return "knowledge";
    }
  }

  return "out-of-scope";
}

module.exports = { decideQuestionScope };
