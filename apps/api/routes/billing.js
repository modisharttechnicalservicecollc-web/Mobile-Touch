const express = require("express");
const router = express.Router();
const supabaseAdmin = require("../supabase");
const { getNativePool } = require("../nativeSessions");
const { authenticate } = require("../middleware/authMiddleware");
const { sendSuccess, sendError, safeBusinessErrorMessage } = require("../utils/apiResponse");
const { signProductPhotoMap } = require("../utils/productPhotos");

function isUuid(value) {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  );
}

async function loadNativeCatalog(profile, requestedBranchId) {
  if (profile.role !== "owner" && !profile.branch_id) {
    return { status: 403, message: "No branch is assigned to this account." };
  }
  if (profile.role !== "owner" && requestedBranchId && requestedBranchId !== profile.branch_id) {
    return { status: 403, message: "You can only bill for your assigned branch." };
  }

  const branchScopeId = profile.role === "owner" ? null : profile.branch_id;
  const db = getNativePool();
  const branchResult = await db.query(
    `SELECT id, branch_code, branch_name
       FROM branches
      WHERE is_active = true
        AND ($1::uuid IS NULL OR id = $1::uuid)
      ORDER BY branch_code`,
    [branchScopeId]
  );
  const branches = branchResult.rows;
  const selectedBranchId = profile.role === "owner" ? requestedBranchId || branches[0]?.id : profile.branch_id;
  if (!selectedBranchId || !branches.some((branch) => branch.id === selectedBranchId)) {
    return { status: 400, message: "No active billing branch is available." };
  }

  const branchIds = branches.map((branch) => branch.id);
  const [productsResult, stockResult, invoiceBranchResult] = await Promise.all([
    db.query(
      `SELECT p.id, p.product_code AS code, p.barcode, p.product_name AS name,
              COALESCE(p.brand, '') AS brand, COALESCE(p.model, '') AS model,
              COALESCE(c.category_name, '') AS category, p.selling_price AS price,
              COALESCE(p.gst_rate, 18)::numeric AS gst_rate,
              COALESCE(p.price_includes_gst, true) AS price_includes_gst,
              COALESCE(bs.quantity, 0)::int AS stock
         FROM products p
         LEFT JOIN categories c ON c.id = p.category_id
         LEFT JOIN branch_stock bs ON bs.product_id = p.id AND bs.branch_id = $1
        WHERE p.is_active = true
        ORDER BY p.product_name`,
      [selectedBranchId]
    ),
    db.query(
      `SELECT branch_id, product_id, quantity
         FROM branch_stock
        WHERE branch_id = ANY($1::uuid[])`,
      [branchIds]
    ),
    db.query(
      `SELECT branch_code, branch_name, address, phone, gst_number, logo_url,
              social_media, invoice_settings
         FROM branches
        WHERE id = $1`,
      [selectedBranchId]
    ),
  ]);

  return {
    success: true,
    role: profile.role,
    full_name: profile.full_name,
    branch_id: selectedBranchId,
    branches,
    products: productsResult.rows.map((product) => ({
      ...product,
      barcode: product.barcode || "",
      price: Number(product.price),
      stock: Number(product.stock),
    })),
    branch_stock: stockResult.rows.map((stock) => ({
      ...stock,
      quantity: Number(stock.quantity),
    })),
    invoice_branch: invoiceBranchResult.rows[0] || null,
  };
}

