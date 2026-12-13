const test = require("node:test");
const assert = require("node:assert/strict");
const sharp = require("sharp");

const { computeBusinessReport } = require("../utils/businessReports");
const { detectImageFormat, reencodeProductPhoto } = require("../utils/productPhotos");
const {
  normalizeIdentifier,
  createPasswordResetLimiter,
} = require("../routes/passwordReset");
const { createProductSchema, updateProductSchema, createPurchaseSchema } = require("../validation/schemas");
const {
  effectiveLowStockLevel,
  classifyStockStatus,
  formatStockStatusLabel,
} = require("../utils/stockStatus");

test("stockStatus classifies never-stocked, out-of-stock, low-stock, and in-stock", () => {
  assert.equal(classifyStockStatus(0, 5, false), "never_stocked");
  assert.equal(formatStockStatusLabel("never_stocked"), "Not stocked");
  assert.equal(classifyStockStatus(0, 5, true), "out_of_stock");
  assert.equal(classifyStockStatus(3, 5, true), "low_stock");
  assert.equal(classifyStockStatus(6, 5, true), "in_stock");
});

test("computeBusinessReport computes sales, bills, gross profit, and expenses by category", () => {
  const costs = new Map([["b1:p1", 600]]);
  const salesRows = [
    {
      branch_id: "b1",
      status: "completed",
      subtotal: 1000,
      discount_amount: 100,
      grand_total: 900,
      invoice_date: "2026-12-10T19:00:00.000Z", // 2026-12-11 00:30 IST
      sale_items: [
        {
          product_id: "p1",
          quantity: 1,
          selling_price: 1000,
          line_total: 1000,
          products: { product_name: "Tempered Glass", product_code: "TG-01" },
        },
      ],
    },
    {
      branch_id: "b1",
      status: "completed",
      subtotal: 500,
      discount_amount: 0,
      grand_total: 500,
      invoice_date: "2026-12-11T08:00:00.000Z",
      sale_items: [
        {
          product_id: "p-unknown",
          quantity: 2,
          selling_price: 250,
          line_total: 500,
          products: { product_name: "USB Cable", product_code: "USB-01" },
        },
      ],
    },
  ];
  const expenseRows = [
    { amount: 250, expense_categories: { category_name: "Utilities" } },
    { amount: 150, expense_categories: { category_name: "Snacks" } },
    { amount: 100, expense_categories: { category_name: "Utilities" } },
  ];

  const report = computeBusinessReport({
    salesRows,
    expenseRows,
    costByProductBranch: costs,
    timeZone: "Asia/Kolkata",
  });

  assert.equal(report.summary.totalSales, 1400);
  assert.equal(report.summary.totalBills, 2);
  assert.equal(report.summary.grossProfit, 300); // 900 - 600
  assert.equal(report.summary.excludedProfitItemCount, 1);
  assert.equal(report.summary.totalExpenses, 500);
  assert.equal(report.dailySeries.length, 1);
  assert.equal(report.dailySeries[0].date, "2026-12-11");
  assert.equal(report.expensesByCategory[0].category_name, "Utilities");
  assert.equal(report.expensesByCategory[0].amount, 350);
  assert.equal(report.expensesByCategory[0].count, 2);
  assert.equal(report.topProducts.length, 2);
  assert.equal(report.topProducts[0].product_name, "USB Cable");
  assert.equal(report.topProducts[0].quantity, 2);
  assert.equal(report.topProducts[1].product_name, "Tempered Glass");
  assert.equal(report.topProducts[1].amount, 1000);
});

test("productPhotos checks magic bytes and re-encodes valid PNG to <=400px WebP", async () => {
  const fakeText = Buffer.from("not really a jpeg image");
  assert.equal(detectImageFormat(fakeText), null);
  await assert.rejects(() => reencodeProductPhoto(fakeText), /Only JPEG, PNG, or WebP/);

  const pngBuffer = await sharp({
    create: { width: 800, height: 600, channels: 3, background: { r: 30, g: 80, b: 160 } },
  })
    .png()
    .toBuffer();

  assert.equal(detectImageFormat(pngBuffer), "png");
  const webpBuffer = await reencodeProductPhoto(pngBuffer);
  assert.equal(detectImageFormat(webpBuffer), "webp");

  const meta = await sharp(webpBuffer).metadata();
  assert.equal(meta.format, "webp");
  assert.ok((meta.width || 0) <= 400);
  assert.ok((meta.height || 0) <= 400);
});

