const {
  getBusinessDayBounds,
  getBusinessTimeZone,
  formatDateInTimeZone,
} = require("./businessTime");
const { SALE_PAYMENT_METHODS } = require("../constants/paymentMethods");

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function calcPctChange(current, previous) {
  const cur = Number(current) || 0;
  const prev = Number(previous) || 0;
  if (prev === 0) return cur === 0 ? 0 : null;
  return Math.round(((cur - prev) / Math.abs(prev)) * 1000) / 10;
}

function shiftDate(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function computePaymentSplit(salesRows) {
  const split = {};
  for (const method of SALE_PAYMENT_METHODS) {
    split[method] = 0;
  }
  for (const row of salesRows || []) {
    if (String(row.status || "completed").toLowerCase() !== "completed") continue;
    const method = String(row.payment_method || "cash").toLowerCase();
    split[method] = round2((split[method] || 0) + Number(row.grand_total || 0));
  }
  return split;
}

function computeGrossProfit(salesRows, costByProductBranch) {
  let profit = 0;
  let excludedItemCount = 0;

  for (const sale of salesRows || []) {
    if (String(sale.status || "completed").toLowerCase() !== "completed") continue;

    const items = sale.sale_items || [];
    const billSubtotal = Number(sale.subtotal || 0);
    const billDiscount = Number(sale.discount_amount || 0);
    const discountFactor =
      billSubtotal > 0 && billDiscount > 0
        ? Math.max(0, (billSubtotal - billDiscount) / billSubtotal)
        : 1;

    let saleMissingCostItems = 0;
    let saleProfit = 0;

    for (const item of items) {
      const branchKey = `${sale.branch_id || ""}:${item.product_id}`;
      const unitCost = costByProductBranch.has(branchKey)
        ? costByProductBranch.get(branchKey)
        : costByProductBranch.get(`*:${item.product_id}`);

      if (unitCost === undefined || unitCost === null || !Number.isFinite(Number(unitCost))) {
        saleMissingCostItems += 1;
        continue;
      }

      const qty = Number(item.quantity || 0);
      const sellPrice = Number(item.selling_price || 0);
      const hasSavedTaxable =
        item.taxable_amount !== undefined &&
        item.taxable_amount !== null &&
        Number.isFinite(Number(item.taxable_amount));
      const lineTotal =
        item.line_total !== undefined && item.line_total !== null
          ? Number(item.line_total)
          : sellPrice * qty;
      const netLineRevenue = hasSavedTaxable
        ? Number(item.taxable_amount)
        : lineTotal * discountFactor;
      saleProfit += netLineRevenue - Number(unitCost) * qty;
    }

    if (saleMissingCostItems > 0) {
      excludedItemCount += saleMissingCostItems;
    } else {
      profit += saleProfit;
    }
  }

  return {
    profit: round2(profit),
    excludedItemCount,
  };
}

function buildSalesChartSeries(salesRows, referenceDate, timeZone = getBusinessTimeZone()) {
  const dailyMap = new Map();
  for (let i = 13; i >= 0; i -= 1) {
    const dateKey = shiftDate(referenceDate, -i);
    dailyMap.set(dateKey, { label: dateKey.slice(5), key: dateKey, sales: 0, bills: 0 });
  }

  const weeklyMap = new Map();
  for (let w = 7; w >= 0; w -= 1) {
    const weekEnd = shiftDate(referenceDate, -w * 7);
    const weekStart = shiftDate(weekEnd, -6);
    weeklyMap.set(weekStart, {
      label: `${weekStart.slice(5)}`,
      start: weekStart,
      end: weekEnd,
      sales: 0,
      bills: 0,
    });
  }

  const [refY, refM] = referenceDate.split("-").map(Number);
  const monthlyMap = new Map();
  for (let m = 5; m >= 0; m -= 1) {
    const dt = new Date(Date.UTC(refY, refM - 1 - m, 1));
    const key = dt.toISOString().slice(0, 7);
    const label = dt.toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });
    monthlyMap.set(key, { label, key, sales: 0, bills: 0 });
  }

  for (const sale of salesRows || []) {
    if (String(sale.status || "completed").toLowerCase() !== "completed") continue;
    if (!sale.invoice_date) continue;
    const bizDate = formatDateInTimeZone(new Date(sale.invoice_date), timeZone);
    const amount = Number(sale.grand_total || 0);

    if (dailyMap.has(bizDate)) {
      const entry = dailyMap.get(bizDate);
      entry.sales = round2(entry.sales + amount);
      entry.bills += 1;
    }

    for (const week of weeklyMap.values()) {
      if (bizDate >= week.start && bizDate <= week.end) {
        week.sales = round2(week.sales + amount);
        week.bills += 1;
        break;
      }
    }

    const monthKey = bizDate.slice(0, 7);
    if (monthlyMap.has(monthKey)) {
      const entry = monthlyMap.get(monthKey);
      entry.sales = round2(entry.sales + amount);
      entry.bills += 1;
    }
  }

  return {
    daily: Array.from(dailyMap.values()),
    weekly: Array.from(weeklyMap.values()).map(({ label, sales, bills }) => ({ label, sales, bills })),
    monthly: Array.from(monthlyMap.values()),
  };
}