router.get("/catalog", authenticate({ roles: ["owner", "admin", "staff"], allowNative: true }), async (req, res) => {
  try {
    const profile = req.profile;
    if (req.authMode === "native") {
      const nativeResult = await loadNativeCatalog(profile, req.query.branch_id);
      if (nativeResult.status) {
        return sendError(res, { status: nativeResult.status, message: nativeResult.message });
      }
      const { success: _s, ...catalogData } = nativeResult;
      return sendSuccess(res, { message: "Billing catalog loaded.", data: catalogData });
    }

    let branchesQuery = supabaseAdmin
      .from("branches")
      .select("id, branch_code, branch_name")
      .eq("is_active", true)
      .order("branch_code");

    if (profile.role !== "owner") {
      if (!profile.branch_id) {
        return sendError(res, { status: 403, message: "No branch is assigned to this account." });
      }
      branchesQuery = branchesQuery.eq("id", profile.branch_id);
      if (req.query.branch_id && req.query.branch_id !== profile.branch_id) {
        return sendError(res, { status: 403, message: "You can only bill for your assigned branch." });
      }
    }

    const [{ data: branches, error: branchesError }, { data: allActiveBranches, error: allBranchesError }] =
      await Promise.all([
        branchesQuery,
        supabaseAdmin
          .from("branches")
          .select("id, branch_code, branch_name")
          .eq("is_active", true)
          .order("branch_code"),
      ]);
    if (branchesError) throw branchesError;
    if (allBranchesError) throw allBranchesError;
    const branchList = branches || [];
    const allBranchList = allActiveBranches || branchList;
    const requestedBranchId = profile.role === "owner" ? req.query.branch_id : profile.branch_id;
    const selectedBranchId = requestedBranchId || branchList[0]?.id;
    const selectedBranch = branchList.find((branch) => branch.id === selectedBranchId);
    if (!selectedBranch) {
      return sendError(res, { status: 400, message: "No active billing branch is available." });
    }

    const sevenDaysAgoIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const [productsResult, categoriesResult, selectedStockResult, allStockResult, invoiceBranchResult, recentSalesResult] = await Promise.all([
      supabaseAdmin
        .from("products")
        .select("id, product_code, barcode, product_name, brand, model, compatible_models, photo_path, category_id, selling_price, gst_rate, price_includes_gst, created_at")
        .eq("is_active", true)
        .order("product_name"),
      supabaseAdmin.from("categories").select("id, category_name"),
      supabaseAdmin
        .from("branch_stock")
        .select("product_id, quantity")
        .eq("branch_id", selectedBranchId),
      supabaseAdmin
        .from("branch_stock")
        .select("branch_id, product_id, quantity")
        .in("branch_id", allBranchList.map((branch) => branch.id)),
      (async () => {
        let br = await supabaseAdmin
          .from("branches")
          .select("branch_code, branch_name, invoice_shop_name, address, phone, gst_number, logo_url, social_media, invoice_settings, instagram_url, gst_registration_type")
          .eq("id", selectedBranchId)
          .maybeSingle();
        if (br.error && (br.error.code === "42703" || /instagram_url|gst_registration_type|invoice_shop_name/i.test(br.error.message || ""))) {
          br = await supabaseAdmin
            .from("branches")
            .select("branch_code, branch_name, address, phone, gst_number, logo_url, social_media, invoice_settings")
            .eq("id", selectedBranchId)
            .maybeSingle();
        }
        return br;
      })(),
      supabaseAdmin
        .from("sales")
        .select("sale_items(product_id, quantity)")
        .eq("branch_id", selectedBranchId)
        .eq("status", "completed")
        .gte("invoice_date", sevenDaysAgoIso)
        .limit(500),
    ]);

    const failed = [productsResult.error, categoriesResult.error, selectedStockResult.error, allStockResult.error, invoiceBranchResult.error].find(Boolean);
    if (failed) throw failed;

    const categoryNames = new Map((categoriesResult.data || []).map((item) => [item.id, item.category_name]));
    const selectedStock = new Map((selectedStockResult.data || []).map((item) => [item.product_id, Number(item.quantity || 0)]));
    const branchInfoMap = new Map(
      allBranchList.map((b) => [b.id, { branch_id: b.id, branch_code: b.branch_code, branch_name: b.branch_name }])
    );
    const otherAvailabilityMap = new Map();
    for (const row of allStockResult.data || []) {
      const qty = Number(row.quantity || 0);
      if (qty <= 0 || row.branch_id === selectedBranchId) continue;
      const bInfo = branchInfoMap.get(row.branch_id);
      if (!bInfo) continue;
      const list = otherAvailabilityMap.get(row.product_id) || [];
      list.push({
        branch_id: bInfo.branch_id,
        branch_code: bInfo.branch_code,
        branch_name: bInfo.branch_name,
        quantity: qty,
      });
      otherAvailabilityMap.set(row.product_id, list);
    }
    const photoUrls = await signProductPhotoMap(
      supabaseAdmin,
      (productsResult.data || []).map((p) => p.photo_path)
    );
    const products = (productsResult.data || []).map((item) => ({
      id: item.id,
      code: item.product_code,
      barcode: item.barcode || "",
      name: item.product_name,
      brand: item.brand || "",
      model: item.model || "",
      compatible_models: item.compatible_models || "",
      photo_url: item.photo_path ? photoUrls.get(item.photo_path) || null : null,
      category: categoryNames.get(item.category_id) || "",
      price: Number(item.selling_price),
      gst_rate: Number(item.gst_rate ?? 18),
      price_includes_gst: item.price_includes_gst !== false,
      stock: selectedStock.get(item.id) || 0,
      other_branches: (otherAvailabilityMap.get(item.id) || []).sort((a, b) =>
        a.branch_code.localeCompare(b.branch_code)
      ),
    }));

    const topSalesQty = new Map();
    for (const sale of recentSalesResult?.data || []) {
      for (const it of sale.sale_items || []) {
        if (!it.product_id) continue;
        topSalesQty.set(it.product_id, (topSalesQty.get(it.product_id) || 0) + Number(it.quantity || 0));
      }
    }
    const quickAddIds = Array.from(topSalesQty.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([pid]) => pid)
      .filter((pid) => products.some((p) => p.id === pid));
    if (quickAddIds.length < 8) {
      const recentProducts = [...(productsResult.data || [])]
        .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
        .map((p) => p.id);
      for (const pid of recentProducts) {
        if (!quickAddIds.includes(pid)) quickAddIds.push(pid);
        if (quickAddIds.length >= 8) break;
      }
    }

    return sendSuccess(res, {
      message: "Billing catalog loaded.",
      data: {
        role: profile.role,
        full_name: profile.full_name,
        branch_id: selectedBranchId,
        branches: branchList,
        products,
        quick_add_product_ids: quickAddIds.slice(0, 8),
        branch_stock: (allStockResult.data || []).map((item) => ({
          branch_id: item.branch_id,
          product_id: item.product_id,
          quantity: Number(item.quantity || 0),
        })),
        invoice_branch: invoiceBranchResult.data || null,
      },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to load billing products.",
      logLabel: "Billing catalog error:",
      error,
    });
  }
});

