const express = require("express");
const router = express.Router();
const supabaseAdmin = require("../supabase");
const { sendSuccess, sendError } = require("../utils/apiResponse");

// Public read-only branding metadata for login screen, tab title, favicon, and wake-up UI.
// Exposes only shop name, logo_url, and theme_color — never secrets or contact PII.
router.get("/", async (req, res) => {
  try {
    const branchId = typeof req.query.branch_id === "string" ? req.query.branch_id.trim() : "";
    let query = supabaseAdmin
      .from("branches")
      .select("branch_name, logo_url, invoice_settings")
      .eq("is_active", true)
      .order("branch_code", { ascending: true })
      .limit(1);

    if (branchId && /^[0-9a-f-]{36}$/i.test(branchId)) {
      query = query.eq("id", branchId);
    }

    const { data, error } = await query;
    if (error) throw error;

    const branch = (data || [])[0] || null;
    const rawTheme = branch?.invoice_settings?.theme_color;
    const themeColor =
      typeof rawTheme === "string" && /^#[0-9a-fA-F]{6}$/.test(rawTheme.trim())
        ? rawTheme.trim()
        : "#243e70";

    return sendSuccess(res, {
      message: "Branding loaded.",
      data: {
        shop_name: branch?.branch_name || "Mobile Touch",
        logo_url: branch?.logo_url || null,
        theme_color: themeColor,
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
