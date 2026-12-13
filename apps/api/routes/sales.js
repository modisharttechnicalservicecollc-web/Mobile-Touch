const crypto = require("node:crypto");
const express = require("express");
const router = express.Router();

const supabaseAdmin = require("../supabase");
const { authenticate } = require("../middleware/authMiddleware");
const { validateUuidParam } = require("../middleware/validateUuid");
const { validateBody } = require("../middleware/validateBody");
const { createSaleSchema, cancelSaleSchema } = require("../validation/schemas");
const { sendSuccess, sendError, safeBusinessErrorMessage } = require("../utils/apiResponse");
const { signProductPhotoMap } = require("../utils/productPhotos");
const { getBusinessDayBounds } = require("../utils/businessTime");

router.param("saleId", validateUuidParam("saleId"));

// Get bill history (supports optional ?today=true&branch_id=...&limit=20 for Billing recent bills)
router.get("/", authenticate({ roles: ["owner", "admin", "staff"] }), async (req, res) => {
  try {
    const profile = req.profile;
    const requestedLimit = Number(req.query.limit);
    const limit = Number.isInteger(requestedLimit) && requestedLimit > 0 && requestedLimit <= 200
      ? requestedLimit
      : 200;

    let query = supabaseAdmin
      .from("sales")
      .select("*, branches(branch_code, branch_name)")
      .order("invoice_date", { ascending: false })
      .limit(limit);

    // Only owner can view bills across all branches
    if (profile.role !== "owner") {
      if (!profile.branch_id) {
        return sendError(res, {
          status: 403,
          message: "No branch assigned to this account.",
        });
      }

      query = query.eq("branch_id", profile.branch_id);
    } else if (typeof req.query.branch_id === "string" && req.query.branch_id.trim()) {
      query = query.eq("branch_id", req.query.branch_id.trim());
    }

    if (req.query.today === "true") {
      const { fromIso, toIso } = getBusinessDayBounds();
      query = query.gte("invoice_date", fromIso).lt("invoice_date", toIso);
    }

    const { data: sales, error } = await query;

    if (error) {
      return sendError(res, {
        status: 400,
        message: "Unable to load bill history.",
        logLabel: "Bill history error:",
        error,
      });
    }

    return sendSuccess(res, {
      message: "Bill history loaded.",
      data: { sales: sales || [] },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Internal server error.",
      logLabel: "Bill history API error:",
      error,
    });
  }
});

