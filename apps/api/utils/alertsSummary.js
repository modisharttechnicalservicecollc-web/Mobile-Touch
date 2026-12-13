function computeAlertsSummary({
  role,
  lowStockCount = 0,
  outOfStockCount = 0,
  unclosedCashDaysCount = 0,
  pendingTransfersCount = 0,
  passwordResetRequestsCount = 0,
}) {
  if (role === "staff") {
    return { totalCount: 0, items: [] };
  }

  const low = Math.max(0, Number(lowStockCount) || 0);
  const out = Math.max(0, Number(outOfStockCount) || 0);
  const unclosed = Math.max(0, Number(unclosedCashDaysCount) || 0);
  const transfers = Math.max(0, Number(pendingTransfersCount) || 0);
  const resets = Math.max(0, Number(passwordResetRequestsCount) || 0);

  const items = [
    {
      key: "out_of_stock",
      label: "Out of stock items",
      count: out,
      targetPage: "Inventory & Stock",
      severity: out > 0 ? "danger" : "neutral",
    },
    {
      key: "low_stock",
      label: "Low stock items",
      count: low,
      targetPage: "Inventory & Stock",
      severity: low > 0 ? "warning" : "neutral",
    },
    {
      key: "unclosed_cash_days",
      label: "Earlier unclosed cash days",
      count: unclosed,
      targetPage: "Cash Closing",
      severity: unclosed > 0 ? "warning" : "neutral",
    },
    {
      key: "pending_transfers",
      label: "Pending incoming transfers",
      count: transfers,
      targetPage: "Inventory & Stock",
      severity: transfers > 0 ? "info" : "neutral",
    },
  ];

  if (role === "owner" || role === "admin") {
    items.push({
      key: "password_reset_requests",
      label: "Password reset requests",
      count: resets,
      targetPage: "Staff & Users",
      severity: resets > 0 ? "warning" : "neutral",
    });
  }

  const totalCount = items.reduce((sum, item) => sum + item.count, 0);
  return { totalCount, items };
}

module.exports = { computeAlertsSummary };
