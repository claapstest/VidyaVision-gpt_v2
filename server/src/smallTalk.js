function getSmallTalkReply(message) {
  const text = String(message || "")
    .toLowerCase()
    .trim()
    .replace(/[.!?]+$/g, "")
    .replace(/\s+/g, " ");

  if (/^(hi|hello|hey|hiya|good morning|good afternoon|good evening)( there)?$/.test(text)) {
    return "Hi! What can I help you with today?";
  }
  if (/^(how are you|how's it going|how are things)$/.test(text)) {
    return "I’m doing well, thanks for asking. What would you like to know?";
  }
  if (/^(thanks|thank you|thx|appreciate it)$/.test(text)) {
    return "You’re welcome! Let me know if you have another question.";
  }
  if (/^(who are you|what are you)$/.test(text)) {
    return "I’m VidyaVisionGPT. I can help you explore colleges, courses, entrance exams, and admissions.";
  }
  if (/^(what can you do|how can you help|help)$/.test(text)) {
    return "I can help you explore colleges and courses, understand entrance exams, compare options, and find admission information. What are you looking for?";
  }

  return "";
}

module.exports = { getSmallTalkReply };
