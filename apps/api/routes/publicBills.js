const crypto = require("node:crypto");
const express = require("express");
const router = express.Router();
const supabaseAdmin = require("../supabase");
const { sendSuccess, sendError } = require("../utils/apiResponse");

const PUBLIC_BILL_WINDOW_MS = 15 * 60 * 1000;
const PUBLIC_BILL_MAX_REQUESTS = 60;
const publicBillHits = new Map();

function hashShareToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

function maskMobile(mobile) {
  const digits = String(mobile || "").replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length <= 4) return digits;
  return `${"*".repeat(digits.length - 4)}${digits.slice(-4)}`;
}

function publicBillRateLimit(req, res, next) {
  const key = req.ip || "anonymous";
  const now = Date.now();
  const entry = publicBillHits.get(key);

  if (!entry || now >= entry.resetAt) {
    publicBillHits.set(key, { count: 1, resetAt: now + PUBLIC_BILL_WINDOW_MS });
    return next();
  }

  if (entry.count >= PUBLIC_BILL_MAX_REQUESTS) {
    return sendError(res, {
      status: 429,
      message: "Too many bill link requests. Please try again later.",
    });
  }

  entry.count += 1;
  return next();
}

// Public read-only invoice lookup by unguessable share token (no auth, no cost prices, no staff details)
router.get("/bill/:token", publicBillRateLimit, async (req, res) => {
  try {
    const rawToken = typeof req.params.token === "string" ? req.params.token.trim() : "";
    if (!/^[A-Za-z0-9_-]{20,128}$/.test(rawToken)) {
      return sendError(res, { status: 410, message: "This link has expired." });
    }

    const tokenHash = hashShareToken(rawToken);
    const { data: tokenRow, error: tokenError } = await supabaseAdmin
      .from("invoice_share_tokens")
      .select("id, token_hash, sale_id, branch_id, expires_at, revoked_at")
      .eq("token_hash", tokenHash)
      .maybeSingle();

    if (tokenError) throw tokenError;

    const storedHash = typeof tokenRow?.token_hash === "string" ? tokenRow.token_hash : "";
    const hashMatches =
      storedHash.length === tokenHash.length &&
      crypto.timingSafeEqual(Buffer.from(storedHash, "utf8"), Buffer.from(tokenHash, "utf8"));

    const isExpired =
      !tokenRow ||
      !hashMatches ||
      Boolean(tokenRow.revoked_at) ||
      new Date(tokenRow.expires_at).getTime() <= Date.now();

    if (isExpired) {
      return sendError(res, { status: 410, message: "This link has expired." });
    }

    const saleColumnsWithRate =
      "invoice_number, invoice_date, customer_name, customer_mobile, payment_method, subtotal, discount_amount, gst_enabled, gst_rate, gst_amount, grand_total, status, cancellation_reason";
    const saleColumnsFallback =
      "invoice_number, invoice_date, customer_name, customer_mobile, payment_method, subtotal, discount_amount, gst_enabled, gst_amount, grand_total, status, cancellation_reason";

    let saleResult = await supabaseAdmin
      .from("sales")
      .select(saleColumnsWithRate)
      .eq("id", tokenRow.sale_id)
      .maybeSingle();

    if (
      saleResult.error &&
      (saleResult.error.code === "42703" || /gst_rate/i.test(saleResult.error.message || ""))
    ) {
      saleResult = await supabaseAdmin
        .from("sales")
        .select(saleColumnsFallback)
        .eq("id", tokenRow.sale_id)
        .maybeSingle();
    }

    const [itemsResult, branchResult] = await Promise.all([
      (async () => {
        let ir = await supabaseAdmin
          .from("sale_items")
          .select(
            "quantity, selling_price, gst_rate, price_includes_gst, taxable_amount, gst_amount, line_total, warranty_enabled, serial_number, serial_numbers, products(product_name, product_code)"
          )
          .eq("sale_id", tokenRow.sale_id)
          .order("id");
        if (ir.error && (ir.error.code === "42703" || /gst_rate|price_includes_gst|taxable_amount|gst_amount/i.test(ir.error.message || ""))) {
          ir = await supabaseAdmin
            .from("sale_items")
            .select(
              "quantity, selling_price, line_total, warranty_enabled, serial_number, serial_numbers, products(product_name, product_code)"
            )
            .eq("sale_id", tokenRow.sale_id)
            .order("id");
        }
        return ir;
      })(),
      (async () => {
        let br = await supabaseAdmin
          .from("branches")
          .select(
            "branch_name, branch_code, invoice_shop_name, address, phone, gst_number, logo_url, social_media, invoice_settings, instagram_url, gst_registration_type"
          )
          .eq("id", tokenRow.branch_id)
          .maybeSingle();
        if (br.error && (br.error.code === "42703" || /instagram_url|gst_registration_type|invoice_shop_name/i.test(br.error.message || ""))) {
          br = await supabaseAdmin
            .from("branches")
            .select(
              "branch_name, branch_code, address, phone, gst_number, logo_url, social_media, invoice_settings"
            )
            .eq("id", tokenRow.branch_id)
            .maybeSingle();
        }
        return br;
      })(),
    ]);

    if (saleResult.error) throw saleResult.error;
    if (itemsResult.error) throw itemsResult.error;
    if (branchResult.error) throw branchResult.error;

    if (!saleResult.data) {
      return sendError(res, { status: 410, message: "This link has expired." });
    }

    return sendSuccess(res, {
      message: "Shared bill loaded.",
      data: {
        sale: {
          ...saleResult.data,
          customer_mobile: maskMobile(saleResult.data.customer_mobile),
        },
        items: itemsResult.data || [],
        branch: branchResult.data || null,
      },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to load shared bill.",
      logLabel: "Public bill GET error:",
      error,
    });
  }
});

module.exports = router;
module.exports.hashShareToken = hashShareToken;
module.exports.publicBillHits = publicBillHits;
