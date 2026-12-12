const express = require("express");
const router = express.Router();
const supabaseAdmin = require("../supabase");
const { authenticate } = require("../middleware/authMiddleware");
const { validateUuidParam } = require("../middleware/validateUuid");
const { validateBody } = require("../middleware/validateBody");
const {
  createCashClosingSchema,
  updateCashClosingSchema,
} = require("../validation/schemas");
const { sendSuccess, sendError } = require("../utils/apiResponse");
const {
  getBusinessDayBounds,
  getBusinessTimeZone,
  formatDateInTimeZone,
} = require("../utils/businessTime");
const { SALE_PAYMENT_METHODS } = require("../constants/paymentMethods");

router.param("closingId", validateUuidParam("closingId"));

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function createEmptyBreakdown() {
  const breakdown = {};
  for (const method of SALE_PAYMENT_METHODS) {
    breakdown[method] = 0;
  }
  return breakdown;
}

function hasSnapshotChanged(closing, liveSummary) {
  if (!closing) return false;
  return (
    round2(closing.cash_sales_total) !== round2(liveSummary.cash_sales_total) ||
    round2(closing.cash_refunds_total) !== round2(liveSummary.cash_refunds_total) ||
    round2(closing.cash_expenses_total) !== round2(liveSummary.cash_expenses_total) ||
    Number(closing.snapshot_sale_count) !== Number(liveSummary.snapshot_sale_count) ||
    Number(closing.snapshot_cancelled_count) !== Number(liveSummary.snapshot_cancelled_count) ||
    Number(closing.snapshot_expense_count) !== Number(liveSummary.snapshot_expense_count)
  );
}

async function computeBranchDaySummary(branchId, dateInput) {
  const { date: closingDate, fromIso, toIso } = getBusinessDayBounds(dateInput);

  const [salesCreatedResult, salesCancelledResult, expensesResult] = await Promise.all([
    supabaseAdmin
      .from("sales")
      .select("id, grand_total, payment_method, status, invoice_date, cancelled_at")
      .eq("branch_id", branchId)
      .gte("invoice_date", fromIso)
      .lt("invoice_date", toIso),
    supabaseAdmin
      .from("sales")
      .select("id, grand_total, payment_method, status, invoice_date, cancelled_at")
      .eq("branch_id", branchId)
      .eq("status", "cancelled")
      .gte("cancelled_at", fromIso)
      .lt("cancelled_at", toIso),
    supabaseAdmin
      .from("expenses")
      .select("id, expense_title, amount, payment_method")
      .eq("branch_id", branchId)
      .eq("expense_date", closingDate),
  ]);

  if (salesCreatedResult.error) throw salesCreatedResult.error;
  if (salesCancelledResult.error) throw salesCancelledResult.error;
  if (expensesResult.error) throw expensesResult.error;

  const paymentBreakdown = createEmptyBreakdown();
  let cashSalesTotal = 0;
  let snapshotSaleCount = 0;

  for (const sale of salesCreatedResult.data || []) {
    const status = String(sale.status || "").toLowerCase();
    const cancelledOnLaterDay =
      status === "cancelled" && Boolean(sale.cancelled_at) && String(sale.cancelled_at) >= toIso;
    if (status !== "completed" && !cancelledOnLaterDay) continue;
    const method = String(sale.payment_method || "cash").toLowerCase();
    const amount = round2(sale.grand_total);
    paymentBreakdown[method] = round2((paymentBreakdown[method] || 0) + amount);
    if (method === "cash") {
      cashSalesTotal = round2(cashSalesTotal + amount);
      snapshotSaleCount += 1;
    }
  }

  let cashRefundsTotal = 0;
  let snapshotCancelledCount = 0;

  for (const sale of salesCancelledResult.data || []) {
    // Same-day created+cancelled bills are already excluded from completed cash_sales_total,
    // so only subtract cash refunds for bills created on earlier business days.
    if (sale.invoice_date && sale.invoice_date >= fromIso && sale.invoice_date < toIso) {
      continue;
    }
    const method = String(sale.payment_method || "cash").toLowerCase();
    if (method === "cash") {
      cashRefundsTotal = round2(cashRefundsTotal + round2(sale.grand_total));
      snapshotCancelledCount += 1;
    }
  }

  let cashExpensesTotal = 0;
  let otherExpensesTotal = 0;
  let unclassifiedExpensesTotal = 0;
  let snapshotExpenseCount = 0;
  const unknownMethodExpenses = [];

  for (const expense of expensesResult.data || []) {
    const amount = round2(expense.amount);
    const method = expense.payment_method ? String(expense.payment_method).toLowerCase() : null;
    if (method === "cash") {
      cashExpensesTotal = round2(cashExpensesTotal + amount);
      snapshotExpenseCount += 1;
    } else if (method) {
      otherExpensesTotal = round2(otherExpensesTotal + amount);
    } else {
      unclassifiedExpensesTotal = round2(unclassifiedExpensesTotal + amount);
      unknownMethodExpenses.push({
        id: expense.id,
        expense_title: expense.expense_title || "Expense",
        amount,
      });
    }
  }

  return {
    closing_date: closingDate,
    from_iso: fromIso,
    to_iso: toIso,
    cash_sales_total: cashSalesTotal,
    cash_refunds_total: cashRefundsTotal,
    cash_expenses_total: cashExpensesTotal,
    other_expenses_total: otherExpensesTotal,
    unclassified_expenses_total: unclassifiedExpensesTotal,
    unknown_method_expenses: unknownMethodExpenses,
    payment_breakdown: paymentBreakdown,
    snapshot_sale_count: snapshotSaleCount,
    snapshot_cancelled_count: snapshotCancelledCount,
    snapshot_expense_count: snapshotExpenseCount,
  };
}

