const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const http = require("node:http");
const path = require("node:path");

const {
  calcPctChange,
  computePaymentSplit,
  computeGrossProfit,
  buildSalesChartSeries,
  buildKpiSparklines,
  buildTopSellingProducts,
  buildSalesVsProfitSeries,
} = require("../utils/dashboardMetrics");
const { sanitizeSearchQuery } = require("../routes/search");

const BRANCH_A = "11111111-1111-4111-8111-111111111111";
const BRANCH_B = "22222222-2222-4222-8222-222222222222";

test("dashboardMetrics: calcPctChange handles zero baseline (returns null for New) and positive/negative changes", () => {
  assert.equal(calcPctChange(0, 0), 0);
  assert.equal(calcPctChange(500, 0), null);
  assert.equal(calcPctChange(150, 100), 50);
  assert.equal(calcPctChange(75, 100), -25);
});

test("dashboardMetrics: computePaymentSplit and computeGrossProfit apply proportional discount and exclude unknown-cost/cancelled bills", () => {
  const sales = [
    {
      branch_id: BRANCH_A,
      status: "completed",
      payment_method: "cash",
      subtotal: 1000,
      discount_amount: 100,
      grand_total: 900,
      sale_items: [{ product_id: "p1", quantity: 2, selling_price: 500, line_total: 1000 }],
    },
    {
      branch_id: BRANCH_A,
      status: "completed",
      payment_method: "upi",
      subtotal: 600,
      discount_amount: 0,
      grand_total: 600,
      sale_items: [{ product_id: "p2", quantity: 1, selling_price: 600, line_total: 600 }],
    },
    {
      branch_id: BRANCH_A,
      status: "completed",
      payment_method: "cash",
      subtotal: 900,
      discount_amount: 0,
      grand_total: 900,
      sale_items: [{ product_id: "p-unknown", quantity: 1, selling_price: 900, line_total: 900 }],
    },
    {
      branch_id: BRANCH_A,
      status: "cancelled",
      payment_method: "cash",
      subtotal: 500,
      discount_amount: 0,
      grand_total: 500,
      sale_items: [{ product_id: "p1", quantity: 1, selling_price: 500, line_total: 500 }],
    },
  ];

  const split = computePaymentSplit(sales);
  assert.equal(split.cash, 1800);
  assert.equal(split.upi, 600);
  assert.equal(split.card, 0);
  assert.equal(split.other, 0);

  const costs = new Map([
    [`${BRANCH_A}:p1`, 350],
    [`${BRANCH_A}:p2`, 400],
  ]);
  const profitResult = computeGrossProfit(sales, costs);
  // Bill 1: netLine = 1000 * (900/1000) = 900; cost = 2*350 = 700 -> profit 200
  // Bill 2: netLine = 600; cost = 400 -> profit 200
  // Bill 3: p-unknown excluded (1 item)
  assert.equal(profitResult.profit, 400);
  assert.equal(profitResult.excludedItemCount, 1);
});

test("dashboardMetrics: buildSalesChartSeries buckets daily, weekly, monthly in IST", () => {
  const sales = [
    {
      status: "completed",
      grand_total: 1200,
      // 2026-12-11 00:30 IST
      invoice_date: "2026-12-10T19:00:00.000Z",
    },
  ];

  const chart = buildSalesChartSeries(sales, "2026-12-11", "Asia/Kolkata");
  assert.equal(chart.daily.length, 14);
  assert.equal(chart.weekly.length, 8);
  assert.equal(chart.monthly.length, 6);
  assert.equal(chart.daily[chart.daily.length - 1].sales, 1200);
  assert.equal(chart.weekly[chart.weekly.length - 1].sales, 1200);
  assert.equal(chart.monthly[chart.monthly.length - 1].sales, 1200);
});

