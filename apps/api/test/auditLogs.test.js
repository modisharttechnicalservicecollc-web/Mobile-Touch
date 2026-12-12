const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const http = require("node:http");
const path = require("node:path");

const BRANCH_A = "11111111-1111-4111-8111-111111111111";
const USER_A = "aaaa1111-1111-4111-8111-111111111111";

function setupAuditApp({ profile, logs = [] }) {
  const supabasePath = path.resolve(__dirname, "../supabase.js");
  const nativeSessionsPath = path.resolve(__dirname, "../nativeSessions.js");

  function filterRows(table, filters) {
    if (table === "profiles") return [profile];
    if (table === "branches") return [{ id: BRANCH_A, branch_code: "BR1", branch_name: "Main" }];
    if (table !== "audit_logs") return [];

    return logs.filter((row) =>
      filters.every(({ type, col, val }) => {
        const field = row[col];
        if (type === "eq") return field === val;
        if (type === "gte") return String(field) >= String(val);
        if (type === "lt") return String(field) < String(val);
        return true;
      })
    );
  }

  const mockSupabase = {
    auth: {
      async getUser(token) {
        if (token === "good-token") {
          return { data: { user: { id: profile.id, email: "owner@shop.local" } }, error: null };
        }
        return { data: { user: null }, error: new Error("invalid") };
      },
    },
    from(table) {
      const filters = [];
      let rangeBounds = null;
      const chain = {
        select() { return chain; },
        eq(col, val) { filters.push({ type: "eq", col, val }); return chain; },
        gte(col, val) { filters.push({ type: "gte", col, val }); return chain; },
        lt(col, val) { filters.push({ type: "lt", col, val }); return chain; },
        order() { return chain; },
        limit() { return chain; },
        range(fromIdx, toIdx) { rangeBounds = [fromIdx, toIdx]; return chain; },
        then(resolve, reject) {
          const allMatching = filterRows(table, filters);
          const count = allMatching.length;
          const data = rangeBounds
            ? allMatching.slice(rangeBounds[0], rangeBounds[1] + 1)
            : allMatching;
          return Promise.resolve({ data, count, error: null }).then(resolve, reject);
        },
        async single() {
          const data = filterRows(table, filters);
          return { data: data[0] || null, error: null };
        },
        async maybeSingle() {
          const data = filterRows(table, filters);
          return { data: data[0] || null, error: null };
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
    exports: {
      getNativePool() { throw new Error("Not used"); },
      async getNativeSession() { return null; },
    },
  };

  for (const rel of ["../middleware/authMiddleware", "../routes/auditLogs"]) {
    delete require.cache[require.resolve(rel)];
  }

  const auditLogsRoutes = require("../routes/auditLogs");
  const app = express();
  app.use(express.json());
  app.use("/api/audit-logs", auditLogsRoutes);
  return app;
}

async function request(app, method, url) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}${url}`, {
      method,
      headers: { Authorization: "Bearer good-token" },
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { json = null; }
    return { status: res.status, json };
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("Audit logs: owner can read and filter; admin and staff are blocked (403)", async () => {
  const sampleLogs = [
    {
      id: "log-1",
      branch_id: BRANCH_A,
      user_id: USER_A,
      action: "cash_closing_submitted",
      table_name: "cash_closings",
      record_id: "rec-1",
      details: { variance: 0 },
      created_at: "2026-12-11T10:00:00.000Z",
    },
    {
      id: "log-2",
      branch_id: BRANCH_A,
      user_id: USER_A,
      action: "invoice_reprinted",
      table_name: "sales",
      record_id: "rec-2",
      details: { invoice_number: "MT-0001" },
      created_at: "2026-12-10T10:00:00.000Z",
    },
  ];

  const adminApp = setupAuditApp({
    profile: { id: USER_A, role: "admin", branch_id: BRANCH_A, is_active: true },
    logs: sampleLogs,
  });
  assert.equal((await request(adminApp, "GET", "/api/audit-logs")).status, 403);

  const staffApp = setupAuditApp({
    profile: { id: USER_A, role: "staff", branch_id: BRANCH_A, is_active: true },
    logs: sampleLogs,
  });
  assert.equal((await request(staffApp, "GET", "/api/audit-logs")).status, 403);

  const ownerApp = setupAuditApp({
    profile: { id: USER_A, role: "owner", branch_id: BRANCH_A, is_active: true },
    logs: sampleLogs,
  });
  const allRes = await request(ownerApp, "GET", "/api/audit-logs");
  assert.equal(allRes.status, 200);
  assert.equal(allRes.json.data.logs.length, 2);

  const filteredRes = await request(
    ownerApp,
    "GET",
    `/api/audit-logs?branch_id=${BRANCH_A}&user_id=${USER_A}&action=cash_closing_submitted&from=2026-12-11&to=2026-12-11`
  );
  assert.equal(filteredRes.status, 200);
  assert.equal(filteredRes.json.data.logs.length, 1);
  assert.equal(filteredRes.json.data.logs[0].action, "cash_closing_submitted");

  // Read-only check
  const postRes = await request(ownerApp, "POST", "/api/audit-logs");
  assert.equal(postRes.status, 404);
});

test("Audit logs: paginates with page, page_size (default 50, max 200), total and total_pages", async () => {
  const manyLogs = Array.from({ length: 65 }, (_, index) => ({
    id: `log-${index + 1}`,
    branch_id: BRANCH_A,
    user_id: USER_A,
    action: "invoice_reprinted",
    table_name: "sales",
    record_id: `rec-${index + 1}`,
    details: null,
    created_at: new Date(Date.UTC(2026, 11, 11, 10, 0, 65 - index)).toISOString(),
  }));

  const ownerApp = setupAuditApp({
    profile: { id: USER_A, role: "owner", branch_id: BRANCH_A, is_active: true },
    logs: manyLogs,
  });

  const page1 = await request(ownerApp, "GET", "/api/audit-logs");
  assert.equal(page1.status, 200);
  assert.equal(page1.json.data.page, 1);
  assert.equal(page1.json.data.page_size, 50);
  assert.equal(page1.json.data.total, 65);
  assert.equal(page1.json.data.total_pages, 2);
  assert.equal(page1.json.data.logs.length, 50);
  assert.equal(page1.json.data.logs[0].id, "log-1");

  const page2 = await request(ownerApp, "GET", "/api/audit-logs?page=2");
  assert.equal(page2.status, 200);
  assert.equal(page2.json.data.page, 2);
  assert.equal(page2.json.data.logs.length, 15);
  assert.equal(page2.json.data.logs[0].id, "log-51");

  const capped = await request(ownerApp, "GET", "/api/audit-logs?page_size=999");
  assert.equal(capped.status, 200);
  assert.equal(capped.json.data.page_size, 200);
});
