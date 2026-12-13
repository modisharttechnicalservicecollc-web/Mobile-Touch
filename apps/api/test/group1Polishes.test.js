const test = require("node:test");
const assert = require("node:assert/strict");

const { computeAlertsSummary } = require("../utils/alertsSummary");
const { buildTransferTimeline } = require("../utils/transferTimeline");

test("computeAlertsSummary returns branch-scoped counts for owner/admin and hides alerts for staff", () => {
  const ownerSummary = computeAlertsSummary({
    role: "owner",
    lowStockCount: 3,
    outOfStockCount: 2,
    unclosedCashDaysCount: 1,
    pendingTransfersCount: 4,
    passwordResetRequestsCount: 2,
  });

  assert.equal(ownerSummary.totalCount, 12);
  assert.equal(ownerSummary.items.length, 5);
  assert.equal(ownerSummary.items[4].key, "password_reset_requests");
  assert.equal(ownerSummary.items[4].count, 2);
  assert.equal(ownerSummary.items[4].targetPage, "Staff & Users");

  const adminSummary = computeAlertsSummary({
    role: "admin",
    lowStockCount: 3,
    outOfStockCount: 2,
    unclosedCashDaysCount: 1,
    pendingTransfersCount: 4,
    passwordResetRequestsCount: 2,
  });
  assert.equal(adminSummary.totalCount, 12);
  assert.equal(adminSummary.items.length, 5);
  assert.equal(adminSummary.items[4].key, "password_reset_requests");
  assert.equal(adminSummary.items[4].count, 2);
  assert.equal(ownerSummary.items[0].key, "out_of_stock");
  assert.equal(ownerSummary.items[0].count, 2);
  assert.equal(ownerSummary.items[0].targetPage, "Inventory & Stock");
  assert.equal(ownerSummary.items[2].key, "unclosed_cash_days");
  assert.equal(ownerSummary.items[2].targetPage, "Cash Closing");

  const staffSummary = computeAlertsSummary({
    role: "staff",
    lowStockCount: 5,
    outOfStockCount: 1,
    unclosedCashDaysCount: 2,
    pendingTransfersCount: 3,
  });
  assert.equal(staffSummary.totalCount, 0);
  assert.deepEqual(staffSummary.items, []);
});

test("buildTransferTimeline builds Initiated -> In transit -> Received / Cancelled states", () => {
  const pending = buildTransferTimeline({
    status: "pending",
    initiated_at: "2026-12-12T08:00:00.000Z",
    initiated_by_name: "Arjun",
    from_branch: { branch_name: "MG Road" },
    to_branch: { branch_name: "Edappally" },
  });
  assert.equal(pending.length, 3);
  assert.equal(pending[0].state, "completed");
  assert.equal(pending[0].user, "Arjun");
  assert.equal(pending[1].label, "In transit");
  assert.equal(pending[1].state, "active");
  assert.equal(pending[2].label, "Received");
  assert.equal(pending[2].state, "pending");

  const received = buildTransferTimeline({
    status: "received",
    initiated_at: "2026-12-12T08:00:00.000Z",
    received_at: "2026-12-12T10:30:00.000Z",
    initiated_by_name: "Arjun",
    received_by_name: "Meera",
    from_branch: { branch_name: "MG Road" },
    to_branch: { branch_name: "Edappally" },
  });
  assert.equal(received[1].state, "completed");
  assert.equal(received[2].label, "Received");
  assert.equal(received[2].state, "completed");
  assert.equal(received[2].user, "Meera");
  assert.equal(received[2].timestamp, "2026-12-12T10:30:00.000Z");

  const cancelled = buildTransferTimeline({
    status: "cancelled",
    initiated_at: "2026-12-12T08:00:00.000Z",
    initiated_by_name: "Arjun",
    from_branch: { branch_name: "MG Road" },
    to_branch: { branch_name: "Edappally" },
  });
  assert.equal(cancelled[2].label, "Cancelled");
  assert.equal(cancelled[2].state, "cancelled");
});
