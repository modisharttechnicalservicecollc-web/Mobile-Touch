const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const http = require("node:http");
const path = require("node:path");

const BR1 = "11111111-1111-4111-8111-111111111111";
const BR2 = "22222222-2222-4222-8222-222222222222";
const BR3 = "33333333-3333-4333-8333-333333333333";
const PROD_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PROD_2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const TRANSFER_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const BRANCHES = [
  { id: BR1, branch_code: "BR-001", branch_name: "Branch 1", is_active: true },
  { id: BR2, branch_code: "BR-002", branch_name: "Branch 2", is_active: true },
  { id: BR3, branch_code: "BR-003", branch_name: "Branch 3", is_active: true },
];

const PRODUCTS = [
  {
    id: PROD_1,
    product_code: "CAB-1",
    barcode: "1001",
    product_name: "USB-C Cable",
    brand: "Anker",
    model: "1m",
    compatible_models: "",
    photo_path: null,
    category_id: null,
    selling_price: 500,
    gst_rate: 18,
    price_includes_gst: true,
    is_active: true,
    created_at: "2026-12-01T00:00:00.000Z",
  },
  {
    id: PROD_2,
    product_code: "CHG-1",
    barcode: "1002",
    product_name: "Fast Charger",
    brand: "Samsung",
    model: "25W",
    compatible_models: "",
    photo_path: null,
    category_id: null,
    selling_price: 1200,
    gst_rate: 18,
    price_includes_gst: true,
    is_active: true,
    created_at: "2026-12-02T00:00:00.000Z",
  },
];

const BRANCH_STOCK = [
  { branch_id: BR1, product_id: PROD_1, quantity: 0, low_stock_level: 5 },
  { branch_id: BR2, product_id: PROD_1, quantity: 4, low_stock_level: 5 },
  { branch_id: BR3, product_id: PROD_1, quantity: 9, low_stock_level: 5 },
  { branch_id: BR1, product_id: PROD_2, quantity: 7, low_stock_level: 5 },
];

