const express = require("express");
const config = require("../config");
const { listLeads, leadsToCsv } = require("../leadsStore");

const router = express.Router();

function requireAdminToken(req, res, next) {
  if (!config.adminToken) {
    return res.status(503).json({
      error: "Admin access is not configured. Set ADMIN_TOKEN in server/.env.",
    });
  }
  // Header-only: query-string tokens end up in server access logs, browser
  // history, and Referer headers, so they're not accepted here.
  const token = req.headers["x-admin-token"];
  if (!token || token !== config.adminToken) {
    return res.status(401).json({ error: "Invalid or missing admin token." });
  }
  next();
}

// GET /api/admin/leads  (header: X-Admin-Token: ...)  -> JSON list
router.get("/", requireAdminToken, async (req, res) => {
  try {
    res.json({ leads: await listLeads() });
  } catch (err) {
    console.error("[leads] error:", err.message);
    res.status(500).json({ error: "Failed to load leads." });
  }
});

// GET /api/admin/leads/csv  (header: X-Admin-Token: ...)  -> CSV download
router.get("/csv", requireAdminToken, async (req, res) => {
  try {
    const csv = leadsToCsv(await listLeads());
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", 'attachment; filename="vidyavision-leads.csv"');
    res.send(csv);
  } catch (err) {
    console.error("[leads] error:", err.message);
    res.status(500).json({ error: "Failed to export leads." });
  }
});

module.exports = router;
