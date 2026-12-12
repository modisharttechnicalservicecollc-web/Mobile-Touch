const express = require("express");
const router = express.Router();

const supabaseAdmin = require("../supabase");
const { authenticate } = require("../middleware/authMiddleware");
const { getNativePool } = require("../nativeSessions");
const { validateUuidParam } = require("../middleware/validateUuid");
const { validateBody } = require("../middleware/validateBody");
const { createSupplierSchema, updateSupplierSchema } = require("../validation/schemas");
const { sendSuccess, sendError } = require("../utils/apiResponse");

router.param("id", validateUuidParam("id"));

async function writeSupplierAudit(req, action, supplier, details) {
  const { error } = await supabaseAdmin.from("audit_logs").insert({
    branch_id: req.profile.branch_id || null,
    user_id: req.user.id,
    action,
    table_name: "suppliers",
    record_id: supplier.id,
    details,
  });

  if (error) {
    console.error("Supplier audit log error:", error.message);
  }
}

// GET: List all suppliers
router.get("/", authenticate({ roles: ["owner", "admin"], allowNative: true }), async (req, res) => {
  try {
    if (req.authMode === "native") {
      const { rows } = await getNativePool().query(
        `SELECT id, supplier_name, contact_person, phone, alternate_phone, address,
                gst_number, is_active, created_at
           FROM suppliers
          ORDER BY supplier_name`
      );
      return sendSuccess(res, {
        message: "Suppliers loaded.",
        data: { suppliers: rows },
      });
    }

    const { data, error } = await supabaseAdmin
      .from("suppliers")
      .select(`
        id,
        supplier_name,
        contact_person,
        phone,
        alternate_phone,
        address,
        gst_number,
        is_active,
        created_at
      `)
      .order("supplier_name");

    if (error) throw error;

    return sendSuccess(res, {
      message: "Suppliers loaded.",
      data: { suppliers: data || [] },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to load suppliers.",
      logLabel: "Supplier list error:",
      error,
    });
  }
});

// POST: Create supplier
router.post(
  "/",
  authenticate({ roles: ["owner", "admin"] }),
  validateBody(createSupplierSchema),
  async (req, res) => {
    try {
      const {
        supplier_name,
        contact_person,
        phone,
        alternate_phone,
        address,
        gst_number,
      } = req.validatedBody;

      const { data, error } = await supabaseAdmin
        .from("suppliers")
        .insert({
          supplier_name,
          contact_person: contact_person || null,
          phone: phone || null,
          alternate_phone: alternate_phone || null,
          address: address || null,
          gst_number: gst_number || null,
          is_active: true,
        })
        .select()
        .single();

      if (error) throw error;

      await writeSupplierAudit(req, "supplier_created", data, {
        supplier_name: data.supplier_name,
        contact_person: data.contact_person,
        phone: data.phone,
        alternate_phone: data.alternate_phone,
        gst_number: data.gst_number,
      });

      return sendSuccess(res, {
        status: 201,
        message: "Supplier added successfully.",
        data: { supplier: data },
      });
    } catch (error) {
      return sendError(res, {
        status: 500,
        message: "Unable to add supplier.",
        logLabel: "Supplier creation error:",
        error,
      });
    }
  }
);

// PATCH: Update supplier details or active status
router.patch(
  "/:id",
  authenticate({ roles: ["owner", "admin"] }),
  validateBody(updateSupplierSchema),
  async (req, res) => {
    try {
      const updates = { ...req.validatedBody };

      if (Object.keys(updates).length === 0) {
        return sendError(res, {
          status: 400,
          message: "No valid fields provided.",
        });
      }

      for (const field of [
        "supplier_name",
        "contact_person",
        "phone",
        "alternate_phone",
        "address",
        "gst_number",
      ]) {
        if (Object.prototype.hasOwnProperty.call(updates, field)) {
          updates[field] = updates[field] ? String(updates[field]).trim() || null : null;
        }
      }

      const { data, error } = await supabaseAdmin
        .from("suppliers")
        .update(updates)
        .eq("id", req.params.id)
        .select()
        .single();

      if (error) throw error;

      await writeSupplierAudit(req, "supplier_updated", data, updates);

      return sendSuccess(res, {
        message: "Supplier updated successfully.",
        data: { supplier: data },
      });
    } catch (error) {
      return sendError(res, {
        status: 500,
        message: "Unable to update supplier.",
        logLabel: "Supplier update error:",
        error,
      });
    }
  }
);

module.exports = router;