function shiftDate(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

const LOOKBACK_PAGE_SIZE = 1000;
const LOOKBACK_MAX_ROWS = 100000;

async function fetchAllLookbackRows(buildQuery) {
  const rows = [];
  let offset = 0;

  while (true) {
    const { data, error } = await buildQuery().range(offset, offset + LOOKBACK_PAGE_SIZE - 1);
    if (error) throw error;

    const batch = data || [];
    rows.push(...batch);

    if (batch.length < LOOKBACK_PAGE_SIZE || rows.length >= LOOKBACK_MAX_ROWS) {
      return rows;
    }
    offset += LOOKBACK_PAGE_SIZE;
  }
}

async function findEarlierUnclosedDays(branchId, targetDate) {
  const lookbackDate = shiftDate(targetDate, -30);
  const { fromIso: lookbackFromIso } = getBusinessDayBounds(lookbackDate);
  const { fromIso: targetFromIso } = getBusinessDayBounds(targetDate);
  const timeZone = getBusinessTimeZone();

  const [salesRows, expenseRows, closingsRes] = await Promise.all([
    fetchAllLookbackRows(() =>
      supabaseAdmin
        .from("sales")
        .select("invoice_date")
        .eq("branch_id", branchId)
        .gte("invoice_date", lookbackFromIso)
        .lt("invoice_date", targetFromIso)
        .order("invoice_date", { ascending: true })
        .order("id", { ascending: true })
    ),
    fetchAllLookbackRows(() =>
      supabaseAdmin
        .from("expenses")
        .select("expense_date")
        .eq("branch_id", branchId)
        .gte("expense_date", lookbackDate)
        .lt("expense_date", targetDate)
        .order("expense_date", { ascending: true })
        .order("id", { ascending: true })
    ),
    supabaseAdmin
      .from("cash_closings")
      .select("closing_date")
      .eq("branch_id", branchId)
      .gte("closing_date", lookbackDate)
      .lt("closing_date", targetDate),
  ]);

  if (closingsRes.error) throw closingsRes.error;

  const closedDates = new Set(
    (closingsRes.data || []).map((row) => String(row.closing_date))
  );
  const activeDates = new Set();

  for (const row of salesRows) {
    if (row.invoice_date) {
      const bizDate = formatDateInTimeZone(new Date(row.invoice_date), timeZone);
      if (bizDate < targetDate) activeDates.add(bizDate);
    }
  }
  for (const row of expenseRows) {
    if (row.expense_date && row.expense_date < targetDate) {
      activeDates.add(String(row.expense_date));
    }
  }

  return Array.from(activeDates)
    .filter((d) => !closedDates.has(d))
    .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
}

// Get live summary + existing closing (if any) for a branch and business date
router.get("/summary", authenticate({ roles: ["owner", "admin"] }), async (req, res) => {
  try {
    let branchId = typeof req.query.branch_id === "string" ? req.query.branch_id.trim() : "";

    if (req.profile.role === "admin") {
      if (!req.profile.branch_id) {
        return sendError(res, { status: 403, message: "Admin account has no assigned branch." });
      }
      if (branchId && branchId !== req.profile.branch_id) {
        return sendError(res, {
          status: 403,
          message: "Admin can view cash closing only for their assigned branch.",
        });
      }
      branchId = req.profile.branch_id;
    }

    const { date: todayDate } = getBusinessDayBounds();
    const { date: targetDate } = getBusinessDayBounds(
      typeof req.query.date === "string" ? req.query.date.trim() : undefined
    );
    const isFutureDate = targetDate > todayDate;

    const branchesQuery = supabaseAdmin
      .from("branches")
      .select("id, branch_code, branch_name")
      .eq("is_active", true)
      .order("branch_name");

    const branchesResult =
      req.profile.role === "owner"
        ? await branchesQuery
        : await branchesQuery.eq("id", branchId);

    if (branchesResult.error) throw branchesResult.error;
    const branches = branchesResult.data || [];

    if (!branchId) {
      branchId = branches[0]?.id || "";
    }

    if (!branchId) {
      return sendSuccess(res, {
        message: "No active branches found.",
        data: {
          branches: [],
          branch_id: null,
          closing_date: targetDate,
          default_opening_float: 0,
          live_summary: null,
          existing_closing: null,
          changed_after_closing: false,
        },
      });
    }

    const [liveSummary, existingResult, prevResult, earlierUnclosedDays] = await Promise.all([
      computeBranchDaySummary(branchId, targetDate),
      supabaseAdmin
        .from("cash_closings")
        .select("*")
        .eq("branch_id", branchId)
        .eq("closing_date", targetDate)
        .maybeSingle(),
      supabaseAdmin
        .from("cash_closings")
        .select("closing_date, cash_left_in_drawer")
        .eq("branch_id", branchId)
        .lt("closing_date", targetDate)
        .order("closing_date", { ascending: false })
        .limit(1)
        .maybeSingle(),
      findEarlierUnclosedDays(branchId, targetDate),
    ]);

    if (existingResult.error) throw existingResult.error;
    if (prevResult.error) throw prevResult.error;

    const existingClosing = existingResult.data || null;
    const defaultOpeningFloat = prevResult.data
      ? round2(prevResult.data.cash_left_in_drawer)
      : 0;

    return sendSuccess(res, {
      message: "Cash closing summary loaded.",
      data: {
        branches,
        branch_id: branchId,
        closing_date: targetDate,
        is_future_date: isFutureDate,
        earlier_unclosed_days: earlierUnclosedDays,
        default_opening_float: defaultOpeningFloat,
        live_summary: liveSummary,
        existing_closing: existingClosing,
        changed_after_closing: hasSnapshotChanged(existingClosing, liveSummary),
      },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to load cash closing summary.",
      logLabel: "Cash closing summary error:",
      error,
    });
  }
});

// List cash closings (Owner sees all/filtered; Admin sees own branch only)
router.get("/", authenticate({ roles: ["owner", "admin"] }), async (req, res) => {
  try {
    let branchId = typeof req.query.branch_id === "string" ? req.query.branch_id.trim() : "";

    if (req.profile.role === "admin") {
      if (!req.profile.branch_id) {
        return sendError(res, { status: 403, message: "Admin account has no assigned branch." });
      }
      if (branchId && branchId !== req.profile.branch_id) {
        return sendError(res, {
          status: 403,
          message: "Admin can view cash closings only for their assigned branch.",
        });
      }
      branchId = req.profile.branch_id;
    }

    let query = supabaseAdmin
      .from("cash_closings")
      .select("*, branches(branch_code, branch_name)")
      .order("closing_date", { ascending: false })
      .order("submitted_at", { ascending: false })
      .limit(100);

    if (branchId) query = query.eq("branch_id", branchId);
    if (typeof req.query.from === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from)) {
      query = query.gte("closing_date", req.query.from);
    }
    if (typeof req.query.to === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to)) {
      query = query.lte("closing_date", req.query.to);
    }

    const { data, error } = await query;
    if (error) throw error;

    return sendSuccess(res, {
      message: "Cash closings loaded.",
      data: { closings: data || [] },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to load cash closings.",
      logLabel: "Cash closings list error:",
      error,
    });
  }
});

