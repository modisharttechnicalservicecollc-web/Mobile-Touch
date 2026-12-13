const { formatDateInTimeZone, getBusinessTimeZone } = require("./businessTime");
const { round2, computeGrossProfit } = require("./dashboardMetrics");

function computeBusinessReport({
  salesRows = [],
  expenseRows = [],
  costByProductBranch = new Map(),
  productCategoryMap = new Map(),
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
      expenses: 0,
      rows: [],
    };
    bucket.sales = round2(bucket.sales + Number(sale.grand_total || 0));
    bucket.bills += 1;
    bucket.rows.push(sale);
    dayMap.set(bizDate, bucket);
  }

  for (const exp of expenseRows) {
    const bizDate = exp.expense_date ? String(exp.expense_date).slice(0, 10) : "";
    if (!bizDate) continue;
    const bucket = dayMap.get(bizDate) || {
      date: bizDate,
      label: bizDate.slice(5),
      sales: 0,
      bills: 0,
      expenses: 0,
      rows: [],
    };
    bucket.expenses = round2(bucket.expenses + Number(exp.amount || 0));
    dayMap.set(bizDate, bucket);
  }

  const dailySeries = Array.from(dayMap.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(({ date, label, sales, bills, expenses, rows }) => ({
      date,
      label,
      sales,
      bills,
      expenses,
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
  const prodCatMap = new Map();
  const brandMap = new Map();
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

      const catName =
        (item.products?.category_id && productCategoryMap.get(item.products.category_id)) ||
        "Uncategorized";
      const catEntry = prodCatMap.get(catName) || { category_name: catName, quantity: 0, amount: 0 };
      catEntry.quantity += qty;
      catEntry.amount = round2(catEntry.amount + amount);
      prodCatMap.set(catName, catEntry);

      const brandName = (item.products?.brand || "").trim() || "Other / Generic";
      const brandEntry = brandMap.get(brandName) || { brand: brandName, quantity: 0, amount: 0 };
      brandEntry.quantity += qty;
      brandEntry.amount = round2(brandEntry.amount + amount);
      brandMap.set(brandName, brandEntry);
    }
  }
  const topProducts = Array.from(productMap.values())
    .sort((a, b) => b.quantity - a.quantity || b.amount - a.amount)
    .slice(0, 15);
  const topCategories = Array.from(prodCatMap.values())
    .sort((a, b) => b.amount - a.amount || b.quantity - a.quantity)
    .slice(0, 8);
  const topBrands = Array.from(brandMap.values())
    .sort((a, b) => b.amount - a.amount || b.quantity - a.quantity)
    .slice(0, 8);

  const totalGstCollected = round2(
    completedSales.reduce((sum, s) => sum + Number(s.gst_amount || 0), 0)
  );
  const gstByRateMap = new Map();
  for (const sale of completedSales) {
    const items = sale.sale_items || [];
    const hasPerItemTax = items.some(
      (it) =>
        it.gst_amount !== null &&
        it.gst_amount !== undefined &&
        it.taxable_amount !== null &&
        it.taxable_amount !== undefined
    );
    if (hasPerItemTax) {
      for (const it of items) {
        const rate = round2(Number(it.gst_rate || 0));
        const gst = round2(Number(it.gst_amount || 0));
        const taxable = round2(Number(it.taxable_amount || 0));
        if (rate <= 0 && gst <= 0) continue;
        const entry = gstByRateMap.get(rate) || { rate, taxableAmount: 0, gstAmount: 0 };
        entry.taxableAmount = round2(entry.taxableAmount + taxable);
        entry.gstAmount = round2(entry.gstAmount + gst);
        gstByRateMap.set(rate, entry);
      }
    } else if (sale.gst_enabled && Number(sale.gst_amount || 0) > 0) {
      const rate = round2(Number(sale.gst_rate ?? 0));
      const taxable = round2(Math.max(0, Number(sale.subtotal || 0) - Number(sale.discount_amount || 0)));
      const gst = round2(Number(sale.gst_amount || 0));
      const entry = gstByRateMap.get(rate) || { rate, taxableAmount: 0, gstAmount: 0 };
      entry.taxableAmount = round2(entry.taxableAmount + taxable);
      entry.gstAmount = round2(entry.gstAmount + gst);
      gstByRateMap.set(rate, entry);
    }
  }
  const gstByRate = Array.from(gstByRateMap.values())
    .sort((a, b) => a.rate - b.rate)
    .map((row) => {
      const cgstAmount = round2(row.gstAmount / 2);
      const sgstAmount = round2(row.gstAmount - cgstAmount);
      return {
        rate: row.rate,
        taxableAmount: row.taxableAmount,
        cgstAmount,
        sgstAmount,
        gstAmount: row.gstAmount,
      };
    });

  return {
    summary: {
      totalSales,
      totalBills,
      grossProfit: profitInfo.profit,
      excludedProfitItemCount: profitInfo.excludedItemCount,
      totalExpenses,
      totalGstCollected,
    },
    gstSummary: {
      totalGstCollected,
      byRate: gstByRate,
    },
    dailySeries,
    expensesByCategory,
    topProducts,
    topCategories,
    topBrands,
  };
}

module.exports = { computeBusinessReport };
