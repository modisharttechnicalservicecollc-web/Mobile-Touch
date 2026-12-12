const express = require("express");
const router = express.Router();
const supabaseAdmin = require("../supabase");
const { authenticate } = require("../middleware/authMiddleware");
const { validateUuidParam } = require("../middleware/validateUuid");
const { validateBody } = require("../middleware/validateBody");
const { createCustomerSchema, updateCustomerSchema } = require("../validation/schemas");
const { sendSuccess, sendError } = require("../utils/apiResponse");

router.param("id", validateUuidParam("id"));

async function writeCustomerAudit(req, action, customer, details) {
  const { error } = await supabaseAdmin.from("audit_logs").insert({
    branch_id: req.profile.branch_id || null,
    user_id: req.user.id,
    action,
    table_name: "customers",
    record_id: customer.id,
    details,
  });

  if (error) {
    console.error("Customer audit log error:", error.message);
  }
}

function cleanMobile(value) {
  return String(value || "").replace(/\D/g, "");
}

// GET: Complete customer list — Owner/Admin only
router.get("/", authenticate({ roles: ["owner", "admin"] }), async (req, res) => {
  try {
    const search = String(req.query.search || "").trim();
    const includeInactive = req.query.include_inactive === "true";

    let query = supabaseAdmin
      .from("customers")
      .select("id, mobile, customer_name, alternate_mobile, address, created_at, is_active")
      .order("created_at", { ascending: false })
      .limit(500);

    if (!includeInactive) {
      query = query.eq("is_active", true);
    }

    if (search) {
      const digits = cleanMobile(search);
      query = query.or(`customer_name.ilike.%${search}%,mobile.ilike.%${digits}%`);
    }

    const { data, error } = await query;
    if (error) throw error;

    return sendSuccess(res, {
      message: "Customers loaded.",
      data: { customers: data || [] },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to load customers.",
      logLabel: "Customers GET error:",
      error,
    });
  }
});

// GET: Exact mobile lookup — Owner/Admin/Staff for Billing only
router.get("/lookup", authenticate({ roles: ["owner", "admin", "staff"] }), async (req, res) => {
  try {
    const mobile = cleanMobile(req.query.mobile);

    if (!/^\d{10}$/.test(mobile)) {
      return sendError(res, {
        status: 400,
        message: "Enter a valid 10-digit mobile number.",
      });
    }

    const { data, error } = await supabaseAdmin
      .from("customers")
      .select("id, mobile, customer_name, alternate_mobile, address")
      .eq("mobile", mobile)
      .eq("is_active", true)
      .maybeSingle();

    if (error) throw error;

    return sendSuccess(res, {
      message: "Customer lookup completed.",
      data: { customer: data || null },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to search customer.",
      logLabel: "Customer lookup error:",
      error,
    });
  }
});

// POST: Register customer — Owner/Admin/Staff
router.post(
  "/",
  authenticate({ roles: ["owner", "admin", "staff"] }),
  validateBody(createCustomerSchema),
  async (req, res) => {
    try {
      const mobile = cleanMobile(req.validatedBody.mobile);
      const customerName = req.validatedBody.customer_name;
      const alternateMobile = cleanMobile(req.validatedBody.alternate_mobile);
      const address = String(req.validatedBody.address || "").trim();

      if (!/^\d{10}$/.test(mobile)) {
        return sendError(res, {
          status: 400,
          message: "Enter a valid 10-digit mobile number.",
        });
      }

      if (alternateMobile && !/^\d{10}$/.test(alternateMobile)) {
        return sendError(res, {
          status: 400,
          message: "Alternate mobile must contain 10 digits.",
        });
      }

      const { data: existing, error: checkError } = await supabaseAdmin
        .from("customers")
        .select("id, is_active")
        .eq("mobile", mobile)
        .maybeSingle();

      if (checkError) throw checkError;

      if (existing) {
        return sendError(res, {
          status: 409,
          message: existing.is_active
            ? "Customer with this mobile number already exists."
            : "Customer exists but is inactive. Ask Owner/Admin to reactivate it.",
        });
      }

      const { data: customer, error } = await supabaseAdmin
        .from("customers")
        .insert({
          mobile,
          customer_name: customerName,
          alternate_mobile: alternateMobile || null,
          address: address || null,
          is_active: true,
        })
        .select("id, mobile, customer_name, alternate_mobile, address, created_at, is_active")
        .single();

      if (error) throw error;

      await writeCustomerAudit(req, "create", customer, {
        customer_name: customerName,
        mobile,
      });

      return sendSuccess(res, {
        status: 201,
        message: "Customer registered successfully.",
        data: { customer },
      });
    } catch (error) {
      if (error.code === "23505") {
        return sendError(res, {
          status: 409,
          message: "Customer with this mobile number already exists.",
        });
      }

      return sendError(res, {
        status: 500,
        message: "Unable to register customer.",
        logLabel: "Customer POST error:",
        error,
      });
    }
  }
);

