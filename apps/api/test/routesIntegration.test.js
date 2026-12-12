const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const http = require("node:http");
const path = require("node:path");

const BRANCH_A = "11111111-1111-4111-8111-111111111111";
const BRANCH_B = "22222222-2222-4222-8222-222222222222";
const SALE_ID = "33333333-3333-4333-8333-333333333333";
const PRODUCT_ID = "44444444-4444-4444-8444-444444444444";

function applyFilters(rows, eqFilters) {
  return rows.filter((row) =>
    eqFilters.every(([col, val]) => row[col] === val)
  );
}

function setupMockedApp({ profile, rpcImpl, tableData = {}, onInsert }) {
  const supabasePath = path.resolve(__dirname, "../supabase.js");
  const nativeSessionsPath = path.resolve(__dirname, "../nativeSessions.js");

  const mockSupabase = {
    auth: {
      async getUser(token) {
        if (token === "good-token") {
          return { data: { user: { id: profile.id, email: "user@shop.local" } }, error: null };
        }
        return { data: { user: null }, error: new Error("invalid") };
      },
    },
    from(table) {
      const rows = tableData[table] || null;
      let eqFilters = [];
      const chain = {
        select() { return chain; },
        eq(col, val) { eqFilters.push([col, val]); return chain; },
        gte() { return chain; },
        lt() { return chain; },
        order() { return chain; },
        limit() { return chain; },
        range() { return chain; },
        then(resolve, reject) {
          const filtered = Array.isArray(rows) ? applyFilters(rows, eqFilters) : rows;
          const count = Array.isArray(filtered) ? filtered.length : 0;
          return Promise.resolve({ data: filtered, count, error: null }).then(resolve, reject);
        },
        async insert(payload) {
          if (onInsert) onInsert(table, payload);
          return { data: payload, error: null };
        },
        async single() {
          if (table === "profiles") return { data: profile, error: null };
          const filtered = Array.isArray(rows) ? applyFilters(rows, eqFilters) : rows;
          return { data: Array.isArray(filtered) ? filtered[0] || null : filtered, error: null };
        },
        async maybeSingle() {
          if (table === "profiles") return { data: profile, error: null };
          const filtered = Array.isArray(rows) ? applyFilters(rows, eqFilters) : rows;
          return { data: Array.isArray(filtered) ? filtered[0] || null : filtered, error: null };
        },
      };
      return chain;
    },
    async rpc(name, params) {
      return rpcImpl(name, params);
    },
  };

  require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: mockSupabase };
  require.cache[nativeSessionsPath] = {
    id: nativeSessionsPath,
    filename: nativeSessionsPath,
    loaded: true,
    exports: {
      getNativePool() { throw new Error("Native pool should not be called in mocked Supabase tests"); },
      async getNativeSession() { return null; },
    },
  };

  for (const rel of ["../middleware/authMiddleware", "../routes/sales", "../routes/reset", "../routes/expenses", "../routes/dashboard"]) {
    delete require.cache[require.resolve(rel)];
  }

  const app = express();
  app.use(express.json());
  app.use("/api/sales", require("../routes/sales"));
  app.use("/api/reset", require("../routes/reset"));
  app.use("/api/expenses", require("../routes/expenses"));
  app.use("/api/dashboard", require("../routes/dashboard"));
  return app;
}

