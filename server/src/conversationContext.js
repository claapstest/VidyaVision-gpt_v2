function buildRetrievalQuery(history, maxUserMessages = 3) {
  return history
    .filter((message) => message.role === "user")
    .slice(-maxUserMessages)
    .map((message) => message.content)
    .join(" ");
}

module.exports = { buildRetrievalQuery };