test("createProductSchema & updateProductSchema validate compatible_models max 300 chars", () => {
  const ok = createProductSchema.safeParse({
    product_code: "COV-01",
    product_name: "Silicone Case",
    compatible_models: "iPhone 14, iPhone 15",
    selling_price: 499,
  });
  assert.equal(ok.success, true);

  const tooLong = updateProductSchema.safeParse({
    compatible_models: "x".repeat(301),
  });
  assert.equal(tooLong.success, false);
});

test("passwordReset normalizes identifiers and rate-limits 3/identifier/hr and 10/IP/hr", () => {
  assert.equal(normalizeIdentifier("  Admin@Shop.COM "), "admin@shop.com");
  assert.equal(normalizeIdentifier("+91 98765 43210"), "9876543210");
  assert.equal(normalizeIdentifier("a".repeat(101)), "");

  const limiter = createPasswordResetLimiter({ maxPerIdentifier: 3, maxPerIp: 10 });
  const run = (ip, identifier) => {
    let status = 200;
    let nextCalled = false;
    const req = { ip, body: { identifier } };
    const res = {
      status(code) {
        status = code;
        return this;
      },
      json() {
        return this;
      },
    };
    limiter(req, res, () => {
      nextCalled = true;
    });
    return { status, nextCalled };
  };

  for (let i = 0; i < 3; i += 1) {
    assert.equal(run("1.1.1.1", "9876543210").nextCalled, true);
  }
  const fourthSameId = run("1.1.1.1", "9876543210");
  assert.equal(fourthSameId.nextCalled, false);
  assert.equal(fourthSameId.status, 429);

  // Different identifiers from same IP hit IP limit at 11th request
  for (let i = 0; i < 6; i += 1) {
    assert.equal(run("2.2.2.2", `987654320${i}`).nextCalled, true);
  }
  for (let i = 0; i < 4; i += 1) {
    assert.equal(run("2.2.2.2", `999999990${i}`).nextCalled, true);
  }
  const eleventhIp = run("2.2.2.2", "9111111111");
  assert.equal(eleventhIp.nextCalled, false);
  assert.equal(eleventhIp.status, 429);
});

test("createPurchaseSchema requires purchase_price > 0 unless is_free is checked", () => {
  const base = {
    branch_id: "11111111-1111-4111-8111-111111111111",
    purchase_number: "PUR-100",
    purchase_date: "2026-12-13",
  };

  const zeroUnmarked = createPurchaseSchema.safeParse({
    ...base,
    items: [{ product_id: "22222222-2222-4222-8222-222222222222", quantity: 2, purchase_price: 0 }],
  });
  assert.equal(zeroUnmarked.success, false);

  const zeroMarkedFree = createPurchaseSchema.safeParse({
    ...base,
    items: [{ product_id: "22222222-2222-4222-8222-222222222222", quantity: 2, purchase_price: 0, is_free: true }],
  });
  assert.equal(zeroMarkedFree.success, true);

  const normalPrice = createPurchaseSchema.safeParse({
    ...base,
    items: [{ product_id: "22222222-2222-4222-8222-222222222222", quantity: 2, purchase_price: 850 }],
  });
  assert.equal(normalPrice.success, true);
});

test("shared stockStatus helper classifies out_of_stock, low_stock, and in_stock consistently", () => {
  assert.equal(effectiveLowStockLevel(null), 5);
  assert.equal(effectiveLowStockLevel(0), 5);
  assert.equal(effectiveLowStockLevel(3), 3);

  assert.equal(classifyStockStatus(0, 5), "out_of_stock");
  assert.equal(classifyStockStatus(2, 5), "low_stock");
  assert.equal(classifyStockStatus(3, null), "low_stock");
  assert.equal(classifyStockStatus(5, 5), "low_stock");
  assert.equal(classifyStockStatus(6, 5), "in_stock");
  assert.equal(formatStockStatusLabel("low_stock"), "Low stock");
});