function buildKpiSparklines(
  salesRows,
  referenceDate,
  costByProductBranch,
  isOwner = false,
  timeZone = getBusinessTimeZone()
) {
  const days = [];
  const buckets = new Map();
  for (let i = 6; i >= 0; i -= 1) {
    const dateKey = shiftDate(referenceDate, -i);
    days.push(dateKey);
    buckets.set(dateKey, []);
  }

  for (const sale of salesRows || []) {
    if (String(sale.status || "completed").toLowerCase() !== "completed") continue;
    if (!sale.invoice_date) continue;
    const bizDate = formatDateInTimeZone(new Date(sale.invoice_date), timeZone);
    if (buckets.has(bizDate)) {
      buckets.get(bizDate).push(sale);
    }
  }

  const sales = [];
  const bills = [];
  const cash = [];
  const profit = isOwner ? [] : null;

  for (const dateKey of days) {
    const rows = buckets.get(dateKey) || [];
    sales.push(round2(rows.reduce((sum, r) => sum + Number(r.grand_total || 0), 0)));
    bills.push(rows.length);
    cash.push(
      round2(
        rows
          .filter((r) => String(r.payment_method || "cash").toLowerCase() === "cash")
          .reduce((sum, r) => sum + Number(r.grand_total || 0), 0)
      )
    );
    if (isOwner && profit) {
      profit.push(computeGrossProfit(rows, costByProductBranch).profit);
    }
  }

  return { sales, bills, cash, profit };
}

function aggregateTopProducts(salesRows, limit = 5) {
  const byProduct = new Map();

  for (const sale of salesRows || []) {
    if (String(sale.status || "completed").toLowerCase() !== "completed") continue;
    for (const item of sale.sale_items || []) {
      const productId = item.product_id || item.products?.product_code || item.products?.product_name;
      if (!productId) continue;

      const qty = Number(item.quantity || 0);
      if (qty <= 0) continue;

      const sellPrice = Number(item.selling_price || 0);
      const lineAmount =
        item.line_total !== undefined && item.line_total !== null
          ? Number(item.line_total)
          : sellPrice * qty;

      const existing = byProduct.get(productId) || {
        product_id: item.product_id || String(productId),
        product_code: item.products?.product_code || "",
        product_name: item.products?.product_name || "Product",
        quantity: 0,
        amount: 0,
      };
      existing.quantity += qty;
      existing.amount = round2(existing.amount + lineAmount);
      byProduct.set(productId, existing);
    }
  }

  return Array.from(byProduct.values())
    .sort((a, b) => b.quantity - a.quantity || b.amount - a.amount)
    .slice(0, limit);
}

function buildTopSellingProducts(salesRows, referenceDate, timeZone = getBusinessTimeZone(), limit = 5) {
  const weekStart = shiftDate(referenceDate, -6);
  const todayRows = [];
  const weekRows = [];

  for (const sale of salesRows || []) {
    if (String(sale.status || "completed").toLowerCase() !== "completed") continue;
    if (!sale.invoice_date) continue;
    const bizDate = formatDateInTimeZone(new Date(sale.invoice_date), timeZone);
    if (bizDate === referenceDate) {
      todayRows.push(sale);
    }
    if (bizDate >= weekStart && bizDate <= referenceDate) {
      weekRows.push(sale);
    }
  }

  return {
    today: aggregateTopProducts(todayRows, limit),
    week: aggregateTopProducts(weekRows, limit),
  };
}

function buildSalesVsProfitSeries(
  salesRows,
  referenceDate,
  costByProductBranch,
  timeZone = getBusinessTimeZone()
) {
  const [refY, refM] = referenceDate.split("-").map(Number);
  const monthBuckets = new Map();
  for (let m = 5; m >= 0; m -= 1) {
    const dt = new Date(Date.UTC(refY, refM - 1 - m, 1));
    const key = dt.toISOString().slice(0, 7);
    const label = dt.toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });
    monthBuckets.set(key, { key, label, rows: [] });
  }

  for (const sale of salesRows || []) {
    if (String(sale.status || "completed").toLowerCase() !== "completed") continue;
    if (!sale.invoice_date) continue;
    const bizDate = formatDateInTimeZone(new Date(sale.invoice_date), timeZone);
    const monthKey = bizDate.slice(0, 7);
    if (monthBuckets.has(monthKey)) {
      monthBuckets.get(monthKey).rows.push(sale);
    }
  }

  return Array.from(monthBuckets.values()).map(({ key, label, rows }) => {
    const sales = round2(rows.reduce((sum, r) => sum + Number(r.grand_total || 0), 0));
    const profitInfo = computeGrossProfit(rows, costByProductBranch);
    return {
      key,
      label,
      sales,
      profit: profitInfo.profit,
      excludedItemCount: profitInfo.excludedItemCount,
    };
  });
}

module.exports = {
  round2,
  calcPctChange,
  shiftDate,
  computePaymentSplit,
  computeGrossProfit,
  buildSalesChartSeries,
  buildKpiSparklines,
  buildTopSellingProducts,
  buildSalesVsProfitSeries,
  getBusinessDayBounds,
};