test("dashboardMetrics: buildTopSellingProducts returns top 5 by quantity for today and week, excluding cancelled", () => {
  const sales = [
    // Today (2026-12-11 IST)
    {
      status: "completed",
      invoice_date: "2026-12-11T06:00:00.000Z",
      sale_items: [
        { product_id: "p1", quantity: 3, selling_price: 1000, line_total: 3000, products: { product_code: "C1", product_name: "Case" } },
        { product_id: "p2", quantity: 1, selling_price: 50000, line_total: 50000, products: { product_code: "P2", product_name: "Phone" } },
      ],
    },
    // Earlier this week (2026-12-08 IST)
    {
      status: "completed",
      invoice_date: "2026-12-08T08:00:00.000Z",
      sale_items: [
        { product_id: "p2", quantity: 4, selling_price: 50000, line_total: 200000, products: { product_code: "P2", product_name: "Phone" } },
        { product_id: "p3", quantity: 2, selling_price: 500, line_total: 1000, products: { product_code: "C3", product_name: "Cable" } },
        { product_id: "p4", quantity: 2, selling_price: 800, line_total: 1600, products: { product_code: "C4", product_name: "Charger" } },
        { product_id: "p5", quantity: 1, selling_price: 300, line_total: 300, products: { product_code: "C5", product_name: "Glass" } },
        { product_id: "p6", quantity: 1, selling_price: 200, line_total: 200, products: { product_code: "C6", product_name: "Pin" } },
      ],
    },
    // Cancelled today (must be excluded)
    {
      status: "cancelled",
      invoice_date: "2026-12-11T09:00:00.000Z",
      sale_items: [
        { product_id: "p1", quantity: 99, selling_price: 1000, line_total: 99000, products: { product_code: "C1", product_name: "Case" } },
      ],
    },
  ];

  const top = buildTopSellingProducts(sales, "2026-12-11", "Asia/Kolkata");
  assert.equal(top.today.length, 2);
  assert.equal(top.today[0].product_code, "C1");
  assert.equal(top.today[0].quantity, 3);
  assert.equal(top.today[0].amount, 3000);

  assert.equal(top.week.length, 5);
  assert.equal(top.week[0].product_code, "P2");
  assert.equal(top.week[0].quantity, 5);
  assert.equal(top.week[0].amount, 250000);
  assert.equal(top.week[1].product_code, "C1");
  assert.equal(top.week[1].quantity, 3);
});

test("dashboardMetrics: buildSalesVsProfitSeries & buildKpiSparklines apply cost-price rule in BUSINESS_TIMEZONE", () => {
  const costs = new Map([
    [`${BRANCH_A}:p1`, 600],
  ]);
  const sales = [
    {
      branch_id: BRANCH_A,
      status: "completed",
      payment_method: "cash",
      subtotal: 1000,
      discount_amount: 100,
      grand_total: 900,
      // 2026-12-11 00:30 IST -> Dec 2026 in IST
      invoice_date: "2026-12-10T19:00:00.000Z",
      sale_items: [{ product_id: "p1", quantity: 1, selling_price: 1000, line_total: 1000 }],
    },
    {
      branch_id: BRANCH_A,
      status: "completed",
      payment_method: "upi",
      subtotal: 500,
      discount_amount: 0,
      grand_total: 500,
      // Unknown cost item -> excluded from profit, included in sales
      invoice_date: "2026-12-11T05:00:00.000Z",
      sale_items: [{ product_id: "p-unknown", quantity: 1, selling_price: 500, line_total: 500 }],
    },
  ];

  const series = buildSalesVsProfitSeries(sales, "2026-12-11", costs, "Asia/Kolkata");
  assert.equal(series.length, 6);
  const currentMonth = series[series.length - 1];
  assert.equal(currentMonth.key, "2026-12");
  assert.equal(currentMonth.sales, 1400);
  assert.equal(currentMonth.profit, 300); // 900 - 600
  assert.equal(currentMonth.excludedItemCount, 1);

  const ownerSpark = buildKpiSparklines(sales, "2026-12-11", costs, true, "Asia/Kolkata");
  assert.equal(ownerSpark.sales.length, 7);
  assert.equal(ownerSpark.sales[6], 1400);
  assert.equal(ownerSpark.bills[6], 2);
  assert.equal(ownerSpark.cash[6], 900);
  assert.equal(ownerSpark.profit[6], 300);

  const adminSpark = buildKpiSparklines(sales, "2026-12-11", costs, false, "Asia/Kolkata");
  assert.equal(adminSpark.profit, null);
});

test("sanitizeSearchQuery strips PostgREST filter metacharacters", () => {
  assert.equal(sanitizeSearchQuery("a,b"), "a b");
  assert.equal(sanitizeSearchQuery("x)or("), "x or");
  assert.equal(sanitizeSearchQuery("%"), "");
  assert.equal(sanitizeSearchQuery("  '\"*\\hello  "), "hello");
});

