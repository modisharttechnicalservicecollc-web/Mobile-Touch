const test = require("node:test");
const assert = require("node:assert/strict");
const { computeGrossProfit } = require("../utils/dashboardMetrics");
const { computeBusinessReport } = require("../utils/businessReports");
const {
  createProductSchema,
  updateProductSchema,
  bulkUpdateProductGstSchema,
} = require("../validation/schemas");

test("computeGrossProfit uses taxable_amount (excluding GST) when saved on sale_items and leaves old sales unchanged", () => {
  const costMap = new Map([["b1:p1", 80]]);

  // New inclusive sale: ₹118 @ 18% GST -> taxable_amount = 100.00, gst = 18.00, line_total = 118.00
  const newSaleResult = computeGrossProfit(
    [
      {
        branch_id: "b1",
        status: "completed",
        subtotal: 118,
        discount_amount: 0,
        sale_items: [
          {
            product_id: "p1",
            quantity: 1,
            selling_price: 118,
            taxable_amount: 100,
            gst_amount: 18,
            line_total: 118,
          },
        ],
      },
    ],
    costMap
  );
  // Profit = taxable 100 - cost 80 = 20 (NOT 118 - 80 = 38)
  assert.equal(newSaleResult.profit, 20);

  // Old legacy sale (taxable_amount is null) keeps existing behavior
  const legacySaleResult = computeGrossProfit(
    [
      {
        branch_id: "b1",
        status: "completed",
        subtotal: 100,
        discount_amount: 0,
        sale_items: [
          {
            product_id: "p1",
            quantity: 1,
            selling_price: 100,
            taxable_amount: null,
            line_total: 100,
          },
        ],
      },
    ],
    costMap
  );
  assert.equal(legacySaleResult.profit, 20);
});

test("computeBusinessReport summarizes GST collected by rate with CGST/SGST and uses taxable_amount for profit", () => {
  const costMap = new Map([
    ["b1:p1", 80],
    ["b1:p2", 150],
  ]);
  const report = computeBusinessReport({
    salesRows: [
      {
        id: "s1",
        branch_id: "b1",
        status: "completed",
        invoice_date: "2026-12-13T10:00:00+05:30",
        subtotal: 318,
        discount_amount: 0,
        gst_enabled: true,
        gst_amount: 28,
        grand_total: 328,
        sale_items: [
          {
            product_id: "p1",
            quantity: 1,
            selling_price: 118,
            gst_rate: 18,
            taxable_amount: 100,
            gst_amount: 18,
            line_total: 118,
            products: { product_name: "Case", product_code: "C1", brand: "X" },
          },
          {
            product_id: "p2",
            quantity: 1,
            selling_price: 200,
            gst_rate: 5,
            taxable_amount: 200,
            gst_amount: 10,
            line_total: 210,
            products: { product_name: "Cable", product_code: "C2", brand: "X" },
          },
        ],
      },
    ],
    expenseRows: [],
    costByProductBranch: costMap,
  });

  // Profit: (100 - 80) + (200 - 150) = 70
  assert.equal(report.summary.grossProfit, 70);
  assert.equal(report.gstSummary.totalGstCollected, 28);
  assert.equal(report.gstSummary.byRate.length, 2);
  assert.deepEqual(report.gstSummary.byRate[0], {
    rate: 5,
    taxableAmount: 200,
    cgstAmount: 5,
    sgstAmount: 5,
    gstAmount: 10,
  });
  assert.deepEqual(report.gstSummary.byRate[1], {
    rate: 18,
    taxableAmount: 100,
    cgstAmount: 9,
    sgstAmount: 9,
    gstAmount: 18,
  });
});

test("Product and bulk GST schemas validate allowed GST rates (0, 5, 12, 18, 28) and price_includes_gst", () => {
  const validCreate = createProductSchema.parse({
    product_code: "P-10",
    product_name: "Tempered Glass",
    selling_price: 199,
    gst_rate: 12,
    price_includes_gst: false,
  });
  assert.equal(validCreate.gst_rate, 12);
  assert.equal(validCreate.price_includes_gst, false);

  const defaultCreate = createProductSchema.parse({
    product_code: "P-11",
    product_name: "Back Cover",
    selling_price: 299,
  });
  assert.equal(defaultCreate.gst_rate, 18);
  assert.equal(defaultCreate.price_includes_gst, true);

  assert.throws(() =>
    updateProductSchema.parse({ gst_rate: 15 })
  );

  const validBulk = bulkUpdateProductGstSchema.parse({
    items: [{ product_code: "P-10", gst_rate: 28, price_includes_gst: true }],
  });
  assert.equal(validBulk.items.length, 1);
});