function setupApp({ role, branchId = BR1 }) {
  const supabasePath = path.resolve(__dirname, "../supabase.js");
  const nativeSessionsPath = path.resolve(__dirname, "../nativeSessions.js");
  const rpcCalls = [];

  const profile = {
    id: "99999999-9999-4999-8999-999999999999",
    full_name: `${role} User`,
    role,
    branch_id: role === "owner" ? null : branchId,
    is_active: true,
  };

  const mockSupabase = {
    auth: {
      async getUser(token) {
        if (token === "good-token") {
          return { data: { user: { id: profile.id, email: "u@shop.local" } }, error: null };
        }
        return { data: { user: null }, error: new Error("invalid") };
      },
    },
    storage: {
      from() {
        return { async createSignedUrl() { return { data: null, error: null }; } };
      },
    },
    async rpc(fnName, params) {
      rpcCalls.push({ fnName, params });
      if (fnName === "get_latest_purchase_costs") {
        return { data: [{ product_id: PROD_1, purchase_price: 200 }, { product_id: PROD_2, purchase_price: 700 }], error: null };
      }
      if (fnName === "request_stock_transfer") {
        return { data: { id: TRANSFER_ID, transfer_number: "TRQ-1", status: "requested", ...params }, error: null };
      }
      if (fnName === "approve_stock_transfer_request") {
        return { data: { id: params.p_transfer_id, status: "received" }, error: null };
      }
      if (fnName === "reject_stock_transfer_request") {
        return { data: { id: params.p_transfer_id, status: "rejected" }, error: null };
      }
      return { data: null, error: null };
    },
    from(table) {
      const eqs = [];
      const ins = [];
      let headCount = false;

      const resolveRows = () => {
        if (table === "profiles") return [profile];
        if (table === "branches") {
          return BRANCHES.filter((b) => eqs.every(([c, v]) => b[c] === v));
        }
        if (table === "products") {
          return PRODUCTS.filter((p) => eqs.every(([c, v]) => p[c] === v));
        }
        if (table === "branch_stock") {
          return BRANCH_STOCK.filter(
            (s) =>
              eqs.every(([c, v]) => s[c] === v) &&
              ins.every(([c, vals]) => vals.includes(s[c]))
          );
        }
        if (table === "categories" || table === "sales" || table === "audit_logs") {
          return [];
        }
        return [];
      };

      const chain = {
        select(_cols, opts) {
          if (opts?.head) headCount = true;
          return chain;
        },
        eq(col, val) { eqs.push([col, val]); return chain; },
        in(col, vals) { ins.push([col, vals || []]); return chain; },
        gte() { return chain; },
        order() { return chain; },
        limit() { return chain; },
        async maybeSingle() {
          const rows = resolveRows();
          return { data: rows[0] || null, error: null };
        },
        async single() {
          const rows = resolveRows();
          return { data: rows[0] || null, error: null };
        },
        then(resolve, reject) {
          const rows = resolveRows();
          return Promise.resolve(
            headCount
              ? { data: null, count: rows.length, error: null }
              : { data: rows, error: null }
          ).then(resolve, reject);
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
  delete require.cache[require.resolve("../middleware/authMiddleware")];
  delete require.cache[require.resolve("../routes/billing")];
  delete require.cache[require.resolve("../routes/inventory")];

  const app = express();
  app.use(express.json());
  app.use("/api/billing", require("../routes/billing"));
  app.use("/api/inventory", require("../routes/inventory"));
  return { app, rpcCalls };
}

async function request(app, method, url, body) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const port = server.address().port;
    const res = await fetch(`http://127.0.0.1:${port}${url}`, {
      method,
      headers: {
        Authorization: "Bearer good-token",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, json: await res.json() };
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("Inventory All Branches view returns cross-branch matrix for owner and 403 for admin", async () => {
  const { app: ownerApp } = setupApp({ role: "owner" });
  const ownerRes = await request(ownerApp, "GET", "/api/inventory?branch_id=all");
  assert.equal(ownerRes.status, 200);
  assert.equal(ownerRes.json.data.all_branches, true);
  assert.equal(ownerRes.json.data.branches.length, 3);
  assert.equal(ownerRes.json.data.summary.total_products, 2);
  assert.equal(ownerRes.json.data.summary.total_units, 20);
  assert.equal(ownerRes.json.data.summary.out_of_stock_products, 1);
  assert.equal(ownerRes.json.data.summary.low_stock_products, 1);
  assert.equal(ownerRes.json.data.low_stock_rows.length, 2);

  const cab = ownerRes.json.data.inventory.find((i) => i.id === PROD_1);
  assert.equal(cab.total_quantity, 13);
  assert.equal(cab.branches.length, 3);

  const { app: adminApp } = setupApp({ role: "admin", branchId: BR1 });
  const adminRes = await request(adminApp, "GET", "/api/inventory?branch_id=all");
  assert.equal(adminRes.status, 403);
});

test("Billing catalog exposes only safe other-branch qty (no cost/sales) and locks non-owner branch selection", async () => {
  for (const role of ["owner", "admin", "staff"]) {
    const { app } = setupApp({ role, branchId: BR1 });
    const res = await request(app, "GET", `/api/billing/catalog?branch_id=${BR1}`);
    assert.equal(res.status, 200);
    const cab = res.json.data.products.find((p) => p.id === PROD_1);
    assert.equal(cab.stock, 0);
    assert.deepEqual(cab.other_branches, [
      { branch_id: BR2, branch_code: "BR-002", branch_name: "Branch 2", quantity: 4 },
      { branch_id: BR3, branch_code: "BR-003", branch_name: "Branch 3", quantity: 9 },
    ]);
    assert.equal("cost_price" in cab, false);
    assert.equal("purchase_price" in cab, false);

    if (role !== "owner") {
      assert.equal(res.json.data.branches.length, 1);
      const otherBranchRes = await request(app, "GET", `/api/billing/catalog?branch_id=${BR2}`);
      assert.equal(otherBranchRes.status, 403);
    } else {
      assert.equal(res.json.data.branches.length, 3);
    }
  }
});

test("Billing transfer-request enforces staff/admin own-branch restriction and approve/reject blocks staff", async () => {
  const { app: staffApp, rpcCalls: staffRpcs } = setupApp({ role: "staff", branchId: BR1 });
  const badStaff = await request(staffApp, "POST", "/api/billing/transfer-request", {
    from_branch_id: BR3,
    to_branch_id: BR2,
    product_id: PROD_1,
    quantity: 1,
  });
  assert.equal(badStaff.status, 403);

  const okStaff = await request(staffApp, "POST", "/api/billing/transfer-request", {
    from_branch_id: BR2,
    to_branch_id: BR1,
    product_id: PROD_1,
    quantity: 2,
  });
  assert.equal(okStaff.status, 201);
  assert.equal(staffRpcs[0].fnName, "request_stock_transfer");

  const staffApprove = await request(staffApp, "POST", `/api/inventory/transfer/${TRANSFER_ID}/approve`);
  assert.equal(staffApprove.status, 403);

  const { app: adminApp, rpcCalls: adminRpcs } = setupApp({ role: "admin", branchId: BR2 });
  const adminApprove = await request(adminApp, "POST", `/api/inventory/transfer/${TRANSFER_ID}/approve`);
  assert.equal(adminApprove.status, 200);
  assert.equal(adminRpcs[0].fnName, "approve_stock_transfer_request");

  const adminReject = await request(adminApp, "POST", `/api/inventory/transfer/${TRANSFER_ID}/reject`, {
    reason: "Needed here",
  });
  assert.equal(adminReject.status, 200);
  assert.equal(adminRpcs[1].fnName, "reject_stock_transfer_request");
});
