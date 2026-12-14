const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const http = require("node:http");
const path = require("node:path");
const {
  computeEan13CheckDigit,
  formatInternalEan13,
  isValidEan13,
  isInternalBarcode,
} = require("../utils/barcode");

const BR1 = "11111111-1111-4111-8111-111111111111";
const BR2 = "22222222-2222-4222-8222-222222222222";
const CAT_1 = "44444444-4444-4444-8444-444444444444";
const PROD_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function setupProductsApp({ role, branchId = BR1 }) {
  const supabasePath = path.resolve(__dirname, "../supabase.js");
  const nativeSessionsPath = path.resolve(__dirname, "../nativeSessions.js");
  const profile = {
    id: "99999999-9999-4999-8999-999999999999",
    full_name: `${role} User`,
    role,
    branch_id: role === "owner" ? null : branchId,
    is_active: true,
  };

  const mockSupabase = {
    auth: {
      async getUser() {
        return { data: { user: { id: profile.id, email: "u@shop.local" } }, error: null };
      },
    },
    async rpc(fnName) {
      if (fnName === "generate_missing_barcodes") {
        return { data: { updated_count: 3 }, error: null };
      }
      if (fnName === "generate_internal_ean13") {
        return { data: formatInternalEan13(42), error: null };
      }
      return { data: null, error: null };
    },
    from(table) {
      const chain = {
        select() { return chain; },
        eq() { return chain; },
        or() { return chain; },
        order() { return chain; },
        async single() { return { data: profile, error: null }; },
        async maybeSingle() { return { data: null, error: null }; },
        then(resolve, reject) {
          if (table === "products") {
            return Promise.resolve({
              data: [
                {
                  id: PROD_1,
                  product_code: "CAB-1",
                  barcode: "8901234567890",
                  product_name: "USB-C Cable",
                  category_id: CAT_1,
                },
              ],
              error: null,
            }).then(resolve, reject);
          }
          if (table === "categories") {
            return Promise.resolve({
              data: [{ id: CAT_1, category_name: "Cables", is_active: true }],
              error: null,
            }).then(resolve, reject);
          }
          if (table === "branches") {
            return Promise.resolve({
              data: [
                { id: BR1, branch_code: "BR-001", branch_name: "Branch 1", is_active: true },
                { id: BR2, branch_code: "BR-002", branch_name: "Branch 2", is_active: true },
              ],
              error: null,
            }).then(resolve, reject);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve, reject);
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
  delete require.cache[require.resolve("../routes/products")];

  const app = express();
  app.use(express.json());
  app.use("/api/products", require("../routes/products"));
  return app;
}

async function reqJson(app, method, url, body) {
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const port = server.address().port;
    const res = await fetch(`http://127.0.0.1:${port}${url}`, {
      method,
      headers: {
        Authorization: "Bearer tok",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, json: await res.json() };
  } finally {
    await new Promise((r) => server.close(r));
  }
}

test("EAN-13 internal barcode generator produces valid 2-prefixed 13-digit codes", () => {
  const code1 = formatInternalEan13(1);
  const code999 = formatInternalEan13(999);
  assert.equal(code1.length, 13);
  assert.equal(code1.startsWith("2"), true);
  assert.equal(isValidEan13(code1), true);
  assert.equal(isValidEan13(code999), true);
  assert.equal(isInternalBarcode(code1), true);
  assert.equal(isInternalBarcode("8901234567890"), false);
  assert.equal(computeEan13CheckDigit("200000000001"), Number(code1[12]));
});

test("POST /api/products/import/preview validates new/update/errors, unknown categories, and admin branch restriction", async () => {
  const adminApp = setupProductsApp({ role: "admin", branchId: BR1 });
  const rows = [
    {
      row_number: 2,
      product_name: "USB-C Cable Pro",
      category: "Cables",
      barcode: "8901234567890",
      selling_price: 599,
      opening_stocks: { "BR-001": 5 },
    },
    {
      row_number: 3,
      product_name: "New Earbuds",
      category: "Audio",
      selling_price: 1499,
      opening_stocks: { "BR-002": 3 },
    },
    {
      row_number: 4,
      product_name: "Dup Barcode Item",
      category: "Cables",
      barcode: "8901234567890",
      selling_price: 299,
    },
  ];

  const previewRes = await reqJson(adminApp, "POST", "/api/products/import/preview", {
    rows,
    create_missing_categories: false,
  });
  assert.equal(previewRes.status, 200);
  assert.equal(previewRes.json.data.summary.update_count, 1);
  assert.equal(previewRes.json.data.summary.error_count, 2);
  assert.deepEqual(previewRes.json.data.summary.unknown_categories, ["Audio"]);
  assert.match(previewRes.json.data.rows[1].reason, /Admin can only set opening stock/);
  assert.match(previewRes.json.data.rows[2].reason, /Duplicate barcode in file/);
});

test("POST /api/products/generate-barcodes allows owner and blocks admin (403)", async () => {
  const adminApp = setupProductsApp({ role: "admin", branchId: BR1 });
  const adminRes = await reqJson(adminApp, "POST", "/api/products/generate-barcodes");
  assert.equal(adminRes.status, 403);

  const ownerApp = setupProductsApp({ role: "owner" });
  const ownerRes = await reqJson(ownerApp, "POST", "/api/products/generate-barcodes");
  assert.equal(ownerRes.status, 200);
  assert.equal(ownerRes.json.data.updated_count, 3);
});