test("GET /api/branding returns only shop_name, logo_url, theme_color; GET /api/search sanitizes, scopes, and rate-limits", async () => {
  const supabasePath = path.resolve(__dirname, "../supabase.js");
  const nativeSessionsPath = path.resolve(__dirname, "../nativeSessions.js");
  const recordedFilters = [];

  const mockSupabase = {
    auth: {
      async getUser(token) {
        if (token === "good-token") {
          return { data: { user: { id: "staff-1", email: "s@shop.local" } }, error: null };
        }
        return { data: { user: null }, error: new Error("invalid") };
      },
    },
    from(table) {
      const chain = {
        select() { return chain; },
        eq(col, val) {
          recordedFilters.push({ table, col, val });
          return chain;
        },
        or() { return chain; },
        order() { return chain; },
        limit() { return chain; },
        then(resolve, reject) {
          if (table === "branches") {
            return Promise.resolve({
              data: [
                {
                  branch_name: "MOBILE TOUCH -1",
                  invoice_shop_name: "Galaxy Mobile",
                  logo_url: null,
                  address: "123 Secret St",
                  phone: "9999999999",
                  gst_number: "27AAAAA0000A1Z5",
                  invoice_settings: { theme_color: "#1e40af" },
                },
              ],
              error: null,
            }).then(resolve, reject);
          }
          if (table === "sales") {
            return Promise.resolve({
              data: [{ id: "s1", invoice_number: "MT-0001", branch_id: BRANCH_A, grand_total: 500 }],
              error: null,
            }).then(resolve, reject);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve, reject);
        },
        async single() {
          return { data: { id: "staff-1", role: "staff", branch_id: BRANCH_A, is_active: true }, error: null };
        },
        async maybeSingle() {
          return { data: { id: "staff-1", role: "staff", branch_id: BRANCH_A, is_active: true }, error: null };
        },
      };
      return chain;
    },
  };

  require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: mockSupabase };
  require.cache[nativeSessionsPath] = {
    id: nativeSessionsPath,
    filename: nativeSessionsPath,
    loaded: true,
    exports: { getNativePool() { throw new Error("Not used"); }, async getNativeSession() { return null; } },
  };

  for (const rel of ["../middleware/authMiddleware", "../routes/branding", "../routes/search"]) {
    delete require.cache[require.resolve(rel)];
  }

  const searchRouter = require("../routes/search");
  searchRouter.searchHits.clear();

  const app = express();
  app.use("/api/branding", require("../routes/branding"));
  app.use("/api/search", searchRouter);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const brandRes = await fetch(`http://127.0.0.1:${port}/api/branding`);
    const brandJson = await brandRes.json();
    assert.equal(brandRes.status, 200);
    assert.deepEqual(Object.keys(brandJson.data).sort(), ["instagram_url", "logo_url", "shop_name", "theme_color"]);
    assert.equal(brandJson.data.shop_name, "Galaxy Mobile");
    assert.equal(brandJson.data.theme_color, "#1e40af");

    // '%' sanitizes to empty (< 2 chars) -> returns empty lists without DB query
    const pctRes = await fetch(
      `http://127.0.0.1:${port}/api/search?q=${encodeURIComponent("%")}`,
      { headers: { Authorization: "Bearer good-token" } }
    );
    const pctJson = await pctRes.json();
    assert.equal(pctRes.status, 200);
    assert.deepEqual(pctJson.data.invoices, []);

    // 'a,b' and 'x)or(' are sanitized and branch-scoped to BRANCH_A
    const searchRes = await fetch(
      `http://127.0.0.1:${port}/api/search?q=${encodeURIComponent("a,b")}&branch_id=${BRANCH_B}`,
      { headers: { Authorization: "Bearer good-token" } }
    );
    const searchJson = await searchRes.json();
    assert.equal(searchRes.status, 200);
    assert.equal(searchJson.data.invoices.length, 1);
    assert.ok(recordedFilters.some((f) => f.table === "sales" && f.col === "branch_id" && f.val === BRANCH_A));
    assert.ok(!recordedFilters.some((f) => f.table === "sales" && f.col === "branch_id" && f.val === BRANCH_B));

    // > 50 chars rejected with 400
    const longRes = await fetch(
      `http://127.0.0.1:${port}/api/search?q=${"a".repeat(51)}`,
      { headers: { Authorization: "Bearer good-token" } }
    );
    assert.equal(longRes.status, 400);

    // Rate limit: 61st request returns 429
    searchRouter.searchHits.set("staff-1", { count: 60, resetAt: Date.now() + 60000 });
    const rateRes = await fetch(
      `http://127.0.0.1:${port}/api/search?q=MT`,
      { headers: { Authorization: "Bearer good-token" } }
    );
    assert.equal(rateRes.status, 429);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