// Get saved invoice details for re-print (Owner, Admin, Staff within own branch)
router.get("/:saleId/invoice", authenticate({ roles: ["owner", "admin", "staff"] }), async (req, res) => {
  try {
    const profile = req.profile;

    if (profile.role !== "owner" && !profile.branch_id) {
      return sendError(res, {
        status: 403,
        message: "No branch assigned to this account.",
      });
    }

    const { data: sale, error: saleError } = await supabaseAdmin
      .from("sales")
      .select(
        "id, invoice_number, branch_id, customer_id, customer_name, customer_mobile, payment_method, invoice_date, subtotal, discount_type, discount_value, discount_amount, gst_enabled, gst_rate, gst_amount, grand_total, status, cancellation_reason, created_by"
      )
      .eq("id", req.params.saleId)
      .maybeSingle();

    if (saleError) throw saleError;
    if (!sale) {
      return sendError(res, { status: 404, message: "Bill not found." });
    }

    if (profile.role !== "owner" && sale.branch_id !== profile.branch_id) {
      return sendError(res, {
        status: 403,
        message: "You can only view invoices for your assigned branch.",
      });
    }

    const [itemsResult, branchResult, cashierResult, customerResult] = await Promise.all([
      supabaseAdmin
        .from("sale_items")
        .select("id, product_id, quantity, selling_price, warranty_enabled, serial_number, serial_numbers, gst_rate, price_includes_gst, taxable_amount, gst_amount, line_total, products(product_name, product_code, photo_path, compatible_models)")
        .eq("sale_id", sale.id)
        .order("id"),
      (async () => {
        let br = await supabaseAdmin
          .from("branches")
          .select("branch_code, branch_name, invoice_shop_name, address, phone, gst_number, logo_url, social_media, invoice_settings, instagram_url, gst_registration_type")
          .eq("id", sale.branch_id)
          .maybeSingle();
        if (br.error && (br.error.code === "42703" || /instagram_url|gst_registration_type|invoice_shop_name/i.test(br.error.message || ""))) {
          br = await supabaseAdmin
            .from("branches")
            .select("branch_code, branch_name, address, phone, gst_number, logo_url, social_media, invoice_settings")
            .eq("id", sale.branch_id)
            .maybeSingle();
        }
        return br;
      })(),
      sale.created_by
        ? supabaseAdmin.from("profiles").select("full_name").eq("id", sale.created_by).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      sale.customer_id
        ? supabaseAdmin.from("customers").select("address").eq("id", sale.customer_id).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);

    const failed = [itemsResult.error, branchResult.error, cashierResult.error, customerResult.error].find(Boolean);
    if (failed) throw failed;

    const photoUrls = await signProductPhotoMap(
      supabaseAdmin,
      (itemsResult.data || []).map((item) => item.products?.photo_path)
    );
    const itemsWithPhotos = (itemsResult.data || []).map((item) => ({
      ...item,
      products: item.products
        ? {
            ...item.products,
            photo_url: item.products.photo_path
              ? photoUrls.get(item.products.photo_path) || null
              : null,
          }
        : null,
    }));

    return sendSuccess(res, {
      message: "Invoice loaded.",
      data: {
        sale,
        items: itemsWithPhotos,
        branch: branchResult.data || null,
        cashier_name: cashierResult.data?.full_name || "-",
        customer_address: customerResult.data?.address || "-",
      },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to load invoice for printing.",
      logLabel: "Invoice fetch API error:",
      error,
    });
  }
});

// Record an invoice reprint audit entry (Owner, Admin, Staff within own branch)
router.post("/:saleId/reprint", authenticate({ roles: ["owner", "admin", "staff"] }), async (req, res) => {
  try {
    const profile = req.profile;

    if (profile.role !== "owner" && !profile.branch_id) {
      return sendError(res, {
        status: 403,
        message: "No branch assigned to this account.",
      });
    }

    const { data: sale, error: saleError } = await supabaseAdmin
      .from("sales")
      .select("id, invoice_number, branch_id")
      .eq("id", req.params.saleId)
      .maybeSingle();

    if (saleError) throw saleError;
    if (!sale) {
      return sendError(res, { status: 404, message: "Bill not found." });
    }

    if (profile.role !== "owner" && sale.branch_id !== profile.branch_id) {
      return sendError(res, {
        status: 403,
        message: "You can only reprint invoices for your assigned branch.",
      });
    }

    const reprintedAt = new Date().toISOString();
    const reprintedBy = req.profile.full_name || "-";
    const { error: auditError } = await supabaseAdmin.from("audit_logs").insert({
      branch_id: sale.branch_id,
      user_id: req.user.id,
      action: "invoice_reprinted",
      table_name: "sales",
      record_id: sale.id,
      details: {
        invoice_number: sale.invoice_number,
        reprinted_by_id: req.user.id,
        reprinted_by_name: reprintedBy,
        reprinted_at: reprintedAt,
      },
    });

    if (auditError) throw auditError;

    return sendSuccess(res, {
      message: "Invoice reprint recorded.",
      data: {
        reprinted_by: reprintedBy,
        reprinted_at: reprintedAt,
      },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to record invoice reprint.",
      logLabel: "Invoice reprint audit error:",
      error,
    });
  }
});

// Create a new bill
router.post(
  "/",
  authenticate({ roles: ["owner", "admin", "staff"] }),
  validateBody(createSaleSchema),
  async (req, res) => {
    try {
      const userId = req.user.id;
      const profile = req.profile;
      const {
        branch_id,
        invoice_number,
        customer_id,
        customer_name,
        customer_mobile,
        payment_method,
        discount_type,
        discount_value,
        gst_enabled,
        gst_rate,
        items,
      } = req.validatedBody;

      // Owner can select a branch; Admin and Staff are restricted to their assigned branch.
      let selectedBranch = branch_id;

      if (profile.role === "admin" || profile.role === "staff") {
        if (!profile.branch_id) {
          return sendError(res, {
            status: 403,
            message: "No branch assigned to this account.",
          });
        }

        if (branch_id && branch_id !== profile.branch_id) {
          return sendError(res, {
            status: 403,
            message: "You can only create bills for your assigned branch.",
          });
        }

        selectedBranch = profile.branch_id;
      }

      if (!selectedBranch) {
        return sendError(res, {
          status: 400,
          message: "Branch is required.",
        });
      }

      const hasOverride =
        Array.isArray(items) &&
        items.some(
          (item) =>
            Boolean(item.gst_mode_override) ||
            (item.gst_rate_override !== undefined && item.gst_rate_override !== null)
        );
      if (hasOverride && profile.role === "staff") {
        return sendError(res, {
          status: 403,
          message: "Only owner or admin can override GST on a bill line.",
        });
      }

      const parsedGstRate = Boolean(gst_enabled) ? Number(gst_rate) : 0;

      const { data, error } = await supabaseAdmin.rpc("create_sale_transaction", {
        p_user_id: userId,
        p_branch_id: selectedBranch,
        p_invoice_number: invoice_number,
        p_customer_id: customer_id || null,
        p_customer_name: customer_name || null,
        p_customer_mobile: customer_mobile || null,
        p_payment_method: payment_method,
        p_discount_type: discount_type || null,
        p_discount_value: Number(discount_value || 0),
        p_gst_enabled: Boolean(gst_enabled),
        p_gst_rate: parsedGstRate,
        p_items: items,
      });

      if (error) {
        if (
          error.code === "23505" ||
          /sales_branch_invoice_number_unique|duplicate key/i.test(error.message || "")
        ) {
          return sendError(res, {
            status: 409,
            message: "Duplicate invoice number detected for this branch. Please check bill history and try again.",
            logLabel: "Billing duplicate invoice error:",
            error,
          });
        }

        return sendError(res, {
          status: 400,
          message: safeBusinessErrorMessage(error, "Unable to create bill."),
          logLabel: "Billing transaction error:",
          error,
        });
      }

      return sendSuccess(res, {
        status: 201,
        message: "Bill created successfully.",
        data,
      });
    } catch (error) {
      return sendError(res, {
        status: 500,
        message: "Internal server error.",
        logLabel: "Sales API error:",
        error,
      });
    }
  }
);

// Cancel an existing bill (Owner and branch-scoped Admin only)
router.post(
  "/:saleId/cancel",
  authenticate({ roles: ["owner", "admin"] }),
  validateBody(cancelSaleSchema),
  async (req, res) => {
    try {
      const profile = req.profile;

      if (profile.role === "admin" && !profile.branch_id) {
        return sendError(res, {
          status: 403,
          message: "No branch assigned to this account.",
        });
      }

      const { data, error } = await supabaseAdmin.rpc("cancel_sale_transaction", {
        p_user_id: req.user.id,
        p_sale_id: req.params.saleId,
        p_reason: req.validatedBody.reason,
      });

      if (error) {
        return sendError(res, {
          status: 400,
          message: safeBusinessErrorMessage(error, "Unable to cancel bill."),
          logLabel: "Bill cancel transaction error:",
          error,
        });
      }

      return sendSuccess(res, {
        message: "Bill cancelled successfully.",
        data,
      });
    } catch (error) {
      return sendError(res, {
        status: 500,
        message: "Internal server error.",
        logLabel: "Bill cancel API error:",
        error,
      });
    }
  }
);

// Create a 30-day read-only share link for WhatsApp (Owner, Admin, Staff within own branch)
router.post(
  "/:saleId/share",
  authenticate({ roles: ["owner", "admin", "staff"] }),
  async (req, res) => {
    try {
      const profile = req.profile;

      if (profile.role !== "owner" && !profile.branch_id) {
        return sendError(res, {
          status: 403,
          message: "No branch assigned to this account.",
        });
      }

      const { data: sale, error: saleError } = await supabaseAdmin
        .from("sales")
        .select("id, branch_id, invoice_number, customer_mobile, grand_total, status")
        .eq("id", req.params.saleId)
        .maybeSingle();

      if (saleError) throw saleError;
      if (!sale) {
        return sendError(res, { status: 404, message: "Bill not found." });
      }

      if (String(sale.status || "").toLowerCase() === "cancelled") {
        return sendError(res, {
          status: 400,
          message: "Cancelled bills cannot be shared.",
        });
      }

      if (profile.role !== "owner" && sale.branch_id !== profile.branch_id) {
        return sendError(res, {
          status: 403,
          message: "You can only share bills for your assigned branch.",
        });
      }

      let branchResult = await supabaseAdmin
        .from("branches")
        .select("branch_name, instagram_url")
        .eq("id", sale.branch_id)
        .maybeSingle();

      if (
        branchResult.error &&
        (branchResult.error.code === "42703" || /instagram_url/i.test(branchResult.error.message || ""))
      ) {
        branchResult = await supabaseAdmin
          .from("branches")
          .select("branch_name")
          .eq("id", sale.branch_id)
          .maybeSingle();
      }

      const { data: branch, error: branchError } = branchResult;

      if (branchError) throw branchError;

      const rawToken = crypto.randomBytes(32).toString("base64url");
      const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

      const { error: insertError } = await supabaseAdmin
        .from("invoice_share_tokens")
        .insert({
          sale_id: sale.id,
          branch_id: sale.branch_id,
          token_hash: tokenHash,
          expires_at: expiresAt,
          created_by: req.user.id,
        });

      if (insertError) throw insertError;

      const { error: auditError } = await supabaseAdmin.from("audit_logs").insert({
        branch_id: sale.branch_id,
        user_id: req.user.id,
        action: "invoice_share_created",
        table_name: "invoice_share_tokens",
        record_id: sale.id,
        details: {
          invoice_number: sale.invoice_number,
          expires_at: expiresAt,
        },
      });

      if (auditError) throw auditError;

      const configuredOrigin = (
        process.env.APP_PUBLIC_URL ||
        process.env.RENDER_EXTERNAL_URL ||
        ""
      )
        .trim()
        .replace(/\/+$/, "");

      const sharePath = `/bill/${rawToken}`;
      const shareUrl = configuredOrigin ? `${configuredOrigin}${sharePath}` : sharePath;

      return sendSuccess(res, {
        status: 201,
        message: "Share link created.",
        data: {
          share_url: shareUrl,
          share_path: sharePath,
          expires_at: expiresAt,
          invoice_number: sale.invoice_number,
          customer_mobile: sale.customer_mobile || "",
          grand_total: Number(sale.grand_total || 0),
          shop_name: branch?.branch_name || "Mobile Touch",
          instagram_url: branch?.instagram_url || null,
        },
      });
    } catch (error) {
      return sendError(res, {
        status: 500,
        message: "Unable to create share link.",
        logLabel: "Bill share POST error:",
        error,
      });
    }
  }
);

// Revoke all active share links for a bill (Owner, or Admin within own branch)
router.post(
  "/:saleId/revoke-share",
  authenticate({ roles: ["owner", "admin"] }),
  async (req, res) => {
    try {
      const profile = req.profile;

      if (profile.role !== "owner" && !profile.branch_id) {
        return sendError(res, {
          status: 403,
          message: "No branch assigned to this account.",
        });
      }

      const { data: sale, error: saleError } = await supabaseAdmin
        .from("sales")
        .select("id, branch_id, invoice_number")
        .eq("id", req.params.saleId)
        .maybeSingle();

      if (saleError) throw saleError;
      if (!sale) {
        return sendError(res, { status: 404, message: "Bill not found." });
      }

      if (profile.role !== "owner" && sale.branch_id !== profile.branch_id) {
        return sendError(res, {
          status: 403,
          message: "You can only revoke share links for your assigned branch.",
        });
      }

      const nowIso = new Date().toISOString();
      const { data: revokedRows, error: revokeError } = await supabaseAdmin
        .from("invoice_share_tokens")
        .update({ revoked_at: nowIso })
        .eq("sale_id", sale.id)
        .is("revoked_at", null)
        .select("id");

      if (revokeError) throw revokeError;

      const revokedCount = (revokedRows || []).length;
      const { error: auditError } = await supabaseAdmin.from("audit_logs").insert({
        branch_id: sale.branch_id,
        user_id: req.user.id,
        action: "invoice_share_revoked",
        table_name: "invoice_share_tokens",
        record_id: sale.id,
        details: {
          invoice_number: sale.invoice_number,
          revoked_count: revokedCount,
          revoked_at: nowIso,
        },
      });

      if (auditError) throw auditError;

      return sendSuccess(res, {
        message: "Share links revoked for this bill.",
        data: { revoked_count: revokedCount },
      });
    } catch (error) {
      return sendError(res, {
        status: 500,
        message: "Unable to revoke share links.",
        logLabel: "Bill revoke share POST error:",
        error,
      });
    }
  }
);

module.exports = router;
