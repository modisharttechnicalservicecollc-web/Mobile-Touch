const express = require("express");
const router = express.Router();
const supabaseAdmin = require("../supabase");
const { authenticate } = require("../middleware/authMiddleware");
const { validateBody } = require("../middleware/validateBody");
const { createPurchaseSchema } = require("../validation/schemas");
const { sendSuccess, sendError, safeBusinessErrorMessage } = require("../utils/apiResponse");

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

router.get("/", authenticate({ roles: ["owner", "admin"] }), async (req, res) => {
  try {
    const profile = req.profile;
    if (profile.role !== "owner" && !profile.branch_id) {
      return sendError(res, { status: 403, message: "No branch assigned to this account." });
    }

    const requestedBranchId =
      profile.role === "owner" &&
      typeof req.query.branch_id === "string" &&
      req.query.branch_id.trim()
        ? req.query.branch_id.trim()
        : null;
    const branchFilter = profile.role === "owner" ? requestedBranchId : profile.branch_id;

    let query = supabaseAdmin
      .from("purchases")
      .select(
        "id, purchase_number, branch_id, supplier_id, supplier_name, purchase_date, total_amount, notes, status, created_by, created_at, branches(branch_code, branch_name), suppliers(supplier_name), purchase_items(id, product_id, quantity, purchase_price, products(product_code, product_name))"
      )
      .order("purchase_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(200);

    if (branchFilter) {
      query = query.eq("branch_id", branchFilter);
    }
    if (DATE_RE.test(String(req.query.from || ""))) {
      query = query.gte("purchase_date", String(req.query.from));
    }
    if (DATE_RE.test(String(req.query.to || ""))) {
      query = query.lte("purchase_date", String(req.query.to));
    }

    const { data, error } = await query;
    if (error) throw error;

    const rows = data || [];
    const creatorIds = Array.from(new Set(rows.map((r) => r.created_by).filter(Boolean)));
    const creatorMap = new Map();
    if (creatorIds.length > 0) {
      const { data: profiles } = await supabaseAdmin
        .from("profiles")
        .select("id, full_name")
        .in("id", creatorIds);
      for (const p of profiles || []) {
        creatorMap.set(p.id, p.full_name || "");
      }
    }

    const purchases = rows.map((row) => ({
      id: row.id,
      purchase_number: row.purchase_number,
      branch_id: row.branch_id,
      branch: row.branches || null,
      supplier_id: row.supplier_id,
      supplier_name: row.suppliers?.supplier_name || row.supplier_name || "Unregistered Supplier",
      purchase_date: row.purchase_date,
      total_amount: Number(row.total_amount || 0),
      notes: row.notes || "",
      status: row.status || "completed",
      created_by: row.created_by,
      created_by_name: creatorMap.get(row.created_by) || "Unknown",
      created_at: row.created_at,
      items_count: (row.purchase_items || []).length,
      items: (row.purchase_items || []).map((item) => {
        const qty = Number(item.quantity || 0);
        const price = Number(item.purchase_price || 0);
        return {
          id: item.id,
          product_id: item.product_id,
          product_code: item.products?.product_code || "",
          product_name: item.products?.product_name || "Unknown Product",
          quantity: qty,
          purchase_price: price,
          line_total: Math.round(qty * price * 100) / 100,
        };
      }),
    }));

    return sendSuccess(res, {
      message: "Purchases loaded.",
      data: { purchases },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to load purchase history.",
      logLabel: "Purchases GET error:",
      error,
    });
  }
});

router.post(
  "/",
  authenticate({ roles: ["owner", "admin"] }),
  validateBody(createPurchaseSchema),
  async (req, res) => {
    try {
      const {
        branch_id,
        purchase_number,
        supplier_id,
        supplier_name,
        purchase_date,
        notes,
        items,
      } = req.validatedBody;

      const isUnregisteredSupplier = supplier_id === "other";
      const unregisteredSupplierName = typeof supplier_name === "string" ? supplier_name.trim() : "";

      if (isUnregisteredSupplier && !unregisteredSupplierName) {
        return sendError(res, {
          status: 400,
          message: "Unregistered supplier name is required.",
        });
      }

      if (req.profile.role === "admin" && req.profile.branch_id !== branch_id) {
        return sendError(res, {
          status: 403,
          message: "Admin can create purchases only for the assigned branch.",
        });
      }

      const rpcItems = items.map((item) => ({
        product_id: item.product_id,
        quantity: item.quantity,
        purchase_price: item.purchase_price,
      }));

      const { data, error } = await supabaseAdmin.rpc(
        "create_purchase_transaction_with_supplier",
        {
          p_user_id: req.user.id,
          p_branch_id: branch_id,
          p_purchase_number: purchase_number,
          p_supplier_id: isUnregisteredSupplier || !supplier_id ? null : supplier_id,
          p_supplier_name: isUnregisteredSupplier ? unregisteredSupplierName : null,
          p_purchase_date: purchase_date,
          p_notes: notes || null,
          p_items: rpcItems,
        }
      );

      if (error) {
        return sendError(res, {
          status: 400,
          message: safeBusinessErrorMessage(error, "Unable to save purchase."),
          logLabel: "Purchase RPC error:",
          error,
        });
      }

      return sendSuccess(res, {
        status: 201,
        message: "Purchase saved successfully.",
        data,
      });
    } catch (error) {
      return sendError(res, {
        status: 500,
        message: "Internal server error.",
        logLabel: "Purchase API error:",
        error,
      });
    }
  }
);

module.exports = router;