// POST: Request a stock transfer from another branch while billing
// Owner: can request for any active destination branch
// Admin / Staff: can only request for their own assigned branch
router.post(
  "/transfer-request",
  authenticate({ roles: ["owner", "admin", "staff"], allowNative: true }),
  async (req, res) => {
    try {
      const profile = req.profile;
      const { from_branch_id, to_branch_id, product_id, quantity, notes } = req.body || {};

      if (!isUuid(from_branch_id) || !isUuid(to_branch_id) || !isUuid(product_id)) {
        return sendError(res, {
          status: 400,
          message: "Valid source branch, destination branch, and product are required.",
        });
      }

      if (from_branch_id === to_branch_id) {
        return sendError(res, {
          status: 400,
          message: "Source and destination branches must be different.",
        });
      }

      if (profile.role !== "owner") {
        if (!profile.branch_id) {
          return sendError(res, { status: 403, message: "No branch is assigned to this account." });
        }
        if (to_branch_id !== profile.branch_id) {
          return sendError(res, {
            status: 403,
            message: "You can only request stock for your assigned branch.",
          });
        }
      }

      const qty = Number(quantity);
      if (!Number.isSafeInteger(qty) || qty <= 0 || qty > 10000) {
        return sendError(res, {
          status: 400,
          message: "Quantity must be a positive whole number.",
        });
      }

      const cleanNotes = typeof notes === "string" ? notes.trim() : "";
      if (cleanNotes.length > 500) {
        return sendError(res, {
          status: 400,
          message: "Notes cannot exceed 500 characters.",
        });
      }

      const { data, error } = await supabaseAdmin.rpc("request_stock_transfer", {
        p_user_id: req.user.id,
        p_from_branch_id: from_branch_id,
        p_to_branch_id: to_branch_id,
        p_product_id: product_id,
        p_quantity: qty,
        p_notes: cleanNotes || null,
      });

      if (error) {
        return sendError(res, {
          status: 400,
          message: safeBusinessErrorMessage(error, "Unable to submit stock transfer request."),
          logLabel: "Transfer request error:",
          error,
        });
      }

      return sendSuccess(res, {
        status: 201,
        message: "Stock transfer request submitted.",
        data: { transfer: data },
      });
    } catch (error) {
      return sendError(res, {
        status: 500,
        message: "Unable to submit stock transfer request.",
        logLabel: "Transfer request error:",
        error,
      });
    }
  }
);

module.exports = router;
