const express = require("express");
const router = express.Router();
const supabaseAdmin = require("../supabase");
const { authenticate } = require("../middleware/authMiddleware");
const { validateBody } = require("../middleware/validateBody");
const { validateUuidParam } = require("../middleware/validateUuid");
const {
  createExpenseSchema,
  createCategorySchema,
  updateCategorySchema,
} = require("../validation/schemas");
const { sendSuccess, sendError } = require("../utils/apiResponse");

const DEFAULT_EXPENSE_CATEGORIES = [
  "Rent",
  "Electricity",
  "Salaries",
  "Internet/Phone",
  "Tea & Snacks",
  "Transport",
  "Packaging",
  "Repairs",
  "Other",
];

router.param("categoryId", validateUuidParam("categoryId"));

router.get("/", authenticate({ roles: ["owner", "admin"] }), async (req, res) => {
  try {
    const { from, to } = req.query;
    let branchId = String(req.query.branch_id || "");

    if (req.profile.role === "admin") {
      if (!req.profile.branch_id) {
        return sendError(res, {
          status: 403,
          message: "Admin account has no assigned branch.",
        });
      }
      branchId = req.profile.branch_id;
    }

    let expensesQuery = supabaseAdmin
      .from("expenses")
      .select("id, branch_id, category_id, expense_title, amount, expense_date, payment_method, notes, created_by, created_at")
      .order("expense_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(500);

    if (branchId) expensesQuery = expensesQuery.eq("branch_id", branchId);
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(String(from))) {
      expensesQuery = expensesQuery.gte("expense_date", String(from));
    }
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(String(to))) {
      expensesQuery = expensesQuery.lte("expense_date", String(to));
    }

    const branchQuery = supabaseAdmin
      .from("branches")
      .select("id, branch_code, branch_name")
      .eq("is_active", true)
      .order("branch_name");

    const [expensesResult, categoriesResult, branchesResult] = await Promise.all([
      expensesQuery,
      supabaseAdmin
        .from("expense_categories")
        .select("id, category_name")
        .eq("is_active", true)
        .order("category_name"),
      req.profile.role === "owner"
        ? branchQuery
        : branchQuery.eq("id", req.profile.branch_id),
    ]);

    if (expensesResult.error) throw expensesResult.error;
    if (categoriesResult.error) throw categoriesResult.error;
    if (branchesResult.error) throw branchesResult.error;

    let categories = categoriesResult.data || [];
    if (categories.length === 0) {
      await supabaseAdmin
        .from("expense_categories")
        .upsert(
          DEFAULT_EXPENSE_CATEGORIES.map((name) => ({ category_name: name, is_active: true })),
          { onConflict: "category_name", ignoreDuplicates: true }
        );
      const { data: seeded } = await supabaseAdmin
        .from("expense_categories")
        .select("id, category_name")
        .eq("is_active", true)
        .order("category_name");
      categories = seeded || [];
    }

    return sendSuccess(res, {
      message: "Expenses loaded.",
      data: {
        expenses: expensesResult.data || [],
        categories,
        branches: branchesResult.data || [],
        role: req.profile.role,
        branch_id: req.profile.branch_id,
      },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to load expenses.",
      logLabel: "Expenses GET error:",
      error,
    });
  }
});

