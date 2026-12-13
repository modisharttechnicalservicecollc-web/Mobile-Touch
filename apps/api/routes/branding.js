const express = require("express");
const router = express.Router();
const supabaseAdmin = require("../supabase");
const { sendSuccess, sendError } = require("../utils/apiResponse");

// Public read-only branding metadata for login screen, tab title, favicon, and wake-up UI.
// Exposes only shop name, logo_url, theme_color, and instagram_url — never secrets or contact PII.
router.get("/", async (req, res) => {
  try {
    const branchId = typeof req.query.branch_id === "string" ? req.query.branch_id.trim() : "";
    const buildQuery = (columns) => {
      let q = supabaseAdmin
        .from("branches")
        .select(columns)
        .eq("is_active", true)
        .order("branch_code", { ascending: true })
        .limit(1);
      if (branchId && /^[0-9a-f-]{36}$/i.test(branchId)) {
        q = q.eq("id", branchId);
      }
      return q;
    };

    let { data, error } = await buildQuery("branch_name, invoice_shop_name, logo_url, invoice_settings, instagram_url");
    if (error && (error.code === "42703" || /instagram_url|invoice_shop_name/i.test(error.message || ""))) {
      ({ data, error } = await buildQuery("branch_name, logo_url, invoice_settings"));
    }
    if (error) throw error;

    const branch = (data || [])[0] || null;
    const rawTheme = branch?.invoice_settings?.theme_color;
    const themeColor =
      typeof rawTheme === "string" && /^#[0-9a-fA-F]{6}$/.test(rawTheme.trim())
        ? rawTheme.trim()
        : "#243e70";
    const configuredShopName =
      typeof branch?.invoice_shop_name === "string" && branch.invoice_shop_name.trim()
        ? branch.invoice_shop_name.trim()
        : "";

    return sendSuccess(res, {
      message: "Branding loaded.",
      data: {
        shop_name: configuredShopName || "Mobile Touch",
        logo_url: branch?.logo_url || null,
        theme_color: themeColor,
        instagram_url: branch?.instagram_url || null,
      },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to load branding.",
      logLabel: "Branding GET error:",
      error,
    });
  }
});

module.exports = router;
