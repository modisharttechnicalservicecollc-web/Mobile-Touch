const express = require("express");
const router = express.Router();
const supabaseAdmin = require("../supabase");
const { authenticate } = require("../middleware/authMiddleware");
const { sendSuccess, sendError } = require("../utils/apiResponse");
const { getBusinessDayBounds, getBusinessTimeZone } = require("../utils/businessTime");
const { computeBusinessReport } = require("../utils/businessReports");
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

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

router.get("/overview", authenticate({ roles: ["owner", "admin"] }), async (req, res) => {
  try {
    const profile = req.profile;
    if (profile.role !== "owner" && !profile.branch_id) {
      return sendError(res, { status: 403, message: "No branch assigned to this account." });
    }

    const todayBounds = getBusinessDayBounds();
    if (String(req.query.tab || "").toLowerCase() === "profit" && profile.role !== "owner") {
      return sendError(res, {
        status: 403,
        message: "Only the owner can access profit reports.",
      });
    }

    const fromDate = DATE_RE.test(String(req.query.from || ""))
      ? String(req.query.from)
      : todayBounds.date;
    const toDate = DATE_RE.test(String(req.query.to || ""))
      ? String(req.query.to)
      : todayBounds.date;

    if (fromDate > toDate) {
      return sendError(res, { status: 400, message: "Start date cannot be after end date." });
    }

    const requestedBranchId =
      profile.role === "owner" && typeof req.query.branch_id === "string" && req.query.branch_id.trim()
        ? req.query.branch_id.trim()
        : null;
    const branchFilter = profile.role === "owner" ? requestedBranchId : profile.branch_id;

    const fromIso = getBusinessDayBounds(fromDate).fromIso;
    const toIso = getBusinessDayBounds(toDate).toIso;

    const [salesRes, expensesRes, expenseCategoriesRes, productCategoriesRes, purchasesRes, branchesRes] = await Promise.all([
      (() => {
        let q = supabaseAdmin
          .from("sales")
          .select(
            "id, branch_id, subtotal, discount_amount, gst_enabled, gst_rate, gst_amount, grand_total, status, invoice_date, sale_items(product_id, quantity, selling_price, gst_rate, taxable_amount, gst_amount, line_total, products(product_name, product_code, brand, category_id))"
          )
          .eq("status", "completed")
          .gte("invoice_date", fromIso)
          .lt("invoice_date", toIso)
          .order("invoice_date", { ascending: true })
          .limit(2000);
        if (branchFilter) q = q.eq("branch_id", branchFilter);
        return q;
      })(),
      (() => {
        let q = supabaseAdmin
          .from("expenses")
          .select("id, branch_id, category_id, amount, expense_date")
          .gte("expense_date", fromDate)
          .lte("expense_date", toDate)
          .limit(2000);
        if (branchFilter) q = q.eq("branch_id", branchFilter);
        return q;
      })(),
      supabaseAdmin
        .from("expense_categories")
        .select("id, category_name"),
      supabaseAdmin
        .from("categories")
        .select("id, category_name"),
      profile.role === "owner"
        ? supabaseAdmin
            .from("purchases")
            .select("branch_id, purchase_date, created_at, purchase_items(product_id, purchase_price)")
            .order("purchase_date", { ascending: false })
            .order("created_at", { ascending: false })
            .limit(1000)
        : Promise.resolve({ data: [], error: null }),
      supabaseAdmin
        .from("branches")
        .select("id, branch_code, branch_name")
        .eq("is_active", true)
        .order("branch_code"),
    ]);

    const failed = [
      salesRes.error,
      expensesRes.error,
      expenseCategoriesRes.error,
      productCategoriesRes.error,
      purchasesRes.error,
      branchesRes.error,
    ].find(Boolean);
    if (failed) throw failed;

    const productCategoryMap = new Map(
      (productCategoriesRes.data || []).map((c) => [c.id, c.category_name])
    );

    const expenseCategoryNameMap = new Map(
      (expenseCategoriesRes.data || []).map((c) => [c.id, c.category_name])
    );
    const enrichedExpenses = (expensesRes.data || []).map((exp) => ({
      ...exp,
      category_name:
        expenseCategoryNameMap.get(exp.category_id) ||
        exp.expense_categories?.category_name ||
        exp.category_name ||
        "Uncategorized",
    }));

    const costByProductBranch = new Map();
    for (const purchase of purchasesRes.data || []) {
      const pBranch = purchase.branch_id || "";
      for (const item of purchase.purchase_items || []) {
        const priceNum = Number(item.purchase_price);
        if (!item.product_id || item.purchase_price === null || item.purchase_price === undefined || !Number.isFinite(priceNum) || priceNum <= 0) {
          continue;
        }
        const branchKey = `${pBranch}:${item.product_id}`;
        if (pBranch && !costByProductBranch.has(branchKey)) {
          costByProductBranch.set(branchKey, priceNum);
        }
        const fallbackKey = `*:${item.product_id}`;
        if (!costByProductBranch.has(fallbackKey)) {
          costByProductBranch.set(fallbackKey, priceNum);
        }
      }
    }

    const report = computeBusinessReport({
      salesRows: salesRes.data || [],
      expenseRows: enrichedExpenses,
      costByProductBranch,
      productCategoryMap,
      timeZone: getBusinessTimeZone(),
    });

    const isOwner = profile.role === "owner";
    const safeReport = isOwner
      ? report
      : {
          summary: {
            totalSales: report.summary.totalSales,
            totalBills: report.summary.totalBills,
            totalExpenses: report.summary.totalExpenses,
          },
          dailySeries: report.dailySeries.map(({ date, label, sales, bills, expenses }) => ({
            date,
            label,
            sales,
            bills,
            expenses,
          })),
          expensesByCategory: report.expensesByCategory,
          topProducts: report.topProducts,
          topCategories: report.topCategories,
          topBrands: report.topBrands,
        };

    return sendSuccess(res, {
      message: "Business report loaded.",
      data: {
        from: fromDate,
        to: toDate,
        ...safeReport,
        branches: isOwner ? branchesRes.data || [] : [],
      },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to load business report.",
      logLabel: "Reports overview GET error:",
      error,
    });
  }
});

router.get("/profit", authenticate({ roles: ["owner"] }), async (req, res) => {
  return sendSuccess(res, { message: "Profit report access granted.", data: { allowed: true } });
});

module.exports = router;
