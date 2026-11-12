// Task 5 verification: first chip of every tab + every Colleges sub-pill.
// Asserts no honest-fallback reply and that faqs/relatedLinks are present.
const BASE = "http://localhost:3005";
const CASES = [
  ["Colleges/All", "What courses, durations, and eligibility are listed for GITAM Deemed to be University?"],
  ["Colleges/Admissions", "How can I get admission to KL University?"],
  ["Colleges/Fees", "What course fees are listed for Aditya University?"],
  ["Colleges/Facility", "What are the hostel facilities like at GITAM University?"],
  ["Colleges/Placements", "Which top companies visit KL University for placements?"],
  ["Colleges/Scholarships", "What scholarships does GGU Rajahmundry offer?"],
  ["Colleges/Cutoffs", "Which VidyaVision colleges have AP EAPCET cutoff records?"],
  ["Exams/All", "When is AP EAPCET 2026 counselling starting?"],
  ["Exams/Results", "When will the AP EAPCET 2026 result be released?"],
  ["Exams/Dates", "What are the JEE Main 2026 application dates?"],
  ["Comparisons/All", "Which has better placements, KL University or VIT-AP University?"],
  ["TopColleges/All", "B.Tech colleges in Guntur"],
  ["TopColleges/Location", "B.Tech colleges in Hyderabad"],
];
const FALLBACK = /I can only help|couldn't find|doesn't list|I don't have|not on VidyaVision/i;

async function main() {
  let bad = 0;
  for (const [name, message] of CASES) {
    try {
      const res = await fetch(BASE + "/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: "t5-" + name.replace(/[^a-z]/gi, "-"), message }),
      });
      const data = await res.json();
      const fallback = FALLBACK.test(data.reply || "");
      const ok = !fallback && Array.isArray(data.faqs) && data.relatedLinks.length >= 1;
      if (!ok) bad++;
      console.log(
        (ok ? "OK  " : "FAIL") + " " + name +
        (fallback ? " [fallback reply: " + String(data.reply).slice(0, 80) + "]" : "") +
        " faqs=" + (data.faqs || []).length + " links=" + (data.relatedLinks || []).length
      );
    } catch (e) {
      bad++;
      console.log("FAIL " + name + " error: " + e.message);
    }
  }
  console.log(bad === 0 ? "ALL PASS" : bad + " failures");
}
main();
