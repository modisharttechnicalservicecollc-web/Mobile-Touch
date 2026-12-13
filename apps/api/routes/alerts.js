const express = require("express");
const router = express.Router();
const supabaseAdmin = require("../supabase");
const { authenticate } = require("../middleware/authMiddleware");
const { sendSuccess, sendError } = require("../utils/apiResponse");
const { getBusinessDayBounds, formatDateInTimeZone, getBusinessTimeZone } = require("../utils/businessTime");
const { shiftDate } = require("../utils/dashboardMetrics");
const { computeAlertsSummary } = require("../utils/alertsSummary");
const { classifyStockStatus } = require("../utils/stockStatus");

async function fetchEarlierUnclosedDaysCount(branchId, todayDate, timeZone) {
  const lookbackStartDate = shiftDate(todayDate, -30);
  const lookbackStartIso = getBusinessDayBounds(lookbackStartDate).fromIso;
  const todayFromIso = getBusinessDayBounds(todayDate).fromIso;

  const [salesRes, closingsRes] = await Promise.all([
    (() => {
      let q = supabaseAdmin
        .from("sales")
        .select("branch_id, invoice_date")
        .eq("status", "completed")
        .gte("invoice_date", lookbackStartIso)
        .lt("invoice_date", todayFromIso)
        .limit(1000);
      if (branchId) q = q.eq("branch_id", branchId);
      return q;
    })(),
    (() => {
      let q = supabaseAdmin
        .from("cash_closings")
        .select("branch_id, closing_date")
        .gte("closing_date", lookbackStartDate)
        .lt("closing_date", todayDate)
        .limit(1000);
      if (branchId) q = q.eq("branch_id", branchId);
      return q;
    })(),
  ]);

  if (salesRes.error) throw salesRes.error;
  if (closingsRes.error) throw closingsRes.error;

  const closedSet = new Set(
    (closingsRes.data || []).map((c) => `${c.branch_id}:${c.closing_date}`)
  );
  const unclosedSet = new Set();

  for (const s of salesRes.data || []) {
    if (!s.invoice_date || !s.branch_id) continue;
    const bizDate = formatDateInTimeZone(new Date(s.invoice_date), timeZone);
    if (bizDate < todayDate && !closedSet.has(`${s.branch_id}:${bizDate}`)) {
      unclosedSet.add(`${s.branch_id}:${bizDate}`);
    }
  }

  return unclosedSet.size;
}

router.get("/", authenticate({ roles: ["owner", "admin", "staff"] }), async (req, res) => {
  try {
    const profile = req.profile;
    if (profile.role === "staff") {
      return sendSuccess(res, {
        message: "Alerts loaded.",
        data: computeAlertsSummary({ role: "staff" }),
      });
    }

    if (profile.role !== "owner" && !profile.branch_id) {
      return sendError(res, { status: 403, message: "No branch assigned to this account." });
    }

    const requestedBranchId =
      profile.role === "owner" && typeof req.query.branch_id === "string" && req.query.branch_id.trim()
        ? req.query.branch_id.trim()
        : null;
    const branchFilter = profile.role === "owner" ? requestedBranchId : profile.branch_id;

    const todayBounds = getBusinessDayBounds();
    const tz = getBusinessTimeZone();
    const sevenDaysAgoIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

    const [stockRes, transfersRes, unclosedCashDaysCount, resetRes] = await Promise.all([
      (() => {
        let q = supabaseAdmin
          .from("branch_stock")
          .select("quantity, low_stock_level, products(is_active), branches(is_active)");
        if (branchFilter) q = q.eq("branch_id", branchFilter);
        return q;
      })(),
      (() => {
        let q = supabaseAdmin
          .from("stock_transfers")
          .select("id", { count: "exact", head: true })
          .eq("status", "pending");
        if (branchFilter) q = q.eq("to_branch_id", branchFilter);
        return q;
      })(),
      fetchEarlierUnclosedDaysCount(branchFilter, todayBounds.date, tz),
      profile.role === "owner"
        ? supabaseAdmin
            .from("password_reset_requests")
            .select("id", { count: "exact", head: true })
            .eq("status", "pending")
            .gte("requested_at", sevenDaysAgoIso)
        : Promise.resolve({ count: 0, error: null }),
    ]);

    if (stockRes.error) throw stockRes.error;
    if (transfersRes.error) throw transfersRes.error;

    let outOfStockCount = 0;
    let lowStockCount = 0;
    for (const row of stockRes.data || []) {
      if (row.products?.is_active === false || row.branches?.is_active === false) continue;
      const status = classifyStockStatus(row.quantity, row.low_stock_level);
      if (status === "out_of_stock") {
        outOfStockCount += 1;
      } else if (status === "low_stock") {
        lowStockCount += 1;
      }
    }

    const summary = computeAlertsSummary({
      role: profile.role,
      lowStockCount,
      outOfStockCount,
      unclosedCashDaysCount,
      pendingTransfersCount: transfersRes.count || 0,
      passwordResetRequestsCount: resetRes.error ? 0 : resetRes.count || 0,
    });

    return sendSuccess(res, { message: "Alerts loaded.", data: summary });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to load alerts.",
      logLabel: "Alerts GET error:",
      error,
    });
  }
});

module.exports = router;
