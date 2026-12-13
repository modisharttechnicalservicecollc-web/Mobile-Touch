const express = require("express");
const router = express.Router();
const supabaseAdmin = require("../supabase");
const { authenticate } = require("../middleware/authMiddleware");
const { validateBody } = require("../middleware/validateBody");
const { updateProfileSettingsSchema, updateBranchSettingsSchema } = require("../validation/schemas");
const { sendSuccess, sendError } = require("../utils/apiResponse");
const DEFAULT_INVOICE_SETTINGS = {
  paper_size: "A5",
  title: "Retail Invoice",
  subtitle: "Mobile Accessories Store",
  show_logo: true,
  show_gst_number: true,
  show_warranty_serial: true,
  footer: "Thank you for shopping with us!",
  theme_color: "#243e70",
};

function normalizeInvoiceSettings(input, current, allowThemeChange = true) {
  const value = { ...DEFAULT_INVOICE_SETTINGS, ...(current || {}), ...(input || {}) };
  if (!["A5", "A4", "80mm"].includes(value.paper_size)) throw new Error("Invoice paper size must be A5, A4, or 80mm");
  for (const key of ["show_logo", "show_gst_number", "show_warranty_serial"]) {
    if (typeof value[key] !== "boolean") throw new Error(`Invoice option ${key} must be enabled or disabled`);
  }
  if (typeof value.title !== "string" || value.title.trim().length < 2 || value.title.trim().length > 50) {
    throw new Error("Invoice heading must be 2 to 50 characters");
  }
  if (typeof value.subtitle !== "string" || value.subtitle.trim().length > 100) {
    throw new Error("Invoice subtitle cannot exceed 100 characters");
  }
  if (typeof value.footer !== "string" || value.footer.length > 300) {
    throw new Error("Invoice footer cannot exceed 300 characters");
  }
  const rawColor = allowThemeChange
    ? value.theme_color
    : current?.theme_color || DEFAULT_INVOICE_SETTINGS.theme_color;
  const themeColor = typeof rawColor === "string" ? rawColor.trim() : DEFAULT_INVOICE_SETTINGS.theme_color;
  if (!/^#[0-9a-fA-F]{6}$/.test(themeColor)) {
    throw new Error("Brand theme colour must be a 6-digit hex code (e.g. #243e70)");
  }
  return {
    paper_size: value.paper_size,
    title: value.title.trim(),
    subtitle: value.subtitle.trim(),
    show_logo: value.show_logo,
    show_gst_number: value.show_gst_number,
    show_warranty_serial: value.show_warranty_serial,
    footer: value.footer.trim(),
    theme_color: themeColor,
  };
}

const INSTAGRAM_URL_RE = /^https:\/\/(www\.)?instagram\.com\/[A-Za-z0-9._/?=&%-]+$/i;

function normalizeInstagramUrl(input) {
  if (input === null || input === undefined) return null;
  const trimmed = String(input).trim();
  if (!trimmed) return null;
  if (!INSTAGRAM_URL_RE.test(trimmed)) {
    throw new Error("Instagram link must start with https://instagram.com/ or https://www.instagram.com/");
  }
  return trimmed;
}

