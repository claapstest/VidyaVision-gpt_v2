const express = require("express");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const path = require("path");
const config = require("./config");
const chatRoute = require("./routes/chat");
const leadsRoute = require("./routes/leads");

const app = express();

app.use(express.json({ limit: "100kb" }));

// Default ALLOWED_ORIGINS="*" reflects any request origin (fine for local
// testing, not for production — see server/.env.example). If the list ends
// up empty (e.g. misconfigured to a blank string), fail closed rather than
// silently allowing nothing to embed the widget.
const corsOptions = {
  origin: config.allowedOrigins.includes("*")
    ? true
    : config.allowedOrigins.length > 0
      ? config.allowedOrigins
      : false,
};
app.use(cors(corsOptions));

app.get("/health", (req, res) => {
  res.json({ ok: true, provider: config.llm.provider, model: config.llm.model });
});

// /api/chat triggers a paid/third-party LLM call on every request, so it's
// throttled per-IP to guard against runaway usage or abuse.
const chatLimiter = rateLimit({
  windowMs: 60_000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Please wait a moment." },
});

app.use("/api/chat", chatLimiter, chatRoute);
app.use("/api/admin/leads", leadsRoute);

// Serve the embeddable widget files (embed.js, widget.css) directly from
// this server so a site only needs one <script src=".../widget/embed.js">.
// Prefer the obfuscated production bundle when it has been built.
app.use("/widget", express.static(path.join(__dirname, "..", "..", "widget", "dist")));
app.use("/widget", express.static(path.join(__dirname, "..", "..", "widget")));

// Local test/demo page (server/public/index.html) — lets you try the widget
// at http://localhost:PORT/ without needing a separate website. Not part of
// the production embed flow (real sites embed the widget on their own pages).
app.use(express.static(path.join(__dirname, "..", "public")));

function startServer(port) {
  const server = app.listen(port, () => {
    console.log(`VidyaVision chatbot server listening on http://localhost:${port}`);
    console.log(`LLM provider: ${config.llm.provider}  model: ${config.llm.model}`);
    if (!config.llm.apiKey) {
      console.warn("WARNING: LLM_API_KEY is not set — the app is running in local demo mode without a live LLM.");
    }
    if (!config.adminToken) {
      console.warn("WARNING: ADMIN_TOKEN is not set — the leads dashboard is disabled until you set one.");
    }
  });

  server.on("error", (error) => {
    if (error.code === "EADDRINUSE") {
      const nextPort = port + 1;
      console.warn(`Port ${port} is busy. Retrying on ${nextPort}...`);
      startServer(nextPort);
      return;
    }
    throw error;
  });
}

startServer(config.port);