router.post(
  "/",
  authenticate({ roles: ["owner", "admin"] }),
  validateBody(createExpenseSchema),
  async (req, res) => {
    try {
      const {
        branch_id: branchId,
        category_id: categoryId = null,
        expense_title: expenseTitle,
        amount,
        expense_date: expenseDate,
        payment_method: paymentMethod,
        notes = "",
      } = req.validatedBody;

      if (req.profile.role === "admin" && branchId !== req.profile.branch_id) {
        return sendError(res, {
          status: 403,
          message: "Admin can record expenses only for the assigned branch.",
        });
      }

      if (req.profile.role !== "owner") {
        const { data: existingClosing, error: closingCheckError } = await supabaseAdmin
          .from("cash_closings")
          .select("id")
          .eq("branch_id", branchId)
          .eq("closing_date", expenseDate)
          .maybeSingle();

        if (closingCheckError) throw closingCheckError;
        if (existingClosing) {
          return sendError(res, {
            status: 403,
            message: "Cannot add an expense for a date that already has a cash closing. Contact the owner.",
          });
        }
      }

      const { data: branch, error: branchError } = await supabaseAdmin
        .from("branches")
        .select("id")
        .eq("id", branchId)
        .eq("is_active", true)
        .maybeSingle();

      if (branchError) throw branchError;
      if (!branch) {
        return sendError(res, { status: 400, message: "Selected branch is not active." });
      }

      if (categoryId) {
        const { data: category, error: categoryError } = await supabaseAdmin
          .from("expense_categories")
          .select("id")
          .eq("id", categoryId)
          .eq("is_active", true)
          .maybeSingle();

        if (categoryError) throw categoryError;
        if (!category) {
          return sendError(res, { status: 400, message: "Selected category is unavailable." });
        }
      }

      const { data: expense, error: insertError } = await supabaseAdmin
        .from("expenses")
        .insert({
          branch_id: branchId,
          category_id: categoryId || null,
          expense_title: expenseTitle,
          amount: Number(amount).toFixed(2),
          expense_date: expenseDate,
          payment_method: paymentMethod,
          notes: notes || null,
          created_by: req.user.id,
        })
        .select("id, branch_id, category_id, expense_title, amount, expense_date, payment_method, notes, created_by, created_at")
        .single();

      if (insertError) throw insertError;

      const { error: auditError } = await supabaseAdmin.from("audit_logs").insert({
        branch_id: branchId,
        user_id: req.user.id,
        action: "CREATE_EXPENSE",
        table_name: "expenses",
        record_id: expense.id,
        details: {
          expense_title: expenseTitle,
          amount: Number(amount).toFixed(2),
          expense_date: expenseDate,
          payment_method: paymentMethod,
          category_id: categoryId || null,
        },
      });

      if (auditError) {
        const { error: rollbackError } = await supabaseAdmin
          .from("expenses")
          .delete()
          .eq("id", expense.id);

        if (rollbackError) {
          return sendError(res, {
            status: 500,
            message: "Expense audit could not be saved and the new expense could not be rolled back. Contact the Owner before retrying.",
            logLabel: `Expense audit rollback failed (${expense.id}):`,
            error: rollbackError,
          });
        }

        throw auditError;
      }

      return sendSuccess(res, {
        status: 201,
        message: "Expense saved successfully.",
        data: { expense },
      });
    } catch (error) {
      return sendError(res, {
        status: 500,
        message: "Unable to save expense.",
        logLabel: "Expenses POST error:",
        error,
      });
    }
  }
);

router.get("/categories", authenticate({ roles: ["owner", "admin"] }), async (_req, res) => {
  try {
    const { data, error } = await supabaseAdmin
      .from("expense_categories")
      .select("id, category_name, is_active")
      .order("category_name");
    if (error) throw error;
    return sendSuccess(res, { message: "Expense categories loaded.", data: { categories: data || [] } });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to load expense categories.",
      logLabel: "Expense categories GET error:",
      error,
    });
  }
});

router.post(
  "/categories",
  authenticate({ roles: ["owner", "admin"] }),
  validateBody(createCategorySchema),
  async (req, res) => {
    try {
      const name = String(req.validatedBody.category_name || "").trim();
      const { data, error } = await supabaseAdmin
        .from("expense_categories")
        .insert({ category_name: name, is_active: true })
        .select("id, category_name, is_active")
        .single();
      if (error) {
        if (error.code === "23505") {
          return sendError(res, { status: 409, message: "This expense category already exists." });
        }
        throw error;
      }
      return sendSuccess(res, { status: 201, message: "Category created.", data: { category: data } });
    } catch (error) {
      return sendError(res, {
        status: 500,
        message: "Unable to create expense category.",
        logLabel: "Expense category POST error:",
        error,
      });
    }
  }
);

router.patch(
  "/categories/:categoryId",
  authenticate({ roles: ["owner", "admin"] }),
  validateBody(updateCategorySchema),
  async (req, res) => {
    try {
      const updates = {};
      if (req.validatedBody.category_name !== undefined) {
        updates.category_name = String(req.validatedBody.category_name).trim();
      }
      if (req.validatedBody.is_active !== undefined) {
        updates.is_active = Boolean(req.validatedBody.is_active);
      }
      const { data, error } = await supabaseAdmin
        .from("expense_categories")
        .update(updates)
        .eq("id", req.params.categoryId)
        .select("id, category_name, is_active")
        .maybeSingle();
      if (error) throw error;
      if (!data) return sendError(res, { status: 404, message: "Category not found." });
      return sendSuccess(res, { message: "Category updated.", data: { category: data } });
    } catch (error) {
      return sendError(res, {
        status: 500,
        message: "Unable to update expense category.",
        logLabel: "Expense category PATCH error:",
        error,
      });
    }
  }
);

module.exports = router;
