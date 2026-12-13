const { formatDateInTimeZone, getBusinessTimeZone } = require("./businessTime");
const { round2, computeGrossProfit } = require("./dashboardMetrics");

function computeBusinessReport({
  salesRows = [],
  expenseRows = [],
  costByProductBranch = new Map(),
  timeZone = getBusinessTimeZone(),
}) {
  const completedSales = salesRows.filter(
    (s) => String(s.status || "completed").toLowerCase() === "completed"
  );

  const totalSales = round2(
    completedSales.reduce((sum, s) => sum + Number(s.grand_total || 0), 0)
  );
  const totalBills = completedSales.length;
  const profitInfo = computeGrossProfit(completedSales, costByProductBranch);

  const totalExpenses = round2(
    expenseRows.reduce((sum, e) => sum + Number(e.amount || 0), 0)
  );

  const dayMap = new Map();
  for (const sale of completedSales) {
    if (!sale.invoice_date) continue;
    const bizDate = formatDateInTimeZone(new Date(sale.invoice_date), timeZone);
    const bucket = dayMap.get(bizDate) || {
      date: bizDate,
      label: bizDate.slice(5),
      sales: 0,
      bills: 0,
      rows: [],
    };
    bucket.sales = round2(bucket.sales + Number(sale.grand_total || 0));
    bucket.bills += 1;
    bucket.rows.push(sale);
    dayMap.set(bizDate, bucket);
  }

  const dailySeries = Array.from(dayMap.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(({ date, label, sales, bills, rows }) => ({
      date,
      label,
      sales,
      bills,
      profit: computeGrossProfit(rows, costByProductBranch).profit,
    }));

  const categoryMap = new Map();
  for (const exp of expenseRows) {
    const catName =
      exp.expense_categories?.category_name ||
      exp.category_name ||
      "Uncategorized";
    const entry = categoryMap.get(catName) || {
      category_name: catName,
      amount: 0,
      count: 0,
    };
    entry.amount = round2(entry.amount + Number(exp.amount || 0));
    entry.count += 1;
    categoryMap.set(catName, entry);
  }

  const expensesByCategory = Array.from(categoryMap.values()).sort(
    (a, b) => b.amount - a.amount
  );

  const productMap = new Map();
  for (const sale of completedSales) {
    for (const item of sale.sale_items || []) {
      const pid = item.product_id;
      if (!pid) continue;
      const qty = Number(item.quantity || 0);
      const amount = Number(item.line_total ?? Number(item.selling_price || 0) * qty);
      const existing = productMap.get(pid) || {
        product_id: pid,
        product_name: item.products?.product_name || item.product_name || "Unknown Product",
        product_code: item.products?.product_code || item.product_code || "",
        quantity: 0,
        amount: 0,
      };
      existing.quantity += qty;
      existing.amount = round2(existing.amount + amount);
      productMap.set(pid, existing);
    }
  }
  const topProducts = Array.from(productMap.values())
    .sort((a, b) => b.quantity - a.quantity || b.amount - a.amount)
    .slice(0, 15);

  return {
    summary: {
      totalSales,
      totalBills,
      grossProfit: profitInfo.profit,
      excludedProfitItemCount: profitInfo.excludedItemCount,
      totalExpenses,
    },
    dailySeries,
    expensesByCategory,
    topProducts,
  };
}

module.exports = { computeBusinessReport };
