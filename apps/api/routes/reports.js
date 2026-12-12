const express = require("express");
const router = express.Router();
const { authenticate } = require("../middleware/authMiddleware");
const { sendSuccess, sendError } = require("../utils/apiResponse");
const {
  constantTimeEqual,
  buildYesterdaySummaryData,
  renderDailySummaryHtml,
  sendSummaryEmail,
} = require("../utils/dailySummary");

// Scheduled endpoint protected by CRON_SECRET header (constant-time compare)
router.post("/daily-summary", async (req, res) => {
  try {
    const expectedSecret = process.env.CRON_SECRET || "";
    const providedHeader = req.header("x-cron-secret") || "";

    if (!expectedSecret || !constantTimeEqual(providedHeader, expectedSecret)) {
      return sendError(res, {
        status: 401,
        message: "Unauthorized summary trigger.",
      });
    }

    const summary = await buildYesterdaySummaryData();
    const html = renderDailySummaryHtml(summary, { isTest: false });
    const result = await sendSummaryEmail({
      subject: `Mobile Touch Daily Summary — ${summary.date}`,
      html,
    });

    return sendSuccess(res, {
      message: "Daily summary email sent.",
      data: {
        date: summary.date,
        branches_count: summary.branches.length,
        provider: result.provider,
      },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to send daily summary email.",
      logLabel: "Daily summary POST error:",
      error,
    });
  }
});

// Owner-only "Send test summary" button endpoint
router.post("/daily-summary/test", authenticate({ roles: ["owner"] }), async (req, res) => {
  try {
    const summary = await buildYesterdaySummaryData();
    const html = renderDailySummaryHtml(summary, { isTest: true });
    const result = await sendSummaryEmail({
      subject: `[TEST] Mobile Touch Daily Summary — ${summary.date}`,
      html,
    });

    return sendSuccess(res, {
      message: `Test summary email sent for ${summary.date}.`,
      data: {
        date: summary.date,
        branches_count: summary.branches.length,
        provider: result.provider,
      },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message:
        error instanceof Error && /Email configuration incomplete/i.test(error.message)
          ? error.message
          : "Unable to send test summary email.",
      logLabel: "Daily summary test POST error:",
      error,
    });
  }
});

module.exports = router;
