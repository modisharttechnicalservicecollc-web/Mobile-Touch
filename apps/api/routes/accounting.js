const express = require("express");
const router = express.Router();
const supabaseAdmin = require("../supabase");
const { authenticate } = require("../middleware/authMiddleware");
const { sendSuccess, sendError } = require("../utils/apiResponse");
const { getBusinessDayBounds, nextCalendarDate } = require("../utils/businessTime");

const PAGE_SIZE = 1000;
const MAX_ROWS = 100000;

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function indiaDateStart(date) {
  return getBusinessDayBounds(date).fromIso;
}

function nextDate(date) {
  return nextCalendarDate(date);
}

async function fetchAll(table, select, dateColumn, from, to, branchId) {
  const records = [];
  let offset = 0;

  while (true) {
    let query = supabaseAdmin
      .from(table)
      .select(select)
      .order(dateColumn, { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (branchId) query = query.eq("branch_id", branchId);
    if (table === "sales") {
      if (from) query = query.gte("invoice_date", indiaDateStart(from));
      if (to) query = query.lt("invoice_date", indiaDateStart(nextDate(to)));
    } else {
      if (from) query = query.gte("expense_date", from);
      if (to) query = query.lte("expense_date", to);
    }

    const { data, error } = await query;
    if (error) throw error;
    const page = data || [];
    records.push(...page);

    if (records.length > MAX_ROWS) {
      throw new Error("This date range contains too many records. Select a shorter date range.");
    }
    if (page.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return records;
}

router.get("/", authenticate({ roles: ["owner"] }), async (req, res) => {
  try {
    const from = req.query.from ? String(req.query.from) : "";
    const to = req.query.to ? String(req.query.to) : "";
    const branchId = req.query.branch_id ? String(req.query.branch_id) : "";

    if ((from && !isValidDate(from)) || (to && !isValidDate(to))) {
      return sendError(res, { status: 400, message: "Enter valid start and end dates." });
    }
    if (Boolean(from) !== Boolean(to)) {
      return sendError(res, { status: 400, message: "Choose both a start date and an end date." });
    }
    if (from && to && from > to) {
      return sendError(res, { status: 400, message: "Start date must be on or before end date." });
    }

    const { data: branches, error: branchError } = await supabaseAdmin
      .from("branches")
      .select("id, branch_code, branch_name, is_active");
    if (branchError) throw branchError;

    if (branchId && !(branches || []).some((branch) => branch.id === branchId)) {
      return sendError(res, { status: 400, message: "Selected branch was not found." });
    }

    const [sales, expenses] = await Promise.all([
      fetchAll("sales", "id, branch_id, grand_total, status", "invoice_date", from, to, branchId),
      fetchAll("expenses", "id, branch_id, category_id, amount", "expense_date", from, to, branchId),
    ]);

    const branchSummary = new Map((branches || []).map((branch) => [branch.id, {
      branch_id: branch.id,
      branch_code: branch.branch_code,
      branch_name: branch.branch_name,
      is_active: branch.is_active,
      completed_bills: 0,
      cancelled_bills: 0,
      sales_total: 0,
      expenses_total: 0,
    }]));

    let completedSales = 0;
    let completedBills = 0;
    let cancelledBills = 0;
    for (const sale of sales) {
      const status = String(sale.status || "").toLowerCase();
      const branch = branchSummary.get(sale.branch_id);
      if (status === "completed") {
        const amount = Number(sale.grand_total) || 0;
        completedSales += amount;
        completedBills += 1;
        if (branch) {
          branch.sales_total += amount;
          branch.completed_bills += 1;
        }
      } else if (status === "cancelled") {
        cancelledBills += 1;
        if (branch) branch.cancelled_bills += 1;
      }
    }

    let expensesTotal = 0;
    const categoryTotals = new Map();
    for (const expense of expenses) {
      const amount = Number(expense.amount) || 0;
      expensesTotal += amount;
      const branch = branchSummary.get(expense.branch_id);
      if (branch) branch.expenses_total += amount;
      const categoryKey = expense.category_id || "uncategorized";
      const current = categoryTotals.get(categoryKey) || { category_id: expense.category_id, total: 0, count: 0 };
      current.total += amount;
      current.count += 1;
      categoryTotals.set(categoryKey, current);
    }

    const categoryIds = [...categoryTotals.keys()].filter((id) => id !== "uncategorized");
    let categories = [];
    if (categoryIds.length) {
      const { data, error } = await supabaseAdmin
        .from("expense_categories")
        .select("id, category_name")
        .in("id", categoryIds);
      if (error) throw error;
      categories = data || [];
    }

    const categoryBreakdown = [...categoryTotals.values()].map((item) => ({
      category_id: item.category_id,
      category_name: categories.find((category) => category.id === item.category_id)?.category_name || "Uncategorized",
      total: item.total,
      count: item.count,
    })).sort((a, b) => b.total - a.total);

    const byBranch = [...branchSummary.values()]
      .filter((branch) => !branchId || branch.branch_id === branchId)
      .map((branch) => ({
        ...branch,
        pre_cost_balance: branch.sales_total - branch.expenses_total,
      }))
      .sort((a, b) => a.branch_name.localeCompare(b.branch_name));

    return sendSuccess(res, {
      message: "Accounting report loaded.",
      data: {
        period: { from: from || null, to: to || null },
        branch_id: branchId || null,
        summary: {
          completed_sales: completedSales,
          completed_bills: completedBills,
          cancelled_bills: cancelledBills,
          expenses: expensesTotal,
          pre_cost_balance: completedSales - expensesTotal,
        },
        available_branches: branches || [],
        branches: byBranch,
        expense_categories: categoryBreakdown,
      },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to load accounting report.",
      logLabel: "Accounting report error:",
      error,
    });
  }
});

module.exports = router;