test("reports endpoints strip profit for admin and return 403 for profit tab/endpoint", async () => {
  const express = require("express");
  const http = require("http");
  const supabaseAdmin = require("../supabase");

  const origAuth = supabaseAdmin.auth.getUser;
  const origFrom = supabaseAdmin.from;

  let currentRole = "admin";
  supabaseAdmin.auth.getUser = async () => ({
    data: { user: { id: "user-1", email: "test@example.com" } },
    error: null,
  });
  supabaseAdmin.from = (table) => {
    if (table === "profiles") {
      return {
        select() { return this; },
        eq() { return this; },
        single: async () => ({
          data: { id: "user-1", role: currentRole, branch_id: "b1", is_active: true },
          error: null,
        }),
        maybeSingle: async () => ({
          data: { id: "user-1", role: currentRole, branch_id: "b1", is_active: true },
          error: null,
        }),
      };
    }
    const chain = {
      select() { return this; },
      eq() { return this; },
      gte() { return this; },
      lt() { return this; },
      lte() { return this; },
      order() { return this; },
      limit() { return this; },
      then(resolve) {
        if (table === "sales") {
          return resolve({
            data: [{
              id: "s1",
              branch_id: "b1",
              subtotal: 1000,
              discount_amount: 0,
              grand_total: 1000,
              status: "completed",
              invoice_date: "2026-12-13T08:00:00.000Z",
              sale_items: [{ product_id: "p1", quantity: 1, selling_price: 1000, line_total: 1000, products: { product_name: "Item", product_code: "I1" } }],
            }],
            error: null,
          });
        }
        if (table === "purchases") {
          return resolve({
            data: [{ branch_id: "b1", purchase_items: [{ product_id: "p1", purchase_price: 600 }] }],
            error: null,
          });
        }
        return resolve({ data: [], error: null });
      },
    };
    return chain;
  };

  delete require.cache[require.resolve("../routes/reports")];
  const reportsRouter = require("../routes/reports");
  const app = express();
  app.use("/api/reports", reportsRouter);

  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();

  try {
    const adminOverview = await fetch(`http://127.0.0.1:${port}/api/reports/overview`, {
      headers: { Authorization: "Bearer tok" },
    }).then((r) => r.json().then((j) => ({ status: r.status, j })));
    assert.equal(adminOverview.status, 200);
    assert.equal(adminOverview.j.data.summary.grossProfit, undefined);
    assert.equal(adminOverview.j.data.summary.excludedProfitItemCount, undefined);
    assert.equal(adminOverview.j.data.dailySeries[0].profit, undefined);

    const adminProfitTab = await fetch(`http://127.0.0.1:${port}/api/reports/overview?tab=profit`, {
      headers: { Authorization: "Bearer tok" },
    });
    assert.equal(adminProfitTab.status, 403);

    const adminProfitRoute = await fetch(`http://127.0.0.1:${port}/api/reports/profit`, {
      headers: { Authorization: "Bearer tok" },
    });
    assert.equal(adminProfitRoute.status, 403);

    currentRole = "owner";
    const ownerOverview = await fetch(`http://127.0.0.1:${port}/api/reports/overview`, {
      headers: { Authorization: "Bearer tok" },
    }).then((r) => r.json().then((j) => ({ status: r.status, j })));
    assert.equal(ownerOverview.status, 200);
    assert.equal(ownerOverview.j.data.summary.grossProfit, 400);
    assert.equal(ownerOverview.j.data.dailySeries[0].profit, 400);
  } finally {
    await new Promise((r) => server.close(r));
    supabaseAdmin.auth.getUser = origAuth;
    supabaseAdmin.from = origFrom;
  }
});