function legacyHandleToInstagramUrl(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return null;
  if (/^https?:\/\/(www\.)?instagram\.com\//i.test(trimmed)) {
    const https = trimmed.replace(/^http:\/\//i, "https://");
    return INSTAGRAM_URL_RE.test(https) ? https : null;
  }
  const handle = trimmed.replace(/^@+/, "").replace(/^\/+/, "").split(/[/?#]/)[0]?.trim();
  if (!handle) return null;
  const candidate = `https://www.instagram.com/${handle}`;
  return INSTAGRAM_URL_RE.test(candidate) ? candidate : null;
}

function normalizeMonthlyTarget(input) {
  if (input === null || input === undefined || input === "") return null;
  const num = Number(input);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error("Monthly sales target must be 0 or greater");
  }
  return Math.round(num * 100) / 100;
}

function normalizeSocialMedia(input, current) {
  const existing = current && typeof current === "object" && !Array.isArray(current) ? current : {};
  const incoming = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const merged = { ...existing, ...incoming };
  const social = { ...merged };
  for (const key of ["whatsapp", "instagram", "facebook"]) {
    const value = merged[key] == null ? "" : String(merged[key]).trim();
    if (value.length > 100) throw new Error(`${key} details cannot exceed 100 characters`);
    social[key] = value;
  }
  return social;
}

function isValidInvoiceLogo(value) {
  if (!value) return true;
  if (value.length > 1024 * 1024) return false;
  if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(value)) return true;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

async function writeAudit({ userId, branchId, action, recordId, details }) {
  const { error } = await supabaseAdmin.from("audit_logs").insert({
    branch_id: branchId || null,
    user_id: userId,
    action,
    table_name: action === "UPDATE_PROFILE" ? "profiles" : "branches",
    record_id: recordId,
    details,
  });
  if (error) throw error;
}

router.get("/", authenticate({ roles: ["owner", "admin"] }), async (req, res) => {
  try {
    let branchQuery = supabaseAdmin
      .from("branches")
      .select("id, branch_code, branch_name, invoice_shop_name, address, phone, gst_number, logo_url, social_media, invoice_settings, monthly_sales_target, instagram_url, gst_registration_type, is_active")
      .eq("is_active", true)
      .order("branch_name");

    if (req.profile.role === "admin") {
      branchQuery = branchQuery.eq("id", req.profile.branch_id);
    }

    const { data: branches, error } = await branchQuery;
    if (error) throw error;

    const normalizedBranches = (branches || []).map((b) => ({
      ...b,
      instagram_url: b.instagram_url || legacyHandleToInstagramUrl(b.social_media?.instagram),
    }));

    return sendSuccess(res, {
      message: "Settings loaded.",
      data: {
        profile: {
          full_name: req.profile.full_name,
          role: req.profile.role,
          branch_id: req.profile.branch_id,
          email: req.user.email || null,
        },
        branches: normalizedBranches,
      },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to load settings.",
      logLabel: "Settings GET error:",
      error,
    });
  }
});

router.patch(
  "/profile",
  authenticate({ roles: ["owner", "admin"] }),
  validateBody(updateProfileSettingsSchema),
  async (req, res) => {
    try {
      const fullName = req.validatedBody.full_name;

      const { data: profile, error } = await supabaseAdmin
        .from("profiles")
        .update({ full_name: fullName })
        .eq("id", req.profile.id)
        .select("id, full_name, role, branch_id, mobile_number")
        .single();

      if (error) throw error;

      try {
        await writeAudit({
          userId: req.profile.id,
          branchId: req.profile.branch_id,
          action: "UPDATE_PROFILE",
          recordId: req.profile.id,
          details: { full_name: { from: req.profile.full_name, to: fullName } },
        });
      } catch (auditError) {
        const { error: rollbackError } = await supabaseAdmin
          .from("profiles")
          .update({ full_name: req.profile.full_name })
          .eq("id", req.profile.id);

        if (rollbackError) {
          return sendError(res, {
            status: 500,
            message: "Profile audit could not be saved and the change could not be rolled back. Contact the Owner.",
            logLabel: "Profile audit rollback failed:",
            error: rollbackError,
          });
        }
        throw auditError;
      }

      return sendSuccess(res, {
        message: "Profile updated successfully.",
        data: { profile },
      });
    } catch (error) {
      return sendError(res, {
        status: 500,
        message: "Unable to update account name.",
        logLabel: "Settings profile PATCH error:",
        error,
      });
    }
  }
);

router.patch(
  "/branch",
  authenticate({ roles: ["owner", "admin"] }),
  validateBody(updateBranchSettingsSchema),
  async (req, res) => {
    try {
      const branchId = String(req.validatedBody.branch_id || "");
      if (!branchId) {
        return sendError(res, { status: 400, message: "Select a branch." });
      }
      if (req.profile.role === "admin" && branchId !== req.profile.branch_id) {
        return sendError(res, {
          status: 403,
          message: "Admin can update only the assigned branch.",
        });
      }

      const branchName = String(req.validatedBody.branch_name || "").trim();
      const address = String(req.validatedBody.address || "").trim();
      const phone = String(req.validatedBody.phone || "").trim();
      const gstNumber = String(req.validatedBody.gst_number || "").trim().toUpperCase();

      if (branchName.length < 2 || branchName.length > 100) {
        return sendError(res, { status: 400, message: "Branch name must be 2 to 100 characters." });
      }
      if (address.length > 500 || phone.length > 20 || gstNumber.length > 20) {
        return sendError(res, { status: 400, message: "Branch contact details are too long." });
      }
      if (gstNumber && !/^[0-9A-Z]{15}$/.test(gstNumber)) {
        return sendError(res, { status: 400, message: "Enter a valid 15-character GST number." });
      }
      if (phone && !/^[+0-9() -]{7,20}$/.test(phone)) {
        return sendError(res, { status: 400, message: "Enter a valid branch phone number." });
      }

      const { data: previous, error: fetchError } = await supabaseAdmin
        .from("branches")
        .select("id, branch_code, branch_name, address, phone, gst_number, logo_url, invoice_settings, social_media, monthly_sales_target, instagram_url, is_active")
        .eq("id", branchId)
        .eq("is_active", true)
        .maybeSingle();

      if (fetchError) throw fetchError;
      if (!previous) {
        return sendError(res, { status: 404, message: "Active branch not found." });
      }

      const logoUrl = req.validatedBody.logo_url === undefined
        ? previous.logo_url
        : String(req.validatedBody.logo_url || "").trim() || null;
      if (!isValidInvoiceLogo(logoUrl)) {
        return sendError(res, {
          status: 400,
          message: "Upload a PNG, JPG or WebP logo up to 750 KB, or use an HTTPS image URL.",
        });
      }

      let invoiceSettings;
      try {
        invoiceSettings = normalizeInvoiceSettings(
          req.validatedBody.invoice_settings,
          previous.invoice_settings,
          req.profile.role === "owner"
        );
      } catch (settingsError) {
        return sendError(res, { status: 400, message: settingsError.message });
      }

      let socialMedia;
      try {
        socialMedia = normalizeSocialMedia(req.validatedBody.social_media, previous.social_media);
      } catch (socialError) {
        return sendError(res, { status: 400, message: socialError.message });
      }

      let monthlySalesTarget = previous.monthly_sales_target ?? null;
      let instagramUrl = previous.instagram_url ?? null;
      let gstRegistrationType = previous.gst_registration_type || "regular";
      if (req.profile.role === "owner") {
        try {
          if (req.validatedBody.monthly_sales_target !== undefined) {
            monthlySalesTarget = normalizeMonthlyTarget(req.validatedBody.monthly_sales_target);
          }
          if (req.validatedBody.instagram_url !== undefined) {
            instagramUrl = normalizeInstagramUrl(req.validatedBody.instagram_url);
          }
          if (req.validatedBody.gst_registration_type !== undefined) {
            gstRegistrationType = req.validatedBody.gst_registration_type;
          }
        } catch (ownerFieldError) {
          return sendError(res, { status: 400, message: ownerFieldError.message });
        }
      }

      const invoiceShopName =
        req.validatedBody.invoice_shop_name !== undefined
          ? String(req.validatedBody.invoice_shop_name || "").trim() || null
          : previous.invoice_shop_name ?? null;

      const updates = {
        branch_name: branchName,
        invoice_shop_name: invoiceShopName,
        address: address || null,
        phone: phone || null,
        gst_number: gstNumber || null,
        logo_url: logoUrl,
        social_media: socialMedia,
        invoice_settings: invoiceSettings,
        monthly_sales_target: monthlySalesTarget,
        instagram_url: instagramUrl,
        gst_registration_type: gstRegistrationType,
      };

      const { data: branch, error: updateError } = await supabaseAdmin
        .from("branches")
        .update(updates)
        .eq("id", branchId)
        .select("id, branch_code, branch_name, invoice_shop_name, address, phone, gst_number, logo_url, invoice_settings, social_media, monthly_sales_target, instagram_url, gst_registration_type, is_active")
        .single();

      if (updateError) throw updateError;

      try {
        await writeAudit({
          userId: req.profile.id,
          branchId,
          action: "UPDATE_BRANCH_SETTINGS",
          recordId: branchId,
          details: {
            before: {
              branch_name: previous.branch_name,
              address: previous.address,
              phone: previous.phone,
              gst_number: previous.gst_number,
              invoice_settings: previous.invoice_settings || DEFAULT_INVOICE_SETTINGS,
              social_media: previous.social_media || {},
              has_logo: Boolean(previous.logo_url),
            },
            after: {
              branch_name: updates.branch_name,
              address: updates.address,
              phone: updates.phone,
              gst_number: updates.gst_number,
              invoice_settings: updates.invoice_settings,
              social_media: updates.social_media,
              has_logo: Boolean(updates.logo_url),
            },
          },
        });
      } catch (auditError) {
        const { error: rollbackError } = await supabaseAdmin
          .from("branches")
          .update({
            branch_name: previous.branch_name,
            address: previous.address,
            phone: previous.phone,
            gst_number: previous.gst_number,
            logo_url: previous.logo_url,
            social_media: previous.social_media,
            invoice_settings: previous.invoice_settings,
          })
          .eq("id", branchId);

        if (rollbackError) {
          return sendError(res, {
            status: 500,
            message: "Branch audit could not be saved and the changes could not be rolled back. Contact the Owner.",
            logLabel: `Branch settings audit rollback failed (${branchId}):`,
            error: rollbackError,
          });
        }
        throw auditError;
      }

      return sendSuccess(res, {
        message: "Branch settings updated successfully.",
        data: { branch },
      });
    } catch (error) {
      return sendError(res, {
        status: 500,
        message: "Unable to update branch details.",
        logLabel: "Settings branch PATCH error:",
        error,
      });
    }
  }
);

module.exports = router;
