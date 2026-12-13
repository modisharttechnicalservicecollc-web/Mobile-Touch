const express = require("express");
const router = express.Router();
const supabaseAdmin = require("../supabase");
const { getNativePool } = require("../nativeSessions");
const { authenticate } = require("../middleware/authMiddleware");
const { sendSuccess, sendError } = require("../utils/apiResponse");
const {
  formatDateInTimeZone,
  getBusinessDayBounds,
  getBusinessTimeZone,
} = require("../utils/businessTime");
const { classifyStockStatus, effectiveLowStockLevel } = require("../utils/stockStatus");
const {
  round2,
  calcPctChange,
  shiftDate,
  computePaymentSplit,
  computeGrossProfit,
  buildSalesChartSeries,
  buildKpiSparklines,
  buildTopSellingProducts,
  buildSalesVsProfitSeries,
} = require("../utils/dashboardMetrics");

function isTimestamp(value) {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

async function fetchPagedSales(fromIso, toIso, branchId, selectColumns) {
  const pageSize = 1000;
  let offset = 0;
  const rows = [];

  while (true) {
    let query = supabaseAdmin
      .from("sales")
      .select(selectColumns)
      .eq("status", "completed")
      .gte("invoice_date", fromIso)
      .lt("invoice_date", toIso)
      .order("invoice_date", { ascending: true })
      .range(offset, offset + pageSize - 1);

    if (branchId) query = query.eq("branch_id", branchId);

    const { data, error } = await query;
    if (error) throw error;

    const batch = data || [];
    rows.push(...batch);
    if (batch.length < pageSize) break;
    offset += pageSize;
  }

  return rows;
}

async function loadNativeDashboard(profile, from, to) {
  if (profile.role !== "owner" && !profile.branch_id) {
    return { error: "No branch is assigned to this account." };
  }

  const branchFilter = profile.role === "owner" ? null : profile.branch_id;
  const db = getNativePool();
  const [todayResult, recentResult, productsResult, customersResult] = await Promise.all([
    db.query(
      `SELECT COALESCE(SUM(grand_total), 0) AS total, COUNT(*)::int AS count
         FROM sales
        WHERE status = 'completed'
          AND invoice_date >= $1
          AND invoice_date < $2
          AND ($3::uuid IS NULL OR branch_id = $3)`,
      [from, to, branchFilter]
    ),
    db.query(
      `SELECT s.id, s.invoice_number, s.customer_name, s.customer_mobile,
              s.grand_total, s.status, s.invoice_date, s.payment_method,
              COALESCE(
                json_agg(json_build_object(
                  'quantity', si.quantity,
                  'products', json_build_object('product_name', p.product_name)
                )) FILTER (WHERE si.id IS NOT NULL),
                '[]'::json
              ) AS sale_items
         FROM sales s
         LEFT JOIN sale_items si ON si.sale_id = s.id
         LEFT JOIN products p ON p.id = si.product_id
        WHERE ($1::uuid IS NULL OR s.branch_id = $1)
        GROUP BY s.id
        ORDER BY s.invoice_date DESC
        LIMIT 5`,
      [branchFilter]
    ),
    db.query("SELECT COUNT(*)::int AS count FROM products WHERE is_active = true"),
    db.query("SELECT COUNT(*)::int AS count FROM customers WHERE is_active = true"),
  ]);

  const todaySales = Number(todayResult.rows[0]?.total || 0);
  const todayBills = Number(todayResult.rows[0]?.count || 0);

  return {
    success: true,
    todaySales,
    todayBills,
    todayCashCollected: 0,
    todayGrossProfit: profile.role === "owner" ? 0 : null,
    excludedProfitItemCount: 0,
    yesterdayComparison: { salesPct: 0, billsPct: 0, cashPct: 0, profitPct: profile.role === "owner" ? 0 : null },
    paymentSplit: { cash: 0, upi: 0, card: 0, other: 0 },
    kpiSparklines: { sales: [], bills: [], cash: [], profit: profile.role === "owner" ? [] : null },
    topProducts: { today: [], week: [] },
    salesVsProfit: [],
    salesChart: { daily: [], weekly: [], monthly: [] },
    branchComparison: [],
    branches: [],
    alerts: { unclosedDaysCount: 0, unclosedDays: [], latestCashVariance: null },
    products: Number(productsResult.rows[0]?.count || 0),
    customers: Number(customersResult.rows[0]?.count || 0),
    recentSales: recentResult.rows,
    outOfStockCount: 0,
    lowStockCount: 0,
    lowStockItems: [],
  };
}

router.get("/", authenticate({ roles: ["owner", "admin", "staff"], allowNative: true }), async (req, res) => {
  try {
    const defaultBounds = getBusinessDayBounds();
    const from = isTimestamp(req.query.from) ? req.query.from : defaultBounds.fromIso;
    const to = isTimestamp(req.query.to) ? req.query.to : defaultBounds.toIso;
    if (Date.parse(from) >= Date.parse(to)) {
      return sendError(res, { status: 400, message: "A valid dashboard date range is required." });
    }

    const profile = req.profile;
    if (req.authMode === "native") {
      const result = await loadNativeDashboard(profile, from, to);
      if (result.error) return sendError(res, { status: 403, message: result.error });
      const { success: _s, ...dashData } = result;
      return sendSuccess(res, { message: "Dashboard loaded.", data: dashData });
    }

    if (profile.role !== "owner" && !profile.branch_id) {
      return sendError(res, { status: 403, message: "No branch is assigned to this account." });
    }

    const requestedBranchId =
      profile.role === "owner" && typeof req.query.branch_id === "string" && req.query.branch_id.trim()
        ? req.query.branch_id.trim()
        : null;
    const branchFilter = profile.role === "owner" ? requestedBranchId : profile.branch_id;

    const todayDate = defaultBounds.date;
    const yesterdayDate = shiftDate(todayDate, -1);
    const yesterdayBounds = getBusinessDayBounds(yesterdayDate);
    const sixMonthsStart = getBusinessDayBounds(`${shiftDate(todayDate, -185)}`).fromIso;

    const [
      todaySalesRows,
      yesterdaySalesRows,
      chartSalesRows,
      recentResult,
      productsResult,
      customersResult,
      lowStockResult,
      purchaseCostResult,
      branchesResult,
      latestClosingResult,
      gstChangesTodayResult,
      pendingResetsResult,
    ] = await Promise.all([
      fetchPagedSales(
        from,
        to,
        branchFilter,
        "id, branch_id, subtotal, discount_amount, grand_total, payment_method, status, invoice_date, sale_items(product_id, quantity, selling_price, taxable_amount, line_total)"
      ),
      fetchPagedSales(
        yesterdayBounds.fromIso,
        yesterdayBounds.toIso,
        branchFilter,
        "id, branch_id, subtotal, discount_amount, grand_total, payment_method, status, sale_items(product_id, quantity, selling_price, taxable_amount, line_total)"
      ),
      fetchPagedSales(
        sixMonthsStart,
        to,
        branchFilter,
        "id, branch_id, subtotal, discount_amount, grand_total, payment_method, status, invoice_date, sale_items(product_id, quantity, selling_price, taxable_amount, line_total, products(product_code, product_name))"
      ),
      (() => {
        let query = supabaseAdmin
          .from("sales")
          .select("id, branch_id, invoice_number, customer_name, customer_mobile, payment_method, grand_total, status, invoice_date, branches(branch_code, branch_name), sale_items(quantity, products(product_name))")
          .order("invoice_date", { ascending: false })
          .limit(8);
        if (branchFilter) query = query.eq("branch_id", branchFilter);
        return query;
      })(),
      supabaseAdmin.from("products").select("id", { count: "exact", head: true }).eq("is_active", true),
      supabaseAdmin.from("customers").select("id", { count: "exact", head: true }).eq("is_active", true),
      (() => {
        let query = supabaseAdmin
          .from("branch_stock")
          .select("branch_id, product_id, quantity, low_stock_level, products(product_code, product_name, is_active), branches(branch_code, branch_name, is_active)")
          .order("quantity", { ascending: true });
        if (branchFilter) query = query.eq("branch_id", branchFilter);
        return query;
      })(),
      supabaseAdmin
        .from("purchases")
        .select("branch_id, purchase_date, created_at, purchase_items(product_id, purchase_price)")
        .order("purchase_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1000),
      (async () => {
        let br = await supabaseAdmin
          .from("branches")
          .select("id, branch_code, branch_name, monthly_sales_target")
          .eq("is_active", true)
          .order("branch_code");
        if (br.error && (br.error.code === "42703" || /monthly_sales_target/i.test(br.error.message || ""))) {
          br = await supabaseAdmin
            .from("branches")
            .select("id, branch_code, branch_name")
            .eq("is_active", true)
            .order("branch_code");
        }
        return br;
      })(),
      (() => {
        let query = supabaseAdmin
          .from("cash_closings")
          .select("branch_id, closing_date, variance")
          .order("closing_date", { ascending: false })
          .limit(5);
        if (branchFilter) query = query.eq("branch_id", branchFilter);
        return query;
      })(),
      profile.role === "owner"
        ? (async () => {
            try {
              let query = supabaseAdmin
                .from("audit_logs")
                .select("id", { count: "exact", head: true })
                .eq("action", "gst_override")
                .gte("created_at", from)
                .lte("created_at", to);
              if (branchFilter) query = query.eq("branch_id", branchFilter);
              return await query;
            } catch {
              return { count: 0, error: null };
            }
          })()
        : Promise.resolve({ count: 0, error: null }),
      profile.role === "owner"
        ? (async () => {
            try {
              const sevenDaysAgoIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
              return await supabaseAdmin
                .from("password_reset_requests")
                .select("id", { count: "exact", head: true })
                .eq("status", "pending")
                .gte("requested_at", sevenDaysAgoIso);
            } catch {
              return { count: 0, error: null };
            }
          })()
        : Promise.resolve({ count: 0, error: null }),
    ]);

    const failed = [
      recentResult.error,
      productsResult.error,
      customersResult.error,
      lowStockResult.error,
      purchaseCostResult.error,
    ].find(Boolean);
    if (failed) throw failed;

    const costByProductBranch = new Map();
    for (const purchase of purchaseCostResult.data || []) {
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

    const isOwner = profile.role === "owner";
    const todaySales = round2(
      todaySalesRows.reduce((sum, row) => sum + Number(row.grand_total || 0), 0)
    );
    const todayBills = todaySalesRows.length;
    const paymentSplit = computePaymentSplit(todaySalesRows);
    const todayCashCollected = round2(paymentSplit.cash || 0);
    const todayProfitInfo = isOwner
      ? computeGrossProfit(todaySalesRows, costByProductBranch)
      : { profit: null, excludedItemCount: 0 };

    const yesterdaySales = round2(
      yesterdaySalesRows.reduce((sum, row) => sum + Number(row.grand_total || 0), 0)
    );
    const yesterdayBills = yesterdaySalesRows.length;
    const yesterdayPaymentSplit = computePaymentSplit(yesterdaySalesRows);
    const yesterdayCashCollected = round2(yesterdayPaymentSplit.cash || 0);
    const yesterdayProfitInfo = isOwner
      ? computeGrossProfit(yesterdaySalesRows, costByProductBranch)
      : { profit: null, excludedItemCount: 0 };

    const yesterdayComparison = {
      salesPct: calcPctChange(todaySales, yesterdaySales),
      billsPct: calcPctChange(todayBills, yesterdayBills),
      cashPct: calcPctChange(todayCashCollected, yesterdayCashCollected),
      profitPct: isOwner
        ? calcPctChange(todayProfitInfo.profit, yesterdayProfitInfo.profit)
        : null,
    };

    const allLowStock = (lowStockResult.data || [])
      .filter((row) =>
        row.products?.is_active !== false &&
        row.branches?.is_active !== false &&
        classifyStockStatus(row.quantity, row.low_stock_level) !== "in_stock"
      )
      .map((row) => ({
        branch_id: row.branch_id,
        branch_code: row.branches?.branch_code || "",
        branch_name: row.branches?.branch_name || "",
        product_id: row.product_id,
        product_code: row.products?.product_code || "",
        product_name: row.products?.product_name || "Product",
        quantity: Number(row.quantity ?? 0),
        low_stock_level: effectiveLowStockLevel(row.low_stock_level),
      }));

    const outOfStockItems = allLowStock.filter((item) => item.quantity <= 0);
    const lowStockOnlyItems = allLowStock.filter((item) => item.quantity > 0);

    const activeBranches = branchesResult.data || [];
    let branchComparison = [];
    if (profile.role === "owner" && activeBranches.length > 0) {
      const allBranchTodayRows = branchFilter
        ? await fetchPagedSales(from, to, null, "id, branch_id, grand_total, payment_method, status")
        : todaySalesRows;

      branchComparison = activeBranches.map((branch) => {
        const rows = allBranchTodayRows.filter((r) => r.branch_id === branch.id);
        const sales = round2(rows.reduce((sum, r) => sum + Number(r.grand_total || 0), 0));
        const cashCollected = round2(
          rows
            .filter((r) => String(r.payment_method || "cash").toLowerCase() === "cash")
            .reduce((sum, r) => sum + Number(r.grand_total || 0), 0)
        );
        return {
          branch_id: branch.id,
          branch_code: branch.branch_code,
          branch_name: branch.branch_name,
          sales,
          bills: rows.length,
          cash_collected: cashCollected,
        };
      });
    }

    const latestNonZeroVariance = (latestClosingResult.data || []).find(
      (row) => Math.abs(Number(row.variance || 0)) > 0.009
    );

    const tz = getBusinessTimeZone();
    const currentMonthPrefix = todayDate.slice(0, 7);
    const thisMonthSales = round2(
      chartSalesRows
        .filter((row) => {
          if (String(row.status || "completed").toLowerCase() !== "completed" || !row.invoice_date) {
            return false;
          }
          const bizDate = formatDateInTimeZone(new Date(row.invoice_date), tz);
          return bizDate.slice(0, 7) === currentMonthPrefix;
        })
        .reduce((sum, row) => sum + Number(row.grand_total || 0), 0)
    );

    let monthlyTargetAmount = null;
    if (branchFilter) {
      const matched = activeBranches.find((b) => b.id === branchFilter);
      if (
        matched &&
        matched.monthly_sales_target !== null &&
        matched.monthly_sales_target !== undefined &&
        Number.isFinite(Number(matched.monthly_sales_target)) &&
        Number(matched.monthly_sales_target) > 0
      ) {
        monthlyTargetAmount = Number(matched.monthly_sales_target);
      }
    } else {
      const targets = activeBranches
        .map((b) => b.monthly_sales_target)
        .filter((v) => v !== null && v !== undefined && Number.isFinite(Number(v)) && Number(v) > 0)
        .map(Number);
      if (targets.length > 0) {
        monthlyTargetAmount = round2(targets.reduce((sum, v) => sum + v, 0));
      }
    }
    const monthlySalesTarget = {
      target: monthlyTargetAmount,
      achieved: thisMonthSales,
      pct:
        monthlyTargetAmount && monthlyTargetAmount > 0
          ? Math.min(999, Math.round((thisMonthSales / monthlyTargetAmount) * 100))
          : null,
    };

    const salesChart = buildSalesChartSeries(chartSalesRows, todayDate, tz);
    const kpiSparklines = buildKpiSparklines(chartSalesRows, todayDate, costByProductBranch, isOwner, tz);
    const topProducts = buildTopSellingProducts(chartSalesRows, todayDate, tz);
    const salesVsProfit = isOwner
      ? buildSalesVsProfitSeries(chartSalesRows, todayDate, costByProductBranch, tz)
      : [];

    return sendSuccess(res, {
      message: "Dashboard loaded.",
      data: {
        todaySales,
        todayBills,
        todayCashCollected,
        todayGrossProfit: todayProfitInfo.profit,
        excludedProfitItemCount: todayProfitInfo.excludedItemCount,
        yesterdayComparison,
        paymentSplit,
        monthlySalesTarget,
        kpiSparklines,
        topProducts,
        salesVsProfit,
        salesChart,
        branchComparison,
        branches: profile.role === "owner" ? activeBranches : [],
        alerts: {
          latestCashVariance: latestNonZeroVariance
            ? {
                closing_date: latestNonZeroVariance.closing_date,
                variance: Number(latestNonZeroVariance.variance),
              }
            : null,
        },
        products: productsResult.count || 0,
        customers: customersResult.count || 0,
        recentSales: recentResult.data || [],
        outOfStockCount: outOfStockItems.length,
        lowStockCount: lowStockOnlyItems.length,
        lowStockItems: allLowStock.slice(0, 10),
        gstChangesToday: isOwner ? Number(gstChangesTodayResult?.count ?? 0) : null,
        pendingResetRequestsCount: isOwner ? Number(pendingResetsResult?.count ?? 0) : null,
      },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to load dashboard data.",
      logLabel: "Dashboard data error:",
      error,
    });
  }
});

module.exports = router;
