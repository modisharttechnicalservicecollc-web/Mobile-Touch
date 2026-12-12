const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const http = require("node:http");
const path = require("node:path");

const { constantTimeEqual, renderDailySummaryHtml } = require("../utils/dailySummary");

const BRANCH_A = "11111111-1111-4111-8111-111111111111";

test("dailySummary: constantTimeEqual validates secrets securely", () => {
  assert.equal(constantTimeEqual("my-secret-123", "my-secret-123"), true);
  assert.equal(constantTimeEqual("my-secret-123", "my-secret-124"), false);
  assert.equal(constantTimeEqual("", "my-secret-123"), false);
  assert.equal(constantTimeEqual("short", "longer-secret"), false);
});

test("dailySummary: renderDailySummaryHtml renders branch stats and APP_PUBLIC_URL", () => {
  const prevUrl = process.env.APP_PUBLIC_URL;
  process.env.APP_PUBLIC_URL = "https://app.mobiletouch.example";
  const html = renderDailySummaryHtml(
    {
      date: "2026-12-11",
      timezone: "Asia/Kolkata",
      branches: [
        {
          branch_id: BRANCH_A,
          branch_code: "BR1",
          branch_name: "Main Branch",
          bills: 12,
          sales: 24500,
          payment_split: { cash: 10000, upi: 12000, card: 2500, other: 0 },
          cancellations_count: 1,
          cancellations_total: 500,
          closing_submitted: true,
          closing_variance: -50,
          low_stock_count: 3,
          out_of_stock_count: 1,
        },
      ],
    },
    { isTest: true }
  );
  process.env.APP_PUBLIC_URL = prevUrl || "";

  assert.match(html, /Main Branch/);
  assert.match(html, /2026-12-11/);
  assert.match(html, /Submitted/);
  assert.match(html, /Low: 3 \/ Out: 1/);
  assert.match(html, /https:\/\/app\.mobiletouch\.example/);
});

test("POST /api/reports/daily-summary checks CRON_SECRET and /test requires owner", async () => {
  const supabasePath = path.resolve(__dirname, "../supabase.js");
  const nativeSessionsPath = path.resolve(__dirname, "../nativeSessions.js");
  let roleToReturn = "admin";

  const mockSupabase = {
    auth: {
      async getUser(token) {
        if (token === "good-token") {
          return { data: { user: { id: "u-1", email: "u@shop.local" } }, error: null };
        }
        return { data: { user: null }, error: new Error("invalid") };
      },
    },
    from(table) {
      const chain = {
        select() { return chain; },
        eq() { return chain; },
        gte() { return chain; },
        lt() { return chain; },
        order() { return chain; },
        then(resolve, reject) {
          if (table === "branches") {
            return Promise.resolve({
              data: [{ id: BRANCH_A, branch_code: "BR1", branch_name: "Main" }],
              error: null,
            }).then(resolve, reject);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve, reject);
        },
        async single() {
          return { data: { id: "u-1", role: roleToReturn, branch_id: BRANCH_A, is_active: true }, error: null };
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

  for (const rel of ["../middleware/authMiddleware", "../utils/dailySummary", "../routes/reports"]) {
    delete require.cache[require.resolve(rel)];
  }

  const app = express();
  app.use(express.json());
  app.use("/api/reports", require("../routes/reports"));

  const origFetch = global.fetch;
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  const prevCron = process.env.CRON_SECRET;
  const prevKey = process.env.EMAIL_API_KEY;
  const prevTo = process.env.OWNER_REPORT_EMAIL;
  const prevFrom = process.env.EMAIL_FROM;

  process.env.CRON_SECRET = "super-cron-secret";
  process.env.EMAIL_API_KEY = "re_test_key";
  process.env.OWNER_REPORT_EMAIL = "owner@shop.local";
  process.env.EMAIL_FROM = "reports@shop.local";

  let emailCalls = 0;
  global.fetch = async (url, init) => {
    if (String(url).startsWith(`http://127.0.0.1:${port}`)) {
      return origFetch(url, init);
    }
    emailCalls += 1;
    return { ok: true, status: 200, async text() { return "{}"; } };
  };

  try {
    // Missing/wrong secret -> 401
    const badRes = await origFetch(`http://127.0.0.1:${port}/api/reports/daily-summary`, {
      method: "POST",
      headers: { "x-cron-secret": "wrong" },
    });
    assert.equal(badRes.status, 401);

    // Valid secret -> 200 & sends email
    const okRes = await origFetch(`http://127.0.0.1:${port}/api/reports/daily-summary`, {
      method: "POST",
      headers: { "x-cron-secret": "super-cron-secret" },
    });
    assert.equal(okRes.status, 200);
    assert.equal(emailCalls, 1);

    // Admin blocked from /test -> 403
    roleToReturn = "admin";
    const adminTest = await origFetch(`http://127.0.0.1:${port}/api/reports/daily-summary/test`, {
      method: "POST",
      headers: { Authorization: "Bearer good-token" },
    });
    assert.equal(adminTest.status, 403);

    // Owner allowed on /test -> 200 & sends email
    roleToReturn = "owner";
    const ownerTest = await origFetch(`http://127.0.0.1:${port}/api/reports/daily-summary/test`, {
      method: "POST",
      headers: { Authorization: "Bearer good-token" },
    });
    assert.equal(ownerTest.status, 200);
    assert.equal(emailCalls, 2);
  } finally {
    global.fetch = origFetch;
    process.env.CRON_SECRET = prevCron || "";
    process.env.EMAIL_API_KEY = prevKey || "";
    process.env.OWNER_REPORT_EMAIL = prevTo || "";
    process.env.EMAIL_FROM = prevFrom || "";
    await new Promise((resolve) => server.close(resolve));
  }
});
