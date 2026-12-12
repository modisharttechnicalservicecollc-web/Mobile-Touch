const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const http = require("node:http");
const path = require("node:path");

const BRANCH_A = "11111111-1111-4111-8111-111111111111";
const BRANCH_B = "22222222-2222-4222-8222-222222222222";
const CLOSING_ID = "55555555-5555-4555-8555-555555555555";
const OLD_SALE_ID = "66666666-6666-4666-8666-666666666666";

function setupCashClosingApp({
  profile,
  sales = [],
  expenses = [],
  closings = [],
  branches = [{ id: BRANCH_A, branch_code: "BR1", branch_name: "Main", is_active: true }],
  rpcImpl,
}) {
  const supabasePath = path.resolve(__dirname, "../supabase.js");
  const nativeSessionsPath = path.resolve(__dirname, "../nativeSessions.js");
  const inserted = [];
  const updated = [];

  function filterRows(table, filters) {
    let rows = [];
    if (table === "sales") rows = [...sales];
    else if (table === "expenses") rows = [...expenses];
    else if (table === "cash_closings") rows = [...closings];
    else if (table === "branches") rows = [...branches];
    else if (table === "profiles") rows = [profile];

    return rows.filter((row) =>
      filters.every(({ type, col, val }) => {
        const field = row[col];
        if (type === "eq") return field === val;
        if (type === "gte") return field !== null && field !== undefined && String(field) >= String(val);
        if (type === "lt") return field !== null && field !== undefined && String(field) < String(val);
        if (type === "lte") return field !== null && field !== undefined && String(field) <= String(val);
        return true;
      })
    );
  }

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
      const filters = [];
      let pendingInsert = null;
      let pendingUpdate = null;
      let rangeBounds = null;

      const chain = {
        select() { return chain; },
        eq(col, val) { filters.push({ type: "eq", col, val }); return chain; },
        gte(col, val) { filters.push({ type: "gte", col, val }); return chain; },
        lt(col, val) { filters.push({ type: "lt", col, val }); return chain; },
        lte(col, val) { filters.push({ type: "lte", col, val }); return chain; },
        order() { return chain; },
        limit() { return chain; },
        range(fromIdx, toIdx) { rangeBounds = [fromIdx, toIdx]; return chain; },
        insert(payload) {
          const row = { id: CLOSING_ID, ...payload };
          inserted.push({ table, payload: row });
          pendingInsert = row;
          return chain;
        },
        update(payload) {
          updated.push({ table, payload });
          pendingUpdate = payload;
          return chain;
        },
        then(resolve, reject) {
          if (pendingInsert) {
            return Promise.resolve({ data: pendingInsert, error: null }).then(resolve, reject);
          }
          if (pendingUpdate) {
            const base = filterRows(table, filters)[0] || {};
            return Promise.resolve({ data: { ...base, ...pendingUpdate }, error: null }).then(resolve, reject);
          }
          const allData = filterRows(table, filters);
          const data = rangeBounds ? allData.slice(rangeBounds[0], rangeBounds[1] + 1) : allData;
          return Promise.resolve({ data, count: allData.length, error: null }).then(resolve, reject);
        },
        async single() {
          if (pendingInsert) return { data: pendingInsert, error: null };
          if (pendingUpdate) {
            const base = filterRows(table, filters)[0] || {};
            return { data: { ...base, ...pendingUpdate }, error: null };
          }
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
    async rpc(name, params) {
      if (rpcImpl) return rpcImpl(name, params);
      return { data: null, error: null };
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

  for (const rel of ["../middleware/authMiddleware", "../routes/cashClosings", "../routes/sales", "../routes/expenses"]) {
    delete require.cache[require.resolve(rel)];
  }

  const cashClosingsRoutes = require("../routes/cashClosings");
  const salesRoutes = require("../routes/sales");
  const expensesRoutes = require("../routes/expenses");
  const app = express();
  app.use(express.json());
  app.use("/api/cash-closings", cashClosingsRoutes);
  app.use("/api/sales", salesRoutes);
  app.use("/api/expenses", expensesRoutes);

  return { app, inserted, updated };
}

async function request(app, method, url, { token = "good-token", body } = {}) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}${url}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    return { status: res.status, json };
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("Cash closing: cross-day cancellation reduces expected cash (even below zero)", async () => {
  const { app, inserted } = setupCashClosingApp({
    profile: { id: "owner-1", role: "owner", branch_id: BRANCH_A, is_active: true },
    sales: [
      {
        id: OLD_SALE_ID,
        branch_id: BRANCH_A,
        grand_total: 500,
        payment_method: "cash",
        status: "cancelled",
        invoice_date: "2026-12-10T10:00:00.000Z",
        cancelled_at: "2026-12-11T08:00:00.000Z",
      },
    ],
    expenses: [],
  });

  const summary = await request(
    app,
    "GET",
    `/api/cash-closings/summary?branch_id=${BRANCH_A}&date=2026-12-11`
  );
  assert.equal(summary.status, 200);
  assert.equal(summary.json.data.live_summary.cash_sales_total, 0);
  assert.equal(summary.json.data.live_summary.cash_refunds_total, 500);

  // Opening float 200 - 500 refund = -300 expected cash
  const submit = await request(app, "POST", "/api/cash-closings", {
    body: {
      branch_id: BRANCH_A,
      closing_date: "2026-12-11",
      opening_float: 200,
      counted_cash: 0,
      cash_left_in_drawer: 0,
      cash_handed_over: 0,
      notes: "Refunded yesterday cash bill",
    },
  });
  assert.equal(submit.status, 201);
  assert.equal(Number(submit.json.data.closing.expected_cash), -300);
  assert.equal(Number(submit.json.data.closing.variance), 300);
  assert.ok(inserted.some((entry) => entry.table === "audit_logs" && entry.payload.action === "cash_closing_submitted"));
});

test("Cash closing: UPI sales appear in payment_breakdown but are excluded from expected cash", async () => {
  const { app } = setupCashClosingApp({
    profile: { id: "owner-1", role: "owner", branch_id: BRANCH_A, is_active: true },
    sales: [
      {
        id: "s-cash",
        branch_id: BRANCH_A,
        grand_total: 1000,
        payment_method: "cash",
        status: "completed",
        invoice_date: "2026-12-11T06:00:00.000Z",
      },
      {
        id: "s-upi",
        branch_id: BRANCH_A,
        grand_total: 2500,
        payment_method: "upi",
        status: "completed",
        invoice_date: "2026-12-11T07:00:00.000Z",
      },
    ],
    expenses: [
      { id: "e-cash", branch_id: BRANCH_A, amount: 150, payment_method: "cash", expense_date: "2026-12-11" },
      { id: "e-upi", branch_id: BRANCH_A, amount: 400, payment_method: "upi", expense_date: "2026-12-11" },
    ],
  });

  const summary = await request(
    app,
    "GET",
    `/api/cash-closings/summary?branch_id=${BRANCH_A}&date=2026-12-11`
  );
  assert.equal(summary.status, 200);
  assert.equal(summary.json.data.live_summary.cash_sales_total, 1000);
  assert.equal(summary.json.data.live_summary.cash_expenses_total, 150);
  assert.equal(summary.json.data.live_summary.payment_breakdown.cash, 1000);
  assert.equal(summary.json.data.live_summary.payment_breakdown.upi, 2500);
});

test("Cash closing: non-zero variance requires a note", async () => {
  const { app } = setupCashClosingApp({
    profile: { id: "admin-1", role: "admin", branch_id: BRANCH_A, is_active: true },
    sales: [
      {
        id: "s-cash",
        branch_id: BRANCH_A,
        grand_total: 1000,
        payment_method: "cash",
        status: "completed",
        invoice_date: "2026-12-11T06:00:00.000Z",
      },
    ],
  });

  const res = await request(app, "POST", "/api/cash-closings", {
    body: {
      branch_id: BRANCH_A,
      closing_date: "2026-12-11",
      opening_float: 0,
      counted_cash: 950,
      cash_left_in_drawer: 200,
      cash_handed_over: 750,
      notes: "",
    },
  });
  assert.equal(res.status, 400);
  assert.match(res.json.message, /note/i);
});

test("Cash closing: admin is blocked from another branch", async () => {
  const { app } = setupCashClosingApp({
    profile: { id: "admin-1", role: "admin", branch_id: BRANCH_A, is_active: true },
  });

  const summaryRes = await request(
    app,
    "GET",
    `/api/cash-closings/summary?branch_id=${BRANCH_B}&date=2026-12-11`
  );
  assert.equal(summaryRes.status, 403);

  const postRes = await request(app, "POST", "/api/cash-closings", {
    body: {
      branch_id: BRANCH_B,
      closing_date: "2026-12-11",
      opening_float: 0,
      counted_cash: 0,
      cash_left_in_drawer: 0,
      cash_handed_over: 0,
    },
  });
  assert.equal(postRes.status, 403);
});

test("Cash closing: 00:30 IST sale belongs to the IST business date (not previous UTC date)", async () => {
  // 2026-12-11 00:30:00 IST == 2026-12-10 19:00:00 UTC
  const { app } = setupCashClosingApp({
    profile: { id: "owner-1", role: "owner", branch_id: BRANCH_A, is_active: true },
    sales: [
      {
        id: "s-ist",
        branch_id: BRANCH_A,
        grand_total: 750,
        payment_method: "cash",
        status: "completed",
        invoice_date: "2026-12-10T19:00:00.000Z",
      },
    ],
  });

  const dec10 = await request(
    app,
    "GET",
    `/api/cash-closings/summary?branch_id=${BRANCH_A}&date=2026-12-10`
  );
  assert.equal(dec10.status, 200);
  assert.equal(dec10.json.data.live_summary.cash_sales_total, 0);

  const dec11 = await request(
    app,
    "GET",
    `/api/cash-closings/summary?branch_id=${BRANCH_A}&date=2026-12-11`
  );
  assert.equal(dec11.status, 200);
  assert.equal(dec11.json.data.live_summary.cash_sales_total, 750);
});

test("Cash closing: owner edit is audited with old/new values; admin cannot edit", async () => {
  const existingClosing = {
    id: CLOSING_ID,
    branch_id: BRANCH_A,
    closing_date: "2026-12-11",
    opening_float: 100,
    counted_cash: 1100,
    cash_left_in_drawer: 100,
    cash_handed_over: 1000,
    expected_cash: 1100,
    variance: 0,
    cash_sales_total: 1000,
    cash_refunds_total: 0,
    cash_expenses_total: 0,
    snapshot_sale_count: 1,
    snapshot_cancelled_count: 0,
    snapshot_expense_count: 0,
    notes: null,
  };

  const adminCtx = setupCashClosingApp({
    profile: { id: "admin-1", role: "admin", branch_id: BRANCH_A, is_active: true },
    closings: [existingClosing],
  });
  const adminPut = await request(adminCtx.app, "PUT", `/api/cash-closings/${CLOSING_ID}`, {
    body: {
      opening_float: 100,
      counted_cash: 1050,
      cash_left_in_drawer: 100,
      cash_handed_over: 950,
      notes: "Trying to edit",
    },
  });
  assert.equal(adminPut.status, 403);

  const ownerCtx = setupCashClosingApp({
    profile: { id: "owner-1", role: "owner", branch_id: BRANCH_A, is_active: true },
    closings: [existingClosing],
  });
  const ownerPut = await request(ownerCtx.app, "PUT", `/api/cash-closings/${CLOSING_ID}`, {
    body: {
      opening_float: 100,
      counted_cash: 1050,
      cash_left_in_drawer: 100,
      cash_handed_over: 950,
      notes: "Recounted drawer",
    },
  });
  assert.equal(ownerPut.status, 200);
  const auditEntry = ownerCtx.inserted.find(
    (entry) => entry.table === "audit_logs" && entry.payload.action === "cash_closing_updated"
  );
  assert.ok(auditEntry);
  assert.equal(auditEntry.payload.details.old_values.counted_cash, 1100);
  assert.equal(auditEntry.payload.details.new_values.counted_cash, 1050);
  assert.equal(auditEntry.payload.details.new_values.variance, -50);
});

test("Sales: cancelling an earlier-day cash bill still succeeds", async () => {
  let calledRpc = null;
  const { app } = setupCashClosingApp({
    profile: { id: "admin-1", role: "admin", branch_id: BRANCH_A, is_active: true },
    sales: [
      {
        id: OLD_SALE_ID,
        branch_id: BRANCH_A,
        payment_method: "cash",
        status: "completed",
        invoice_date: "2026-12-01T10:00:00.000Z",
      },
    ],
    rpcImpl(name, params) {
      calledRpc = { name, params };
      return { data: { success: true, sale_id: OLD_SALE_ID, status: "cancelled" }, error: null };
    },
  });

  const res = await request(app, "POST", `/api/sales/${OLD_SALE_ID}/cancel`, {
    body: { reason: "Customer returned defective item" },
  });
  assert.equal(res.status, 200);
  assert.equal(calledRpc.name, "cancel_sale_transaction");
  assert.equal(calledRpc.params.p_sale_id, OLD_SALE_ID);
});

test("Expenses: non-owner cannot add expense on a closed day; owner can and triggers changed_after_closing", async () => {
  const closedClosing = {
    id: CLOSING_ID,
    branch_id: BRANCH_A,
    closing_date: "2026-12-11",
    opening_float: 0,
    counted_cash: 1000,
    cash_left_in_drawer: 0,
    cash_handed_over: 1000,
    expected_cash: 1000,
    variance: 0,
    cash_sales_total: 1000,
    cash_refunds_total: 0,
    cash_expenses_total: 0,
    snapshot_sale_count: 1,
    snapshot_cancelled_count: 0,
    snapshot_expense_count: 0,
  };

  const adminCtx = setupCashClosingApp({
    profile: { id: "admin-1", role: "admin", branch_id: BRANCH_A, is_active: true },
    closings: [closedClosing],
  });

  const adminRes = await request(adminCtx.app, "POST", "/api/expenses", {
    body: {
      branch_id: BRANCH_A,
      expense_title: "Tea & snacks",
      amount: 50,
      expense_date: "2026-12-11",
      payment_method: "cash",
    },
  });
  assert.equal(adminRes.status, 403);
  assert.match(adminRes.json.message, /already has a cash closing/i);

  const expensesList = [];
  const ownerCtx = setupCashClosingApp({
    profile: { id: "owner-1", role: "owner", branch_id: BRANCH_A, is_active: true },
    sales: [
      {
        id: "s-1",
        branch_id: BRANCH_A,
        grand_total: 1000,
        payment_method: "cash",
        status: "completed",
        invoice_date: "2026-12-11T06:00:00.000Z",
      },
    ],
    expenses: expensesList,
    closings: [closedClosing],
  });

  const ownerRes = await request(ownerCtx.app, "POST", "/api/expenses", {
    body: {
      branch_id: BRANCH_A,
      expense_title: "Owner late adjustment",
      amount: 100,
      expense_date: "2026-12-11",
      payment_method: "cash",
    },
  });
  assert.equal(ownerRes.status, 201);
  expensesList.push({
    id: "e-new",
    branch_id: BRANCH_A,
    expense_title: "Owner late adjustment",
    amount: 100,
    expense_date: "2026-12-11",
    payment_method: "cash",
  });

  const summaryRes = await request(
    ownerCtx.app,
    "GET",
    `/api/cash-closings/summary?branch_id=${BRANCH_A}&date=2026-12-11`
  );
  assert.equal(summaryRes.status, 200);
  assert.equal(summaryRes.json.data.changed_after_closing, true);
});

test("Cash closing: blocks future dates and warns on earlier unclosed days", async () => {
  const { getBusinessDayBounds } = require("../utils/businessTime");
  const { date: todayDate } = getBusinessDayBounds();
  const [y, m, d] = todayDate.split("-").map(Number);
  const futureDate = new Date(Date.UTC(y, m - 1, d + 2)).toISOString().slice(0, 10);
  const earlierDate = new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);

  const { app } = setupCashClosingApp({
    profile: { id: "owner-1", role: "owner", branch_id: BRANCH_A, is_active: true },
    expenses: [
      {
        id: "e-earlier",
        branch_id: BRANCH_A,
        expense_title: "Yesterday courier",
        amount: 75,
        expense_date: earlierDate,
        payment_method: "cash",
      },
    ],
    closings: [],
  });

  const postFuture = await request(app, "POST", "/api/cash-closings", {
    body: {
      branch_id: BRANCH_A,
      closing_date: futureDate,
      opening_float: 0,
      counted_cash: 0,
      cash_left_in_drawer: 0,
      cash_handed_over: 0,
    },
  });
  assert.equal(postFuture.status, 400);
  assert.match(postFuture.json.message, /future date/i);

  const summaryToday = await request(
    app,
    "GET",
    `/api/cash-closings/summary?branch_id=${BRANCH_A}&date=${todayDate}`
  );
  assert.equal(summaryToday.status, 200);
  assert.equal(summaryToday.json.data.is_future_date, false);
  assert.ok(summaryToday.json.data.earlier_unclosed_days.includes(earlierDate));
});

test("Cash closing: lists NULL payment_method expenses as unknown_method_expenses outside expected cash", async () => {
  const { app } = setupCashClosingApp({
    profile: { id: "owner-1", role: "owner", branch_id: BRANCH_A, is_active: true },
    expenses: [
      {
        id: "e-cash",
        branch_id: BRANCH_A,
        expense_title: "Stationery",
        amount: 50,
        expense_date: "2026-12-11",
        payment_method: "cash",
      },
      {
        id: "e-null",
        branch_id: BRANCH_A,
        expense_title: "Legacy Rent",
        amount: 2000,
        expense_date: "2026-12-11",
        payment_method: null,
      },
    ],
  });

  const res = await request(
    app,
    "GET",
    `/api/cash-closings/summary?branch_id=${BRANCH_A}&date=2026-12-11`
  );
  assert.equal(res.status, 200);
  assert.equal(res.json.data.live_summary.cash_expenses_total, 50);
  assert.equal(res.json.data.live_summary.unclassified_expenses_total, 2000);
  assert.deepEqual(res.json.data.live_summary.unknown_method_expenses, [
    { id: "e-null", expense_title: "Legacy Rent", amount: 2000 },
  ]);
});

test("Cash closing: owner PUT requires a note when variance is not zero", async () => {
  const existingClosing = {
    id: CLOSING_ID,
    branch_id: BRANCH_A,
    closing_date: "2026-12-11",
    opening_float: 0,
    counted_cash: 1000,
    cash_left_in_drawer: 0,
    cash_handed_over: 1000,
    expected_cash: 1000,
    variance: 0,
    cash_sales_total: 1000,
    cash_refunds_total: 0,
    cash_expenses_total: 0,
    snapshot_sale_count: 1,
    snapshot_cancelled_count: 0,
    snapshot_expense_count: 0,
    notes: null,
  };

  const { app } = setupCashClosingApp({
    profile: { id: "owner-1", role: "owner", branch_id: BRANCH_A, is_active: true },
    closings: [existingClosing],
  });

  const res = await request(app, "PUT", `/api/cash-closings/${CLOSING_ID}`, {
    body: {
      opening_float: 0,
      counted_cash: 900,
      cash_left_in_drawer: 0,
      cash_handed_over: 900,
      notes: "   ",
    },
  });
  assert.equal(res.status, 400);
  assert.match(res.json.message, /note/i);
});

test("Cash closing: bill on Monday, cancelled Tuesday, Monday closed on Wednesday counts sale on Monday and refund on Tuesday without flagging Monday", async () => {
  // Monday: 2026-12-07, Tuesday: 2026-12-08, Wednesday: 2026-12-09
  const mondayBill = {
    id: "s-mon",
    branch_id: BRANCH_A,
    grand_total: 1200,
    payment_method: "cash",
    status: "cancelled",
    invoice_date: "2026-12-07T08:00:00.000Z", // Monday 13:30 IST
    cancelled_at: "2026-12-08T09:00:00.000Z", // Tuesday 14:30 IST
  };
  const sameDayCancelled = {
    id: "s-mon-same",
    branch_id: BRANCH_A,
    grand_total: 300,
    payment_method: "cash",
    status: "cancelled",
    invoice_date: "2026-12-07T05:00:00.000Z", // Monday 10:30 IST
    cancelled_at: "2026-12-07T06:00:00.000Z", // Monday 11:30 IST (same-day)
  };

  const closingsList = [];
  const { app } = setupCashClosingApp({
    profile: { id: "owner-1", role: "owner", branch_id: BRANCH_A, is_active: true },
    sales: [mondayBill, sameDayCancelled],
    closings: closingsList,
  });

  // On Wednesday, inspect & close Monday: Monday counts the 1200 sale (excludes same-day 300)
  const mondaySummary = await request(
    app,
    "GET",
    `/api/cash-closings/summary?branch_id=${BRANCH_A}&date=2026-12-07`
  );
  assert.equal(mondaySummary.status, 200);
  assert.equal(mondaySummary.json.data.live_summary.cash_sales_total, 1200);
  assert.equal(mondaySummary.json.data.live_summary.cash_refunds_total, 0);

  const mondayClose = await request(app, "POST", "/api/cash-closings", {
    body: {
      branch_id: BRANCH_A,
      closing_date: "2026-12-07",
      opening_float: 0,
      counted_cash: 1200,
      cash_left_in_drawer: 200,
      cash_handed_over: 1000,
    },
  });
  assert.equal(mondayClose.status, 201);
  assert.equal(Number(mondayClose.json.data.closing.expected_cash), 1200);

  closingsList.push(mondayClose.json.data.closing);

  // Re-checking Monday after it's closed must NOT trigger changed_after_closing
  const mondayRecheck = await request(
    app,
    "GET",
    `/api/cash-closings/summary?branch_id=${BRANCH_A}&date=2026-12-07`
  );
  assert.equal(mondayRecheck.status, 200);
  assert.equal(mondayRecheck.json.data.changed_after_closing, false);

  // Tuesday counts the 1200 refund
  const tuesdaySummary = await request(
    app,
    "GET",
    `/api/cash-closings/summary?branch_id=${BRANCH_A}&date=2026-12-08`
  );
  assert.equal(tuesdaySummary.status, 200);
  assert.equal(tuesdaySummary.json.data.live_summary.cash_sales_total, 0);
  assert.equal(tuesdaySummary.json.data.live_summary.cash_refunds_total, 1200);
});

test("Cash closing: earlier-unclosed-days lookback pages beyond 1,000 rows with .range()", async () => {
  const { getBusinessDayBounds } = require("../utils/businessTime");
  const { date: todayDate } = getBusinessDayBounds();
  const [y, m, d] = todayDate.split("-").map(Number);
  const earlierDate = new Date(Date.UTC(y, m - 1, d - 2)).toISOString().slice(0, 10);
  const { fromIso: earlierFromIso } = getBusinessDayBounds(earlierDate);
  const earlierTimestamp = new Date(new Date(earlierFromIso).getTime() + 6 * 3600 * 1000).toISOString();

  // Create 1,050 sales on a date 5 days ago, plus 1 sale on earlierDate (page 2)
  const fiveDaysAgo = new Date(Date.UTC(y, m - 1, d - 5)).toISOString().slice(0, 10);
  const { fromIso: fiveDaysFromIso } = getBusinessDayBounds(fiveDaysAgo);
  const fiveDaysTimestamp = new Date(new Date(fiveDaysFromIso).getTime() + 6 * 3600 * 1000).toISOString();

  const manySales = Array.from({ length: 1050 }, (_, idx) => ({
    id: `bulk-${idx}`,
    branch_id: BRANCH_A,
    grand_total: 10,
    payment_method: "cash",
    status: "completed",
    invoice_date: fiveDaysTimestamp,
  }));
  manySales.push({
    id: "bulk-page2",
    branch_id: BRANCH_A,
    grand_total: 25,
    payment_method: "cash",
    status: "completed",
    invoice_date: earlierTimestamp,
  });

  const { app } = setupCashClosingApp({
    profile: { id: "owner-1", role: "owner", branch_id: BRANCH_A, is_active: true },
    sales: manySales,
    closings: [{ id: "c-5", branch_id: BRANCH_A, closing_date: fiveDaysAgo }],
  });

  const summary = await request(
    app,
    "GET",
    `/api/cash-closings/summary?branch_id=${BRANCH_A}&date=${todayDate}`
  );
  assert.equal(summary.status, 200);
  assert.ok(summary.json.data.earlier_unclosed_days.includes(earlierDate));
});
