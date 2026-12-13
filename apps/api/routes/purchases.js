const express = require("express");
const router = express.Router();
const supabaseAdmin = require("../supabase");
const { authenticate } = require("../middleware/authMiddleware");
const { validateBody } = require("../middleware/validateBody");
const { createPurchaseSchema } = require("../validation/schemas");
const { sendSuccess, sendError, safeBusinessErrorMessage } = require("../utils/apiResponse");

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
