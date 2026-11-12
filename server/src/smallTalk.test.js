const test = require("node:test");
const assert = require("node:assert/strict");
const { getSmallTalkReply } = require("./smallTalk");

test("replies naturally to greetings and common conversational messages", () => {
  assert.match(getSmallTalkReply("hello"), /^Hi!/);
  assert.match(getSmallTalkReply("Good morning!"), /help you with today/);
  assert.match(getSmallTalkReply("How are you?"), /thanks for asking/);
  assert.match(getSmallTalkReply("Thank you"), /You’re welcome/);
  assert.match(getSmallTalkReply("Who are you?"), /VidyaVisionGPT/);
  assert.match(getSmallTalkReply("What can you do?"), /explore colleges and courses/);
});

test("leaves substantive questions for the regular answer flow", () => {
  assert.equal(getSmallTalkReply("What is the fee at GITAM?"), "");
  assert.equal(getSmallTalkReply("Hi, what courses does KL offer?"), "");
  assert.equal(getSmallTalkReply("Tell me about AP EAMCET"), "");
});