// Submit End-of-Day cash closing (Owner for any branch, Admin for own branch)
router.post(
  "/",
  authenticate({ roles: ["owner", "admin"] }),
  validateBody(createCashClosingSchema),
  async (req, res) => {
    try {
      const {
        branch_id: branchId,
        closing_date: closingDate,
        opening_float: openingFloatRaw,
        counted_cash: countedCashRaw,
        cash_left_in_drawer: leftInDrawerRaw,
        cash_handed_over: handedOverRaw,
        notes,
      } = req.validatedBody;

      if (req.profile.role === "admin" && branchId !== req.profile.branch_id) {
        return sendError(res, {
          status: 403,
          message: "Admin can submit cash closing only for their assigned branch.",
        });
      }

      const { date: todayDate } = getBusinessDayBounds();
      if (closingDate > todayDate) {
        return sendError(res, {
          status: 400,
          message: "Cannot submit a cash closing for a future date.",
        });
      }

      const openingFloat = round2(openingFloatRaw);
      const countedCash = round2(countedCashRaw);
      const cashLeftInDrawer = round2(leftInDrawerRaw);
      const cashHandedOver = round2(handedOverRaw);

      if (Math.abs(countedCash - round2(cashLeftInDrawer + cashHandedOver)) > 0.009) {
        return sendError(res, {
          status: 400,
          message: "Counted cash must equal Cash left in drawer plus Cash handed over.",
        });
      }

      const { data: existing, error: existingError } = await supabaseAdmin
        .from("cash_closings")
        .select("id")
        .eq("branch_id", branchId)
        .eq("closing_date", closingDate)
        .maybeSingle();

      if (existingError) throw existingError;
      if (existing) {
        return sendError(res, {
          status: 409,
          message: "Cash closing already submitted for this branch and date. Only the owner can edit it.",
        });
      }

      const summary = await computeBranchDaySummary(branchId, closingDate);
      const expectedCash = round2(
        openingFloat +
          summary.cash_sales_total -
          summary.cash_refunds_total -
          summary.cash_expenses_total
      );
      const variance = round2(countedCash - expectedCash);
      const trimmedNotes = typeof notes === "string" ? notes.trim() : "";

      if (Math.abs(variance) > 0.009 && !trimmedNotes) {
        return sendError(res, {
          status: 400,
          message: "A note explaining the variance is required when counted cash differs from expected cash.",
        });
      }

      const { data: closing, error: insertError } = await supabaseAdmin
        .from("cash_closings")
        .insert({
          branch_id: branchId,
          closing_date: closingDate,
          opening_float: openingFloat.toFixed(2),
          counted_cash: countedCash.toFixed(2),
          cash_left_in_drawer: cashLeftInDrawer.toFixed(2),
          cash_handed_over: cashHandedOver.toFixed(2),
          expected_cash: expectedCash.toFixed(2),
          variance: variance.toFixed(2),
          cash_sales_total: summary.cash_sales_total.toFixed(2),
          cash_refunds_total: summary.cash_refunds_total.toFixed(2),
          cash_expenses_total: summary.cash_expenses_total.toFixed(2),
          payment_breakdown: summary.payment_breakdown,
          snapshot_sale_count: summary.snapshot_sale_count,
          snapshot_cancelled_count: summary.snapshot_cancelled_count,
          snapshot_expense_count: summary.snapshot_expense_count,
          notes: trimmedNotes || null,
          submitted_by: req.user.id,
        })
        .select("*")
        .single();

      if (insertError) {
        if (insertError.code === "23505") {
          return sendError(res, {
            status: 409,
            message: "Cash closing already submitted for this branch and date.",
          });
        }
        throw insertError;
      }

      const { error: auditError } = await supabaseAdmin.from("audit_logs").insert({
        branch_id: branchId,
        user_id: req.user.id,
        action: "cash_closing_submitted",
        table_name: "cash_closings",
        record_id: closing.id,
        details: {
          closing_date: closingDate,
          opening_float: openingFloat,
          expected_cash: expectedCash,
          counted_cash: countedCash,
          variance,
          cash_left_in_drawer: cashLeftInDrawer,
          cash_handed_over: cashHandedOver,
          notes: trimmedNotes || null,
        },
      });

      if (auditError) throw auditError;

      return sendSuccess(res, {
        status: 201,
        message: "End-of-day cash closing submitted.",
        data: { closing },
      });
    } catch (error) {
      return sendError(res, {
        status: 500,
        message: "Unable to submit cash closing.",
        logLabel: "Cash closing POST error:",
        error,
      });
    }
  }
);

