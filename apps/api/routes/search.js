const express = require("express");
const router = express.Router();
const supabaseAdmin = require("../supabase");
const { authenticate } = require("../middleware/authMiddleware");
const { sendSuccess, sendError } = require("../utils/apiResponse");

const SEARCH_WINDOW_MS = 60 * 1000;
const SEARCH_MAX_REQUESTS = 60;
const searchHits = new Map();

function sanitizeSearchQuery(raw) {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[,()%*\\'"]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function searchRateLimit(req, res, next) {
  const key = req.user?.id || req.ip || "anonymous";
  const now = Date.now();
  const entry = searchHits.get(key);

  if (!entry || now >= entry.resetAt) {
    searchHits.set(key, { count: 1, resetAt: now + SEARCH_WINDOW_MS });
    return next();
  }

  if (entry.count >= SEARCH_MAX_REQUESTS) {
    return sendError(res, {
      status: 429,
      message: "Too many search requests. Please wait a moment.",
    });
  }

  entry.count += 1;
  return next();
}

// Global top-bar search across products, customers, and invoice numbers
router.get(
  "/",
  authenticate({ roles: ["owner", "admin", "staff"] }),
  searchRateLimit,
  async (req, res) => {
    try {
      const rawQuery = typeof req.query.q === "string" ? req.query.q.trim() : "";
      if (rawQuery.length > 50) {
        return sendError(res, {
          status: 400,
          message: "Search query cannot exceed 50 characters.",
        });
      }

      const safeTerm = sanitizeSearchQuery(rawQuery);
      if (safeTerm.length < 2) {
        return sendSuccess(res, {
          message: "Enter at least 2 characters to search.",
          data: { products: [], customers: [], invoices: [] },
        });
      }

      const profile = req.profile;
      if (profile.role !== "owner" && !profile.branch_id) {
        return sendError(res, { status: 403, message: "No branch assigned to this account." });
      }

      const requestedBranch =
        profile.role === "owner" && typeof req.query.branch_id === "string"
          ? req.query.branch_id.trim()
          : profile.role === "owner"
          ? ""
          : profile.branch_id;

      let salesQuery = supabaseAdmin
        .from("sales")
        .select("id, invoice_number, customer_name, grand_total, status, invoice_date, branch_id, branches(branch_code)")
        .or(`invoice_number.ilike.%${safeTerm}%,customer_name.ilike.%${safeTerm}%`)
        .order("invoice_date", { ascending: false })
        .limit(10);

      if (requestedBranch) {
        salesQuery = salesQuery.eq("branch_id", requestedBranch);
      }

      const [productsRes, customersRes, salesRes] = await Promise.all([
        supabaseAdmin
          .from("products")
          .select("id, product_code, product_name, barcode, selling_price, compatible_models")
          .eq("is_active", true)
          .or(
            `product_name.ilike.%${safeTerm}%,product_code.ilike.%${safeTerm}%,barcode.ilike.%${safeTerm}%,compatible_models.ilike.%${safeTerm}%`
          )
          .order("product_name")
          .limit(10),
        supabaseAdmin
          .from("customers")
          .select("id, customer_name, mobile")
          .eq("is_active", true)
          .or(`customer_name.ilike.%${safeTerm}%,mobile.ilike.%${safeTerm}%`)
          .order("customer_name")
          .limit(10),
        salesQuery,
      ]);

      if (productsRes.error) throw productsRes.error;
      if (customersRes.error) throw customersRes.error;
      if (salesRes.error) throw salesRes.error;

      return sendSuccess(res, {
        message: "Search results loaded.",
        data: {
          products: (productsRes.data || []).slice(0, 10),
          customers: (customersRes.data || []).slice(0, 10),
          invoices: (salesRes.data || []).slice(0, 10),
        },
      });
    } catch (error) {
      return sendError(res, {
        status: 500,
        message: "Unable to complete global search.",
        logLabel: "Global search GET error:",
        error,
      });
    }
  }
);

module.exports = router;
module.exports.sanitizeSearchQuery = sanitizeSearchQuery;
module.exports.searchHits = searchHits;