async function request(app, method, urlPath, { token, body } = {}) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}${urlPath}`, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    return { status: res.status, json };
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("POST /api/sales enforces branch restriction for staff and passes gst_rate + serial_numbers", async () => {
  let capturedRpc = null;
  const app = setupMockedApp({
    profile: { id: "u-staff", full_name: "Staff", role: "staff", branch_id: BRANCH_A, is_active: true },
    rpcImpl: async (name, params) => {
      capturedRpc = { name, params };
      return {
        data: {
          success: true,
          sale_id: SALE_ID,
          invoice_number: "MT-0001",
          subtotal: 1000,
          discount_amount: 0,
          gst_amount: 180,
          grand_total: 1180,
        },
        error: null,
      };
    },
  });

  // Wrong branch -> 403
  const forbidden = await request(app, "POST", "/api/sales", {
    token: "good-token",
    body: {
      branch_id: BRANCH_B,
      invoice_number: "PENDING",
      items: [{ product_id: PRODUCT_ID, quantity: 1 }],
    },
  });
  assert.equal(forbidden.status, 403);
  assert.equal(forbidden.json.success, false);
  assert.equal(forbidden.json.data, null);

  // Valid branch -> 201 with { success, message, data }
  const created = await request(app, "POST", "/api/sales", {
    token: "good-token",
    body: {
      branch_id: BRANCH_A,
      invoice_number: "PENDING",
      gst_enabled: true,
      gst_rate: 18,
      items: [{
        product_id: PRODUCT_ID,
        quantity: 1,
        warranty_enabled: true,
        serial_number: "SN-1",
        serial_numbers: ["SN-1"],
      }],
    },
  });
  assert.equal(created.status, 201);
  assert.equal(created.json.success, true);
  assert.equal(created.json.data.invoice_number, "MT-0001");
  assert.equal(capturedRpc.name, "create_sale_transaction");
  assert.equal(capturedRpc.params.p_gst_rate, 18);
  assert.deepEqual(capturedRpc.params.p_items[0].serial_numbers, ["SN-1"]);
});

test("POST /api/sales/:saleId/cancel blocks staff (403), invalid UUID (400), allows owner (200)", async () => {
  const staffApp = setupMockedApp({
    profile: { id: "u-staff", full_name: "Staff", role: "staff", branch_id: BRANCH_A, is_active: true },
    rpcImpl: async () => ({ data: {}, error: null }),
  });

  const badUuid = await request(staffApp, "POST", "/api/sales/not-a-uuid/cancel", {
    token: "good-token",
    body: { reason: "Customer returned" },
  });
  assert.equal(badUuid.status, 400);
  assert.equal(badUuid.json.success, false);

  const staffCancel = await request(staffApp, "POST", `/api/sales/${SALE_ID}/cancel`, {
    token: "good-token",
    body: { reason: "Customer returned" },
  });
  assert.equal(staffCancel.status, 403);

  const ownerApp = setupMockedApp({
    profile: { id: "u-owner", full_name: "Owner", role: "owner", branch_id: null, is_active: true },
    rpcImpl: async () => ({ data: { success: true, invoice_number: "MT-0001", status: "cancelled" }, error: null }),
  });
  const ownerCancel = await request(ownerApp, "POST", `/api/sales/${SALE_ID}/cancel`, {
    token: "good-token",
    body: { reason: "Customer returned" },
  });
  assert.equal(ownerCancel.status, 200);
  assert.equal(ownerCancel.json.success, true);
  assert.equal(ownerCancel.json.data.status, "cancelled");
});

test("POST /api/reset/business-data enforces confirmation phrase and owner role", async () => {
  const app = setupMockedApp({
    profile: { id: "u-owner", full_name: "Owner", role: "owner", branch_id: null, is_active: true },
    rpcImpl: async () => ({ data: { sales: 0 }, error: null }),
  });

  const wrongPhrase = await request(app, "POST", "/api/reset/business-data", {
    token: "good-token",
    body: { confirmation: "reset everything" },
  });
  assert.equal(wrongPhrase.status, 400);
  assert.equal(wrongPhrase.json.success, false);

  const rightPhrase = await request(app, "POST", "/api/reset/business-data", {
    token: "good-token",
    body: { confirmation: "RESET ALL BUSINESS DATA" },
  });
  assert.equal(rightPhrase.status, 200);
  assert.equal(rightPhrase.json.success, true);
  assert.deepEqual(rightPhrase.json.data.deleted, { sales: 0 });
});

test("POST /api/expenses rejects admin using another branch", async () => {
  const app = setupMockedApp({
    profile: { id: "u-admin", full_name: "Admin", role: "admin", branch_id: BRANCH_A, is_active: true },
    rpcImpl: async () => ({ data: {}, error: null }),
  });

  const res = await request(app, "POST", "/api/expenses", {
    token: "good-token",
    body: {
      branch_id: BRANCH_B,
      expense_title: "Tea",
      amount: 100,
      expense_date: "2026-12-12",
    },
  });
  assert.equal(res.status, 403);
  assert.equal(res.json.success, false);
});

test("POST /api/sales returns 409 with clear message on duplicate invoice constraint error", async () => {
  const app = setupMockedApp({
    profile: { id: "u-staff", full_name: "Staff", role: "staff", branch_id: BRANCH_A, is_active: true },
    rpcImpl: async () => ({
      data: null,
      error: {
        code: "23505",
        message: 'duplicate key value violates unique constraint "sales_branch_invoice_number_unique"',
      },
    }),
  });

  const res = await request(app, "POST", "/api/sales", {
    token: "good-token",
    body: {
      branch_id: BRANCH_A,
      invoice_number: "PENDING",
      items: [{ product_id: PRODUCT_ID, quantity: 1 }],
    },
  });
  assert.equal(res.status, 409);
  assert.equal(res.json.success, false);
  assert.match(res.json.message, /Duplicate invoice number/i);
});

test("GET /api/sales/:saleId/invoice enforces branch scope and returns saved invoice data", async () => {
  const saleRow = {
    id: SALE_ID,
    invoice_number: "MT-0042",
    branch_id: BRANCH_A,
    customer_id: null,
    customer_name: "Walk-in",
    customer_mobile: "9876543210",
    invoice_date: "2026-12-12T10:00:00.000Z",
    subtotal: 1000,
    discount_type: "fixed",
    discount_value: 100,
    discount_amount: 100,
    gst_enabled: true,
    gst_amount: 162,
    grand_total: 1062,
    status: "cancelled",
    cancellation_reason: "Wrong item",
    created_by: null,
  };

  const otherBranchStaffApp = setupMockedApp({
    profile: { id: "u-staff-b", full_name: "Staff B", role: "staff", branch_id: BRANCH_B, is_active: true },
    rpcImpl: async () => ({ data: {}, error: null }),
    tableData: { sales: saleRow },
  });

  const denied = await request(otherBranchStaffApp, "GET", `/api/sales/${SALE_ID}/invoice`, {
    token: "good-token",
  });
  assert.equal(denied.status, 403);

  const auditEntries = [];
  const sameBranchStaffApp = setupMockedApp({
    profile: { id: "u-staff-a", full_name: "Staff A", role: "staff", branch_id: BRANCH_A, is_active: true },
    rpcImpl: async () => ({ data: {}, error: null }),
    tableData: {
      sales: { ...saleRow, gst_rate: 18 },
      sale_items: [{
        id: "si-1",
        sale_id: SALE_ID,
        product_id: PRODUCT_ID,
        quantity: 2,
        selling_price: 450,
        line_total: 900,
        warranty_enabled: false,
        products: { product_name: "Case", product_code: "C-1", selling_price: 999 },
      }],
      branches: { branch_code: "BR-001", branch_name: "Branch 1" },
    },
    onInsert(table, payload) {
      auditEntries.push({ table, payload });
    },
  });

  const allowed = await request(sameBranchStaffApp, "GET", `/api/sales/${SALE_ID}/invoice`, {
    token: "good-token",
  });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.json.success, true);
  assert.equal(allowed.json.data.sale.invoice_number, "MT-0042");
  assert.equal(allowed.json.data.sale.gst_rate, 18);
  assert.equal(allowed.json.data.sale.status, "cancelled");
  assert.equal(allowed.json.data.items.length, 1);
  assert.equal(allowed.json.data.items[0].selling_price, 450);
  assert.equal(allowed.json.data.items[0].line_total, 900);
  // GET /invoice must be read-only
  assert.equal(auditEntries.length, 0);

  // POST /reprint records the audit entry
  const reprintRes = await request(sameBranchStaffApp, "POST", `/api/sales/${SALE_ID}/reprint`, {
    token: "good-token",
  });
  assert.equal(reprintRes.status, 200);
  assert.equal(reprintRes.json.success, true);
  assert.equal(reprintRes.json.data.reprinted_by, "Staff A");
  assert.ok(reprintRes.json.data.reprinted_at);
  assert.equal(auditEntries.length, 1);
  assert.equal(auditEntries[0].table, "audit_logs");
  assert.equal(auditEntries[0].payload.action, "invoice_reprinted");
  assert.equal(auditEntries[0].payload.record_id, SALE_ID);
  assert.equal(auditEntries[0].payload.details.reprinted_by_id, "u-staff-a");
  assert.equal(auditEntries[0].payload.details.reprinted_by_name, "Staff A");
});

test("GET /api/dashboard returns branch-scoped low-stock alerts", async () => {
  const app = setupMockedApp({
    profile: { id: "u-admin", full_name: "Admin A", role: "admin", branch_id: BRANCH_A, is_active: true },
    rpcImpl: async () => ({ data: {}, error: null }),
    tableData: {
      sales: [],
      products: [{ id: PRODUCT_ID, is_active: true }],
      customers: [],
      branch_stock: [
        {
          branch_id: BRANCH_A,
          product_id: PRODUCT_ID,
          quantity: 1,
          low_stock_level: 2,
          products: { product_code: "P-1", product_name: "Low Item A", is_active: true },
          branches: { branch_code: "BR-1", branch_name: "Branch 1", is_active: true },
        },
        {
          branch_id: BRANCH_B,
          product_id: PRODUCT_ID,
          quantity: 0,
          low_stock_level: 2,
          products: { product_code: "P-2", product_name: "Low Item B", is_active: true },
          branches: { branch_code: "BR-2", branch_name: "Branch 2", is_active: true },
        },
      ],
    },
  });

  const res = await request(app, "GET", "/api/dashboard", { token: "good-token" });
  assert.equal(res.status, 200);
  assert.equal(res.json.success, true);
  assert.equal(res.json.data.lowStockCount, 1);
  assert.equal(res.json.data.lowStockItems[0].branch_id, BRANCH_A);
  assert.equal(res.json.data.lowStockItems[0].product_name, "Low Item A");
});