test("GET /api/purchases does not select non-existent purchase_items.line_total and computes line_total in JS", async () => {
  const express = require("express");
  const http = require("http");
  const supabaseAdmin = require("../supabase");

  const origAuth = supabaseAdmin.auth.getUser;
  const origFrom = supabaseAdmin.from;
  let capturedSelect = "";

  supabaseAdmin.auth.getUser = async () => ({
    data: { user: { id: "user-1", email: "owner@example.com" } },
    error: null,
  });
  supabaseAdmin.from = (table) => {
    if (table === "profiles") {
      return {
        select() { return this; },
        eq() { return this; },
        in() { return this; },
        single: async () => ({
          data: { id: "user-1", role: "owner", branch_id: "b1", is_active: true },
          error: null,
        }),
        then(resolve) {
          return resolve({ data: [{ id: "user-1", full_name: "Arjun Owner" }], error: null });
        },
      };
    }
    return {
      select(cols) {
        if (table === "purchases") capturedSelect = String(cols || "");
        return this;
      },
      eq() { return this; },
      gte() { return this; },
      lte() { return this; },
      order() { return this; },
      limit() { return this; },
      then(resolve) {
        return resolve({
          data: [{
            id: "pur-1",
            purchase_number: "PUR-100",
            branch_id: "b1",
            supplier_id: null,
            supplier_name: "Apex",
            purchase_date: "2026-12-13",
            total_amount: 1700,
            notes: "",
            status: "completed",
            created_by: "user-1",
            created_at: "2026-12-13T08:00:00.000Z",
            branches: { branch_code: "BR1", branch_name: "Main" },
            suppliers: null,
            purchase_items: [{
              id: "pi-1",
              product_id: "p1",
              quantity: 2,
              purchase_price: 850,
              products: { product_code: "MT-1", product_name: "Case" },
            }],
          }],
          error: null,
        });
      },
    };
  };

  delete require.cache[require.resolve("../routes/purchases")];
  const purchasesRouter = require("../routes/purchases");
  const app = express();
  app.use("/api/purchases", purchasesRouter);

  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/purchases`, {
      headers: { Authorization: "Bearer tok" },
    }).then((r) => r.json().then((j) => ({ status: r.status, j })));

    assert.equal(res.status, 200);
    assert.ok(!capturedSelect.includes("line_total"), `Unexpected line_total in select: ${capturedSelect}`);
    assert.equal(res.j.data.purchases[0].items[0].line_total, 1700);
    assert.equal(res.j.data.purchases[0].created_by_name, "Arjun Owner");
  } finally {
    await new Promise((r) => server.close(r));
    supabaseAdmin.auth.getUser = origAuth;
    supabaseAdmin.from = origFrom;
  }
});

test("GET /api/reports/overview maps expense category names via category_id", async () => {
  const express = require("express");
  const http = require("http");
  const supabaseAdmin = require("../supabase");

  const origAuth = supabaseAdmin.auth.getUser;
  const origFrom = supabaseAdmin.from;

  supabaseAdmin.auth.getUser = async () => ({
    data: { user: { id: "user-1", email: "owner@example.com" } },
    error: null,
  });
  supabaseAdmin.from = (table) => {
    if (table === "profiles") {
      return {
        select() { return this; },
        eq() { return this; },
        single: async () => ({
          data: { id: "user-1", role: "owner", branch_id: "b1", is_active: true },
          error: null,
        }),
      };
    }
    return {
      select() { return this; },
      eq() { return this; },
      gte() { return this; },
      lt() { return this; },
      lte() { return this; },
      order() { return this; },
      limit() { return this; },
      then(resolve) {
        if (table === "expenses") {
          return resolve({
            data: [{ id: "e1", branch_id: "b1", category_id: "cat-rent", amount: 5000, expense_date: "2026-12-13" }],
            error: null,
          });
        }
        if (table === "expense_categories") {
          return resolve({
            data: [{ id: "cat-rent", category_name: "Rent" }],
            error: null,
          });
        }
        return resolve({ data: [], error: null });
      },
    };
  };

  delete require.cache[require.resolve("../routes/reports")];
  const reportsRouter = require("../routes/reports");
  const app = express();
  app.use("/api/reports", reportsRouter);

  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/reports/overview`, {
      headers: { Authorization: "Bearer tok" },
    }).then((r) => r.json().then((j) => ({ status: r.status, j })));

    assert.equal(res.status, 200);
    assert.equal(res.j.data.expensesByCategory[0].category_name, "Rent");
    assert.equal(res.j.data.expensesByCategory[0].amount, 5000);
  } finally {
    await new Promise((r) => server.close(r));
    supabaseAdmin.auth.getUser = origAuth;
    supabaseAdmin.from = origFrom;
  }
});