// PATCH: Edit details or activate/deactivate — Owner/Admin only
router.patch(
  "/:id",
  authenticate({ roles: ["owner", "admin"] }),
  validateBody(updateCustomerSchema),
  async (req, res) => {
    try {
      const updates = {};

      if (Object.prototype.hasOwnProperty.call(req.validatedBody, "customer_name")) {
        updates.customer_name = req.validatedBody.customer_name;
      }

      if (Object.prototype.hasOwnProperty.call(req.validatedBody, "mobile")) {
        const mobile = cleanMobile(req.validatedBody.mobile);
        if (!/^\d{10}$/.test(mobile)) {
          return sendError(res, { status: 400, message: "Invalid mobile number." });
        }

        const { data: duplicate, error: duplicateError } = await supabaseAdmin
          .from("customers")
          .select("id")
          .eq("mobile", mobile)
          .neq("id", req.params.id)
          .maybeSingle();

        if (duplicateError) throw duplicateError;

        if (duplicate) {
          return sendError(res, {
            status: 409,
            message: "This mobile number belongs to another customer.",
          });
        }

        updates.mobile = mobile;
      }

      if (Object.prototype.hasOwnProperty.call(req.validatedBody, "alternate_mobile")) {
        const alternate = cleanMobile(req.validatedBody.alternate_mobile);
        if (alternate && !/^\d{10}$/.test(alternate)) {
          return sendError(res, {
            status: 400,
            message: "Alternate mobile must contain 10 digits.",
          });
        }
        updates.alternate_mobile = alternate || null;
      }

      if (Object.prototype.hasOwnProperty.call(req.validatedBody, "address")) {
        updates.address = String(req.validatedBody.address || "").trim() || null;
      }

      if (Object.prototype.hasOwnProperty.call(req.validatedBody, "is_active")) {
        updates.is_active = req.validatedBody.is_active;
      }

      if (Object.keys(updates).length === 0) {
        return sendError(res, {
          status: 400,
          message: "No customer changes supplied.",
        });
      }

      const { data: customer, error } = await supabaseAdmin
        .from("customers")
        .update(updates)
        .eq("id", req.params.id)
        .select("id, mobile, customer_name, alternate_mobile, address, created_at, is_active")
        .maybeSingle();

      if (error) throw error;

      if (!customer) {
        return sendError(res, { status: 404, message: "Customer not found." });
      }

      await writeCustomerAudit(req, "update", customer, updates);

      return sendSuccess(res, {
        message: "Customer updated successfully.",
        data: { customer },
      });
    } catch (error) {
      if (error.code === "23505") {
        return sendError(res, {
          status: 409,
          message: "Customer mobile number already exists.",
        });
      }

      return sendError(res, {
        status: 500,
        message: "Unable to update customer.",
        logLabel: "Customer PATCH error:",
        error,
      });
    }
  }
);

module.exports = router;