test("POST /api/sales accepts staff & owner GST overrides, rejects invalid rate/mode, and forwards to RPC", async () => {
  const express = require("express");
  const http = require("http");
  const supabaseAdmin = require("../supabase");

  const origAuth = supabaseAdmin.auth.getUser;
  const origFrom = supabaseAdmin.from;
  const origRpc = supabaseAdmin.rpc;

  let currentRole = "staff";
  let rpcArgs = null;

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
          data: { id: "user-1", role: currentRole, branch_id: "11111111-1111-4111-8111-111111111111", is_active: true },
          error: null,
        }),
      };
    }
    return {
      select() { return this; },
      eq() { return this; },
      single: async () => ({ data: null, error: null }),
    };
  };
  supabaseAdmin.rpc = async (_fn, args) => {
    rpcArgs = args;
    return {
      data: {
        success: true,
        sale_id: "33333333-3333-4333-8333-333333333333",
        invoice_number: "BR1-0001",
        subtotal: 100,
        discount_amount: 0,
        gst_enabled: true,
        gst_amount: 0,
        grand_total: 100,
      },
      error: null,
    };
  };

  delete require.cache[require.resolve("../routes/sales")];
  const salesRouter = require("../routes/sales");
  const app = express();
  app.use(express.json());
  app.use("/api/sales", salesRouter);

  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();

  const body = JSON.stringify({
    branch_id: "11111111-1111-4111-8111-111111111111",
    invoice_number: "PENDING",
    payment_method: "cash",
    gst_enabled: true,
    items: [
      {
        product_id: "22222222-2222-4222-8222-222222222222",
        quantity: 1,
        gst_mode_override: "exclusive",
        gst_rate_override: 18,
      },
    ],
  });

  try {
    const staffRes = await fetch(`http://127.0.0.1:${port}/api/sales`, {
      method: "POST",
      headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
      body,
    }).then((r) => r.json().then((j) => ({ status: r.status, j })));
    assert.equal(staffRes.status, 201);
    assert.equal(rpcArgs.p_items[0].gst_mode_override, "exclusive");
    assert.equal(rpcArgs.p_items[0].gst_rate_override, 18);

    const invalidRateRes = await fetch(`http://127.0.0.1:${port}/api/sales`, {
      method: "POST",
      headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
      body: JSON.stringify({
        branch_id: "11111111-1111-4111-8111-111111111111",
        invoice_number: "PENDING",
        payment_method: "cash",
        gst_enabled: true,
        items: [{ product_id: "22222222-2222-4222-8222-222222222222", quantity: 1, gst_rate_override: 15 }],
      }),
    }).then((r) => r.json().then((j) => ({ status: r.status, j })));
    assert.equal(invalidRateRes.status, 400);

    const invalidModeRes = await fetch(`http://127.0.0.1:${port}/api/sales`, {
      method: "POST",
      headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
      body: JSON.stringify({
        branch_id: "11111111-1111-4111-8111-111111111111",
        invoice_number: "PENDING",
        payment_method: "cash",
        gst_enabled: true,
        items: [{ product_id: "22222222-2222-4222-8222-222222222222", quantity: 1, gst_mode_override: "bogus" }],
      }),
    }).then((r) => r.json().then((j) => ({ status: r.status, j })));
    assert.equal(invalidModeRes.status, 400);

    currentRole = "owner";
    const ownerRes = await fetch(`http://127.0.0.1:${port}/api/sales`, {
      method: "POST",
      headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
      body,
    }).then((r) => r.json().then((j) => ({ status: r.status, j })));
    assert.equal(ownerRes.status, 201);
    assert.equal(rpcArgs.p_items[0].gst_mode_override, "exclusive");
    assert.equal(rpcArgs.p_items[0].gst_rate_override, 18);
  } finally {
    await new Promise((r) => server.close(r));
    supabaseAdmin.auth.getUser = origAuth;
    supabaseAdmin.from = origFrom;
    supabaseAdmin.rpc = origRpc;
  }
});

test("GET /api/billing/catalog follows requested branch_id for owner and returns gst_registration_type + quick_add_product_ids", async () => {
  const express = require("express");
  const http = require("http");
  const supabaseAdmin = require("../supabase");

  const origAuth = supabaseAdmin.auth.getUser;
  const origFrom = supabaseAdmin.from;

  const br1 = "11111111-1111-4111-8111-111111111111";
  const br2 = "22222222-2222-4222-8222-222222222222";

  supabaseAdmin.auth.getUser = async () => ({
    data: { user: { id: "owner-1", email: "owner@example.com" } },
    error: null,
  });
  supabaseAdmin.from = (table) => {
    if (table === "profiles") {
      return {
        select() { return this; },
        eq() { return this; },
        single: async () => ({
          data: { id: "owner-1", role: "owner", branch_id: br1, is_active: true, full_name: "Owner" },
          error: null,
        }),
      };
    }
    const filters = { branchId: null };
    return {
      select() { return this; },
      eq(col, val) {
        if (col === "id" || col === "branch_id") filters.branchId = val;
        return this;
      },
      in() { return this; },
      gte() { return this; },
      order() { return this; },
      limit() { return this; },
      maybeSingle: async () => ({
        data:
          filters.branchId === br2
            ? { branch_code: "BR2", branch_name: "Branch Two", gst_registration_type: "composition" }
            : { branch_code: "BR1", branch_name: "Branch One", gst_registration_type: "regular" },
        error: null,
      }),
      then(resolve) {
        if (table === "branches") {
          return resolve({
            data: [
              { id: br1, branch_code: "BR1", branch_name: "Branch One" },
              { id: br2, branch_code: "BR2", branch_name: "Branch Two" },
            ],
            error: null,
          });
        }
        if (table === "products") {
          return resolve({
            data: [{ id: "p1", product_code: "P1", product_name: "Case", selling_price: 118, gst_rate: 18, price_includes_gst: true, created_at: "2026-12-13T10:00:00Z" }],
            error: null,
          });
        }
        return resolve({ data: [], error: null });
      },
    };
  };

  delete require.cache[require.resolve("../routes/billing")];
  const billingRouter = require("../routes/billing");
  const app = express();
  app.use("/api/billing", billingRouter);

  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/billing/catalog?branch_id=${br2}`, {
      headers: { Authorization: "Bearer tok" },
    }).then((r) => r.json());
    assert.equal(res.success, true);
    assert.equal(res.data.branch_id, br2);
    assert.equal(res.data.invoice_branch.gst_registration_type, "composition");
    assert.deepEqual(res.data.quick_add_product_ids, ["p1"]);
  } finally {
    await new Promise((r) => server.close(r));
    supabaseAdmin.auth.getUser = origAuth;
    supabaseAdmin.from = origFrom;
  }
});