test("GET /api/dashboard returns 200 for both owner and admin with monthlySalesTarget", async () => {
  const express = require("express");
  const http = require("http");
  const supabaseAdmin = require("../supabase");

  const origAuth = supabaseAdmin.auth.getUser;
  const origFrom = supabaseAdmin.from;

  let currentRole = "owner";
  supabaseAdmin.auth.getUser = async () => ({
    data: { user: { id: "user-1", email: "user@example.com" } },
    error: null,
  });
  supabaseAdmin.from = (table) => {
    if (table === "profiles") {
      return {
        select() { return this; },
        eq() { return this; },
        single: async () => ({
          data: { id: "user-1", role: currentRole, branch_id: "b1", is_active: true },
          error: null,
        }),
      };
    }
    return {
      select() { return this; },
      eq() { return this; },
      gte() { return this; },
      lt() { return this; },
      order() { return this; },
      range() { return this; },
      limit() { return this; },
      in() { return this; },
      neq() { return this; },
      is() { return this; },
      or() { return this; },
      not() { return this; },
      maybeSingle: async () => ({ data: null, error: null }),
      then(resolve) {
        if (table === "branches") {
          return resolve({
            data: [{ id: "b1", branch_code: "BR1", branch_name: "Main", monthly_sales_target: 100000 }],
            error: null,
          });
        }
        if (table === "sales") {
          return resolve({
            data: [{
              id: "s1",
              branch_id: "b1",
              subtotal: 2000,
              discount_amount: 0,
              grand_total: 2000,
              payment_method: "cash",
              status: "completed",
              invoice_date: new Date().toISOString(),
              sale_items: [{ product_id: "p1", quantity: 1, selling_price: 2000, line_total: 2000, products: { product_code: "P1", product_name: "Phone" } }],
            }],
            error: null,
          });
        }
        return resolve({ data: [], count: 0, error: null });
      },
    };
  };

  delete require.cache[require.resolve("../routes/dashboard")];
  const dashboardRouter = require("../routes/dashboard");
  const app = express();
  app.use("/api/dashboard", dashboardRouter);

  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();

  try {
    const ownerRes = await fetch(`http://127.0.0.1:${port}/api/dashboard`, {
      headers: { Authorization: "Bearer tok" },
    }).then((r) => r.json().then((j) => ({ status: r.status, j })));
    assert.equal(ownerRes.status, 200);
    assert.equal(ownerRes.j.data.monthlySalesTarget.target, 100000);
    assert.ok(ownerRes.j.data.todayGrossProfit !== null);

    currentRole = "admin";
    const adminRes = await fetch(`http://127.0.0.1:${port}/api/dashboard`, {
      headers: { Authorization: "Bearer tok" },
    }).then((r) => r.json().then((j) => ({ status: r.status, j })));
    assert.equal(adminRes.status, 200);
    assert.equal(adminRes.j.data.todayGrossProfit, null);
    assert.equal(adminRes.j.data.monthlySalesTarget.target, 100000);
  } finally {
    await new Promise((r) => server.close(r));
    supabaseAdmin.auth.getUser = origAuth;
    supabaseAdmin.from = origFrom;
  }
});

