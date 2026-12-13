const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const http = require("node:http");
const path = require("node:path");

const BRANCH_A = "11111111-1111-4111-8111-111111111111";
const BRANCH_B = "22222222-2222-4222-8222-222222222222";
const SALE_ID = "33333333-3333-4333-8333-333333333333";

function setupShareApp({ profile, sale, tokens = [] }) {
  const supabasePath = path.resolve(__dirname, "../supabase.js");
  const nativeSessionsPath = path.resolve(__dirname, "../nativeSessions.js");
  const inserted = [];
  const updated = [];

  const mockSupabase = {
    auth: {
      async getUser(token) {
        if (token === "good-token") {
          return { data: { user: { id: profile.id, email: "u@shop.local" } }, error: null };
        }
        return { data: { user: null }, error: new Error("invalid") };
      },
    },
    from(table) {
      const eqs = [];
      let pendingInsert = null;
      let pendingUpdate = null;

      const filterTokens = () =>
        tokens.filter((row) => eqs.every(([c, v]) => row[c] === v));

      const chain = {
        select() { return chain; },
        eq(c, v) { eqs.push([c, v]); return chain; },
        is() { return chain; },
        order() { return chain; },
        insert(payload) {
          const row = { id: `row-${inserted.length + 1}`, ...payload };
          inserted.push({ table, payload: row });
          if (table === "invoice_share_tokens") tokens.push(row);
          pendingInsert = row;
          return chain;
        },
        update(payload) {
          updated.push({ table, payload });
          pendingUpdate = payload;
          if (table === "invoice_share_tokens") {
            for (const row of filterTokens()) {
              Object.assign(row, payload);
            }
          }
          return chain;
        },
        then(resolve, reject) {
          if (pendingInsert) {
            return Promise.resolve({ data: pendingInsert, error: null }).then(resolve, reject);
          }
          if (pendingUpdate) {
            const data = table === "invoice_share_tokens" ? filterTokens() : [];
            return Promise.resolve({ data, error: null }).then(resolve, reject);
          }
          if (table === "sale_items") {
            return Promise.resolve({
              data: [
                {
                  quantity: 1,
                  selling_price: 1000,
                  line_total: 1000,
                  warranty_enabled: false,
                  serial_number: null,
                  serial_numbers: [],
                  products: { product_name: "Case", product_code: "C-1" },
                },
              ],
              error: null,
            }).then(resolve, reject);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve, reject);
        },
        async single() {
          return chain.maybeSingle();
        },
        async maybeSingle() {
          if (table === "profiles") return { data: profile, error: null };
          if (table === "sales") return { data: sale, error: null };
          if (table === "branches") {
            return {
              data: { branch_name: "Main Branch", branch_code: "BR1", address: "MG Road", phone: "9876543210" },
              error: null,
            };
          }
          if (table === "invoice_share_tokens") {
            return { data: filterTokens()[0] || null, error: null };
          }
          return { data: null, error: null };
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

  for (const rel of ["../middleware/authMiddleware", "../routes/sales", "../routes/publicBills"]) {
    delete require.cache[require.resolve(rel)];
  }

  const publicBills = require("../routes/publicBills");
  publicBills.publicBillHits.clear();

  const app = express();
  app.use(express.json());
  app.use("/api/sales", require("../routes/sales"));
  app.use("/api/public", publicBills);

  return { app, inserted, updated, tokens, publicBills };
}

async function request(app, method, url, { auth = true, headers = {} } = {}) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}${url}`, {
      method,
      headers: {
        ...(auth ? { Authorization: "Bearer good-token" } : {}),
        ...headers,
      },
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { json = null; }
    return { status: res.status, json, text, headers: res.headers };
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("WhatsApp share: creates hashed token + audit log, serves public bill, and rejects expired/revoked links", async () => {
  const tokens = [];
  const sale = {
    id: SALE_ID,
    branch_id: BRANCH_A,
    invoice_number: "MT-0042",
    invoice_date: "2026-12-12T10:00:00.000Z",
    customer_name: "Aarav",
    customer_mobile: "9876543210",
    payment_method: "upi",
    subtotal: 1000,
    discount_amount: 0,
    gst_enabled: false,
    gst_rate: 0,
    gst_amount: 0,
    grand_total: 1000,
    status: "completed",
    cancellation_reason: "Customer changed mind",
  };

  const ctx = setupShareApp({
    profile: { id: "admin-1", role: "admin", branch_id: BRANCH_A, is_active: true },
    sale,
    tokens,
  });

  // 1. Create share link (must use APP_PUBLIC_URL, never Host header)
  const prevAppUrl = process.env.APP_PUBLIC_URL;
  process.env.APP_PUBLIC_URL = "https://shop.mobiletouch.example";
  const shareRes = await request(ctx.app, "POST", `/api/sales/${SALE_ID}/share`, {
    headers: { Host: "evil-attacker.example" },
  });
  process.env.APP_PUBLIC_URL = prevAppUrl || "";
  assert.equal(shareRes.status, 201);
  assert.ok(shareRes.json.data.share_url.startsWith("https://shop.mobiletouch.example/bill/"));
  assert.ok(!shareRes.json.data.share_url.includes("evil-attacker"));
  const rawToken = shareRes.json.data.share_path.replace("/bill/", "");
  assert.notEqual(tokens[0].token_hash, rawToken);
  assert.ok(ctx.inserted.some((i) => i.table === "audit_logs" && i.payload.action === "invoice_share_created"));

  // 2. If the bill is later cancelled, public view shows cancelled status AND creating new share links returns 400
  sale.status = "cancelled";
  const cancelledShareRes = await request(ctx.app, "POST", `/api/sales/${SALE_ID}/share`);
  assert.equal(cancelledShareRes.status, 400);

  // Public view works without auth, masks mobile to last 4 digits, includes cancellation status, no cost/staff fields
  const pubRes = await request(ctx.app, "GET", `/api/public/bill/${rawToken}`, { auth: false });
  assert.equal(pubRes.status, 200);
  assert.equal(pubRes.json.data.sale.invoice_number, "MT-0042");
  assert.equal(pubRes.json.data.sale.customer_mobile, "******3210");
  assert.equal(pubRes.json.data.sale.status, "cancelled");
  assert.equal(pubRes.json.data.sale.created_by, undefined);
  assert.equal(pubRes.json.data.items[0].purchase_price, undefined);

  // 3. Revoke share link -> public view returns 410 "This link has expired." with no bill data
  const revokeRes = await request(ctx.app, "POST", `/api/sales/${SALE_ID}/revoke-share`);
  assert.equal(revokeRes.status, 200);
  assert.ok(ctx.inserted.some((i) => i.table === "audit_logs" && i.payload.action === "invoice_share_revoked"));

  const afterRevoke = await request(ctx.app, "GET", `/api/public/bill/${rawToken}`, { auth: false });
  assert.equal(afterRevoke.status, 410);
  assert.equal(afterRevoke.json.message, "This link has expired.");
  assert.equal(afterRevoke.json.data, null);

  // 4. Expired token -> 410
  const expiredRaw = "expired_token_123456789012345";
  tokens.push({
    id: "t-exp",
    sale_id: SALE_ID,
    branch_id: BRANCH_A,
    token_hash: ctx.publicBills.hashShareToken(expiredRaw),
    expires_at: "2020-01-01T00:00:00.000Z",
    revoked_at: null,
  });
  const expiredRes = await request(ctx.app, "GET", `/api/public/bill/${expiredRaw}`, { auth: false });
  assert.equal(expiredRes.status, 410);
});

test("WhatsApp share: branch scope enforced and staff cannot revoke; public endpoint rate-limited", async () => {
  const staffCtx = setupShareApp({
    profile: { id: "staff-1", role: "staff", branch_id: BRANCH_A, is_active: true },
    sale: { id: SALE_ID, branch_id: BRANCH_B, invoice_number: "MT-0099" },
  });

  // Staff blocked from sharing another branch's bill
  assert.equal((await request(staffCtx.app, "POST", `/api/sales/${SALE_ID}/share`)).status, 403);
  // Staff blocked from revoking share links
  assert.equal((await request(staffCtx.app, "POST", `/api/sales/${SALE_ID}/revoke-share`)).status, 403);

  // Public rate limit (61st request -> 429)
  staffCtx.publicBills.publicBillHits.set("::ffff:127.0.0.1", { count: 60, resetAt: Date.now() + 60000 });
  staffCtx.publicBills.publicBillHits.set("127.0.0.1", { count: 60, resetAt: Date.now() + 60000 });
  const rateRes = await request(staffCtx.app, "GET", "/api/public/bill/some_valid_looking_token_12345", { auth: false });
  assert.equal(rateRes.status, 429);
});

test("SERVE_WEB=true serves index.html for /bill/:token deep links with X-Robots-Tag and Referrer-Policy", async () => {
  const prevServeWeb = process.env.SERVE_WEB;
  process.env.SERVE_WEB = "true";
  const indexPath = path.resolve(__dirname, "../index.js");
  delete require.cache[indexPath];
  const app = require("../index.js");
  process.env.SERVE_WEB = prevServeWeb || "";

  const res = await request(app, "GET", "/bill/deep_link_token_1234567890", { auth: false });
  assert.equal(res.status, 200);
  assert.match(res.text, /<div id="root">/i);
  assert.equal(res.headers.get("x-robots-tag"), "noindex");
  assert.equal(res.headers.get("referrer-policy"), "no-referrer");
});

test("GET /api/public/bill/:token falls back cleanly if sales.gst_rate column is not yet migrated", async () => {
  const supabasePath = path.resolve(__dirname, "../supabase.js");
  const nativeSessionsPath = path.resolve(__dirname, "../nativeSessions.js");
  const rawToken = "valid_fallback_token_1234567890";
  const publicBillsTemp = require("../routes/publicBills");
  const tokenHash = publicBillsTemp.hashShareToken(rawToken);

  const mockSupabase = {
    from(table) {
      let selectedCols = "";
      const chain = {
        select(cols) { selectedCols = cols || ""; return chain; },
        eq() { return chain; },
        order() { return chain; },
        then(resolve, reject) {
          if (table === "sale_items") {
            return Promise.resolve({
              data: [{ quantity: 2, selling_price: 500, line_total: 1000, warranty_enabled: false, serial_number: null, serial_numbers: [], products: { product_name: "Cable", product_code: "CAB-1" } }],
              error: null,
            }).then(resolve, reject);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve, reject);
        },
        async maybeSingle() {
          if (table === "invoice_share_tokens") {
            return {
              data: {
                id: "t1",
                token_hash: tokenHash,
                sale_id: SALE_ID,
                branch_id: BRANCH_A,
                expires_at: "2099-01-01T00:00:00.000Z",
                revoked_at: null,
              },
              error: null,
            };
          }
          if (table === "sales") {
            if (selectedCols.includes("gst_rate")) {
              return { data: null, error: { code: "42703", message: "column sales.gst_rate does not exist" } };
            }
            return {
              data: {
                invoice_number: "MT-0005",
                invoice_date: "2026-12-12T10:00:00.000Z",
                customer_name: "Kiran",
                customer_mobile: "9876501234",
                payment_method: "cash",
                subtotal: 1000,
                discount_amount: 0,
                gst_enabled: false,
                gst_amount: 0,
                grand_total: 1000,
                status: "completed",
                cancellation_reason: null,
              },
              error: null,
            };
          }
          if (table === "branches") {
            return { data: { branch_name: "Main", branch_code: "BR1" }, error: null };
          }
          return { data: null, error: null };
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
  delete require.cache[require.resolve("../routes/publicBills")];
  const publicBills = require("../routes/publicBills");
  publicBills.publicBillHits.clear();
  assert.ok(tokenHash);

  const app = express();
  app.use("/api/public", publicBills);

  const res = await request(app, "GET", `/api/public/bill/${rawToken}`, { auth: false });
  assert.equal(res.status, 200);
  assert.equal(res.json.data.sale.invoice_number, "MT-0005");
  assert.equal(res.json.data.sale.customer_mobile, "******1234");
});

test("API refuses to start in production when CORS_ORIGINS is empty", () => {
  const { spawnSync } = require("node:child_process");
  const path = require("node:path");
  const indexPath = path.resolve(__dirname, "../index.js");

  const result = spawnSync(process.execPath, [indexPath], {
    env: {
      ...process.env,
      NODE_ENV: "production",
      CORS_ORIGINS: "",
    },
    encoding: "utf8",
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr || "", /CORS_ORIGINS/);
});

test("Helmet sets Content-Security-Policy and X-Frame-Options: DENY", async () => {
  const http = require("node:http");
  const app = require("../index");
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

  try {
    const port = server.address().port;
    const response = await fetch(`http://127.0.0.1:${port}/api/health`);
    const csp = response.headers.get("content-security-policy") || "";
    const xFrameOptions = response.headers.get("x-frame-options") || "";

    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /script-src 'self'/);
    assert.equal(xFrameOptions.toUpperCase(), "DENY");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
