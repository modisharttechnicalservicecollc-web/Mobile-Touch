const express = require("express");
const router = express.Router();
const supabaseAdmin = require("../supabase");
const { getNativePool } = require("../nativeSessions");
const { authenticate } = require("../middleware/authMiddleware");
const { sendSuccess, sendError } = require("../utils/apiResponse");
const { getBusinessDayBounds } = require("../utils/businessTime");

function isTimestamp(value) {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

async function loadTodaySales(from, to, branchId) {
  const pageSize = 1000;
  let offset = 0;
  let total = 0;
  let count = 0;

  while (true) {
    let query = supabaseAdmin
      .from("sales")
      .select("grand_total")
      .eq("status", "completed")
      .gte("invoice_date", from)
      .lt("invoice_date", to)
      .order("invoice_date", { ascending: true })
      .range(offset, offset + pageSize - 1);

    if (branchId) query = query.eq("branch_id", branchId);

    const { data, error } = await query;
    if (error) throw error;

    const rows = data || [];
    total += rows.reduce((sum, sale) => sum + Number(sale.grand_total || 0), 0);
    count += rows.length;
    if (rows.length < pageSize) break;
    offset += pageSize;
  }

  return { total, count };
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
              s.grand_total, s.status, s.invoice_date,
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

  return {
    success: true,
    todaySales: Number(todayResult.rows[0]?.total || 0),
    todayBills: Number(todayResult.rows[0]?.count || 0),
    products: Number(productsResult.rows[0]?.count || 0),
    customers: Number(customersResult.rows[0]?.count || 0),
    recentSales: recentResult.rows,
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

    const branchFilter = profile.role === "owner" ? null : profile.branch_id;
    const [today, recentResult, productsResult, customersResult, lowStockResult] = await Promise.all([
      loadTodaySales(from, to, branchFilter),
      (() => {
        let query = supabaseAdmin
          .from("sales")
          .select("id, invoice_number, customer_name, customer_mobile, grand_total, status, invoice_date, sale_items(quantity, products(product_name))")
          .order("invoice_date", { ascending: false })
          .limit(5);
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
    ]);

    const failed = [recentResult.error, productsResult.error, customersResult.error, lowStockResult.error].find(Boolean);
    if (failed) throw failed;

    const allLowStock = (lowStockResult.data || [])
      .filter((row) =>
        row.products?.is_active !== false &&
        row.branches?.is_active !== false &&
        Number(row.quantity ?? 0) <= Number(row.low_stock_level ?? 1)
      )
      .map((row) => ({
        branch_id: row.branch_id,
        branch_code: row.branches?.branch_code || "",
        branch_name: row.branches?.branch_name || "",
        product_id: row.product_id,
        product_code: row.products?.product_code || "",
        product_name: row.products?.product_name || "Product",
        quantity: Number(row.quantity ?? 0),
        low_stock_level: Number(row.low_stock_level ?? 1),
      }));

    const outOfStockItems = allLowStock.filter((item) => item.quantity <= 0);
    const lowStockOnlyItems = allLowStock.filter((item) => item.quantity > 0);

    return sendSuccess(res, {
      message: "Dashboard loaded.",
      data: {
        todaySales: today.total,
        todayBills: today.count,
        products: productsResult.count || 0,
        customers: customersResult.count || 0,
        recentSales: recentResult.data || [],
        outOfStockCount: outOfStockItems.length,
        lowStockCount: lowStockOnlyItems.length,
        lowStockItems: allLowStock.slice(0, 10),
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