test("GET /api/dashboard counts 00:30 IST and 23:30 IST bills in today KPIs for admin & owner and treats 0 target as null", async () => {
  const express = require("express");
  const http = require("http");
  const supabaseAdmin = require("../supabase");
  const { getBusinessDayBounds } = require("../utils/businessTime");
  const { shiftDate } = require("../utils/dashboardMetrics");

  const origAuth = supabaseAdmin.auth.getUser;
  const origFrom = supabaseAdmin.from;

  const todayIst = getBusinessDayBounds().date;
  const yesterdayIst = shiftDate(todayIst, -1);
  const bill0030 = `${todayIst}T00:30:00+05:30`;
  const bill2330 = `${todayIst}T23:30:00+05:30`;
  const billYesterday2330 = `${yesterdayIst}T23:30:00+05:30`;

  const allSales = [
    {
      id: "s-0030",
      branch_id: "b1",
      subtotal: 1000,
      discount_amount: 0,
      grand_total: 1000,
      payment_method: "cash",
      status: "completed",
      invoice_date: bill0030,
      sale_items: [{ product_id: "p1", quantity: 1, selling_price: 1000, line_total: 1000, products: { product_code: "P1", product_name: "Case" } }],
    },
    {
      id: "s-2330",
      branch_id: "b1",
      subtotal: 2500,
      discount_amount: 0,
      grand_total: 2500,
      payment_method: "upi",
      status: "completed",
      invoice_date: bill2330,
      sale_items: [{ product_id: "p1", quantity: 1, selling_price: 2500, line_total: 2500, products: { product_code: "P1", product_name: "Case" } }],
    },
    {
      id: "s-yest",
      branch_id: "b1",
      subtotal: 999,
      discount_amount: 0,
      grand_total: 999,
      payment_method: "cash",
      status: "completed",
      invoice_date: billYesterday2330,
      sale_items: [{ product_id: "p1", quantity: 1, selling_price: 999, line_total: 999, products: { product_code: "P1", product_name: "Case" } }],
    },
  ];

  let currentRole = "admin";
  supabaseAdmin.auth.getUser = async () => ({
    data: { user: { id: "user-1", email: "user@example.com" } },
    error: null,
  });
  supabaseAdmin.from = (table) => {
    if (table === "profiles") {
      return {
        select() { return this; },
        eq() { return this; },
        single: async () => ({
          data: { id: "user-1", role: currentRole, branch_id: "b1", is_active: true },
          error: null,
        }),
      };
    }
    const filters = { branchId: null, gteDate: null, ltDate: null };
    return {
      select() { return this; },
      eq(col, val) {
        if (col === "branch_id") filters.branchId = val;
        return this;
      },
      gte(col, val) {
        if (col === "invoice_date") filters.gteDate = Date.parse(val);
        return this;
      },
      lt(col, val) {
        if (col === "invoice_date") filters.ltDate = Date.parse(val);
        return this;
      },
      order() { return this; },
      range() { return this; },
      limit() { return this; },
      in() { return this; },
      neq() { return this; },
      is() { return this; },
      or() { return this; },
      not() { return this; },
      maybeSingle: async () => ({ data: null, error: null }),
      then(resolve) {
        if (table === "branches") {
          return resolve({
            data: [
              { id: "b1", branch_code: "BR1", branch_name: "Main", monthly_sales_target: 0 },
              { id: "b2", branch_code: "BR2", branch_name: "Two", monthly_sales_target: 50000 },
            ],
            error: null,
          });
        }
        if (table === "sales") {
          const rows = allSales.filter((row) => {
            if (filters.branchId && row.branch_id !== filters.branchId) return false;
            const t = Date.parse(row.invoice_date);
            if (filters.gteDate !== null && t < filters.gteDate) return false;
            if (filters.ltDate !== null && t >= filters.ltDate) return false;
            return true;
          });
          return resolve({ data: rows, error: null });
        }
        return resolve({ data: [], count: 0, error: null });
      },
    };
  };

  delete require.cache[require.resolve("../routes/dashboard")];
  const dashboardRouter = require("../routes/dashboard");
  const app = express();
  app.use("/api/dashboard", dashboardRouter);

  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();

  try {
    const adminRes = await fetch(`http://127.0.0.1:${port}/api/dashboard`, {
      headers: { Authorization: "Bearer tok" },
    }).then((r) => r.json());
    assert.equal(adminRes.success, true, JSON.stringify(adminRes));
    assert.equal(adminRes.data.todaySales, 3500);
    assert.equal(adminRes.data.todayBills, 2);
    assert.equal(adminRes.data.todayCashCollected, 1000);
    assert.equal(adminRes.data.paymentSplit.cash, 1000);
    assert.equal(adminRes.data.paymentSplit.upi, 2500);
    assert.equal(adminRes.data.kpiSparklines.sales[adminRes.data.kpiSparklines.sales.length - 1], 3500);
    assert.equal(adminRes.data.monthlySalesTarget.target, null);

    currentRole = "owner";
    const ownerAllRes = await fetch(`http://127.0.0.1:${port}/api/dashboard`, {
      headers: { Authorization: "Bearer tok" },
    }).then((r) => r.json());
    assert.equal(ownerAllRes.data.todaySales, 3500);
    assert.equal(ownerAllRes.data.monthlySalesTarget.target, 50000);

    const ownerBr1Res = await fetch(`http://127.0.0.1:${port}/api/dashboard?branch_id=b1`, {
      headers: { Authorization: "Bearer tok" },
    }).then((r) => r.json());
    assert.equal(ownerBr1Res.data.todaySales, 3500);
    assert.equal(ownerBr1Res.data.monthlySalesTarget.target, null);
  } finally {
    await new Promise((r) => server.close(r));
    supabaseAdmin.auth.getUser = origAuth;
    supabaseAdmin.from = origFrom;
  }
});