// Edit an existing cash closing (Owner only; writes old & new values to audit_logs)
router.put(
  "/:closingId",
  authenticate({ roles: ["owner"] }),
  validateBody(updateCashClosingSchema),
  async (req, res) => {
    try {
      const { data: existing, error: fetchError } = await supabaseAdmin
        .from("cash_closings")
        .select("*")
        .eq("id", req.params.closingId)
        .maybeSingle();

      if (fetchError) throw fetchError;
      if (!existing) {
        return sendError(res, { status: 404, message: "Cash closing not found." });
      }

      const openingFloat = round2(req.validatedBody.opening_float);
      const countedCash = round2(req.validatedBody.counted_cash);
      const cashLeftInDrawer = round2(req.validatedBody.cash_left_in_drawer);
      const cashHandedOver = round2(req.validatedBody.cash_handed_over);

      if (Math.abs(countedCash - round2(cashLeftInDrawer + cashHandedOver)) > 0.009) {
        return sendError(res, {
          status: 400,
          message: "Counted cash must equal Cash left in drawer plus Cash handed over.",
        });
      }

      const expectedCash = round2(
        openingFloat +
          round2(existing.cash_sales_total) -
          round2(existing.cash_refunds_total) -
          round2(existing.cash_expenses_total)
      );
      const variance = round2(countedCash - expectedCash);
      const trimmedNotes =
        typeof req.validatedBody.notes === "string" ? req.validatedBody.notes.trim() : "";

      if (Math.abs(variance) > 0.009 && !trimmedNotes) {
        return sendError(res, {
          status: 400,
          message: "A note explaining the variance is required when counted cash differs from expected cash.",
        });
      }

      const { data: updated, error: updateError } = await supabaseAdmin
        .from("cash_closings")
        .update({
          opening_float: openingFloat.toFixed(2),
          counted_cash: countedCash.toFixed(2),
          cash_left_in_drawer: cashLeftInDrawer.toFixed(2),
          cash_handed_over: cashHandedOver.toFixed(2),
          expected_cash: expectedCash.toFixed(2),
          variance: variance.toFixed(2),
          notes: trimmedNotes || null,
          updated_by: req.user.id,
          updated_at: new Date().toISOString(),
        })
        .eq("id", existing.id)
        .select("*")
        .single();

      if (updateError) throw updateError;

      const { error: auditError } = await supabaseAdmin.from("audit_logs").insert({
        branch_id: existing.branch_id,
        user_id: req.user.id,
        action: "cash_closing_updated",
        table_name: "cash_closings",
        record_id: existing.id,
        details: {
          closing_date: existing.closing_date,
          old_values: {
            opening_float: round2(existing.opening_float),
            counted_cash: round2(existing.counted_cash),
            cash_left_in_drawer: round2(existing.cash_left_in_drawer),
            cash_handed_over: round2(existing.cash_handed_over),
            expected_cash: round2(existing.expected_cash),
            variance: round2(existing.variance),
            notes: existing.notes || null,
          },
          new_values: {
            opening_float: openingFloat,
            counted_cash: countedCash,
            cash_left_in_drawer: cashLeftInDrawer,
            cash_handed_over: cashHandedOver,
            expected_cash: expectedCash,
            variance,
            notes: trimmedNotes || null,
          },
        },
      });

      if (auditError) throw auditError;

      return sendSuccess(res, {
        message: "Cash closing updated.",
        data: { closing: updated },
      });
    } catch (error) {
      return sendError(res, {
        status: 500,
        message: "Unable to update cash closing.",
        logLabel: "Cash closing PUT error:",
        error,
      });
    }
  }
);

module.exports = router;
module.exports.computeBranchDaySummary = computeBranchDaySummary;
module.exports.hasSnapshotChanged = hasSnapshotChanged;
