
const express = require("express");
const router = express.Router();
const supabaseAdmin = require("../supabase");
const { authenticate } = require("../middleware/authMiddleware");
const { validateUuidParam } = require("../middleware/validateUuid");
const { sendSuccess, sendError, safeBusinessErrorMessage } = require("../utils/apiResponse");
const { buildTransferTimeline } = require("../utils/transferTimeline");
const {
  classifyStockStatus,
  effectiveLowStockLevel,
  formatStockStatusLabel,
} = require("../utils/stockStatus");

router.param("transferId", validateUuidParam("transferId"));

// Validate UUIDs before sending identifiers to Supabase.
function isUuid(value) {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  );
}

async function validateBulkStockRows(req, requestedBranchId, rows) {
  if (!isUuid(requestedBranchId)) {
    throw new Error("A valid branch ID is required");
  }
  if (req.profile.role === "admin" && requestedBranchId !== req.profile.branch_id) {
    throw new Error("Admin can only adjust stock in the assigned branch");
  }
  if (req.profile.role === "admin" && !req.profile.branch_id) {
    throw new Error("Admin branch is not assigned");
  }
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 500) {
    throw new Error("Upload between 1 and 500 stock rows");
  }

  const { data: branch, error: branchError } = await supabaseAdmin
    .from("branches")
    .select("id, branch_code, branch_name")
    .eq("id", requestedBranchId)
    .eq("is_active", true)
    .maybeSingle();
  if (branchError) throw branchError;
  if (!branch) throw new Error("Selected branch is not active");

  const normalized = [];
  const seenCodes = new Set();
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index] || {};
    const rowNumber = Number(row.row_number) || index + 2;
    const productCode = String(row.product_code || "").trim();
    const barcode = String(row.barcode || "").trim();
    const rowBranchCode = String(row.branch_code || "").trim();
    const quantity = Number(row.quantity_to_add);
    const reason = String(row.reason || "").trim();

    if (!productCode) throw new Error(`Row ${rowNumber}: Product Code is required`);
    if (rowBranchCode.toUpperCase() !== branch.branch_code.toUpperCase()) {
      throw new Error(`Row ${rowNumber}: Branch Code must match ${branch.branch_code}`);
    }
    if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 2147483647) {
      throw new Error(`Row ${rowNumber}: Quantity to Add must be a positive whole number`);
    }
    if (reason.length > 480) throw new Error(`Row ${rowNumber}: Reason cannot exceed 480 characters`);

    const codeKey = productCode.toLowerCase();
    if (seenCodes.has(codeKey)) throw new Error(`Row ${rowNumber}: Duplicate Product Code ${productCode}`);
    seenCodes.add(codeKey);
    normalized.push({ productCode, barcode, quantity, reason, rowNumber });
  }

  const productCodes = normalized.map((row) => row.productCode);
  const { data: products, error: productError } = await supabaseAdmin
    .from("products")
    .select("id, product_code, barcode, product_name")
    .eq("is_active", true)
    .in("product_code", productCodes);
  if (productError) throw productError;

  const productMap = new Map((products || []).map((product) => [product.product_code.toLowerCase(), product]));
  const resolved = normalized.map((row) => {
    const product = productMap.get(row.productCode.toLowerCase());
    if (!product) throw new Error(`Row ${row.rowNumber}: Active product ${row.productCode} was not found`);
    if (row.barcode && row.barcode !== String(product.barcode || "")) {
      throw new Error(`Row ${row.rowNumber}: Barcode does not match product ${row.productCode}`);
    }
    return { ...row, product };
  });

  const productIds = resolved.map((row) => row.product.id);
  const { data: stocks, error: stockError } = await supabaseAdmin
    .from("branch_stock")
    .select("product_id, quantity")
    .eq("branch_id", requestedBranchId)
    .in("product_id", productIds);
  if (stockError) throw stockError;

  const quantityMap = new Map((stocks || []).map((stock) => [stock.product_id, Number(stock.quantity || 0)]));
  const preview = resolved.map((row) => {
    const currentQuantity = quantityMap.get(row.product.id) || 0;
    const newQuantity = currentQuantity + row.quantity;
    if (!Number.isSafeInteger(newQuantity) || newQuantity > 2147483647) {
      throw new Error(`Row ${row.rowNumber}: New stock would exceed the supported quantity`);
    }
    return {
      product_id: row.product.id,
      product_code: row.product.product_code,
      barcode: row.product.barcode,
      product_name: row.product.product_name,
      current_quantity: currentQuantity,
      quantity_to_add: row.quantity,
      new_quantity: newQuantity,
      reason: row.reason ? `Excel stock upload: ${row.reason}` : "Excel stock upload",
    };
  });

  return { branch, rows: preview };
}

// GET: Read-only branch-wise stock availability for Billing
// Owner: All active branches
// Admin: Assigned branch only
// Staff: All active branches (read-only; billing remains restricted to assigned branch)
router.get("/availability", authenticate({ roles: ["owner", "admin", "staff"] }), async (req, res) => {
  try {
    const profile = req.profile;

    if (profile.role !== "owner" && !profile.branch_id) {
      return sendError(res, { status: 403, message: "User branch is not assigned" });
    }

    let branchesQuery = supabaseAdmin
      .from("branches")
      .select("id, branch_code, branch_name")
      .eq("is_active", true)
      .order("branch_code");

    // Admin can see only their assigned branch.
    // Staff can see stock levels across active branches, but cannot bill for them.
    if (profile.role === "admin") {
      branchesQuery = branchesQuery.eq("id", profile.branch_id);
    }

    const { data: branches, error: branchesError } = await branchesQuery;
    if (branchesError) throw branchesError;

    const branchList = branches || [];
    const branchIds = branchList.map((branch) => branch.id);

    let stock = [];

    if (branchIds.length > 0) {
      const { data: stockData, error: stockError } = await supabaseAdmin
        .from("branch_stock")
        .select("branch_id, product_id, quantity")
        .in("branch_id", branchIds);

      if (stockError) throw stockError;

      stock = (stockData || []).map((item) => ({
        branch_id: item.branch_id,
        product_id: item.product_id,
        quantity: Number(item.quantity ?? 0),
      }));
    }

    return sendSuccess(res, { message: "OK", data: { branches: branchList,
      stock } });
  } catch (error) {
    console.error(
      "Branch-wise stock error:",
      error?.code ? `[${error.code}]` : "",
      error?.message || "Unknown error"
    );

    return sendError(res, { status: 500, message: "Unable to load branch-wise stock availability" });
  }
});

router.use(authenticate({ roles: ["owner", "admin"] }));

async function fetchBranchInventoryCore(branchId) {
  const [productsRes, stockRes, costRpcRes, adjustmentCountRes] = await Promise.all([
    supabaseAdmin
      .from("products")
      .select(
        "id, product_code, barcode, product_name, brand, model, category_id, selling_price"
      )
      .eq("is_active", true)
      .order("product_name"),

    supabaseAdmin
      .from("branch_stock")
      .select("product_id, quantity, low_stock_level, updated_at")
      .eq("branch_id", branchId),

    supabaseAdmin.rpc("get_latest_purchase_costs", {
      p_branch_id: branchId,
    }),

    supabaseAdmin
      .from("audit_logs")
      .select("id", { count: "exact", head: true })
      .eq("branch_id", branchId)
      .eq("action", "stock_adjusted"),
  ]);

  if (productsRes.error) throw productsRes.error;
  if (stockRes.error) throw stockRes.error;

  const costMap = new Map();
  if (!costRpcRes?.error && Array.isArray(costRpcRes?.data)) {
    for (const row of costRpcRes.data) {
      const priceNum = Number(row.purchase_price);
      if (row.product_id && Number.isFinite(priceNum) && priceNum > 0) {
        costMap.set(row.product_id, priceNum);
      }
    }
  } else {
    // Fallback until migration 20261213020000_latest_purchase_cost_rpc.sql is applied: page all purchases without any row cap
    const branchCosts = new Map();
    const fallbackCosts = new Map();
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const { data: purchaseRows, error: purchErr } = await supabaseAdmin
        .from("purchases")
        .select("branch_id, purchase_date, created_at, purchase_items(product_id, purchase_price)")
        .order("purchase_date", { ascending: false })
        .order("created_at", { ascending: false })
        .range(offset, offset + pageSize - 1);

      if (purchErr || !Array.isArray(purchaseRows) || purchaseRows.length === 0) {
        break;
      }
      for (const purchase of purchaseRows) {
        const pBranch = purchase.branch_id || "";
        for (const item of purchase.purchase_items || []) {
          const priceNum = Number(item.purchase_price);
          if (!item.product_id || !Number.isFinite(priceNum) || priceNum <= 0) continue;
          if (pBranch === branchId && !branchCosts.has(item.product_id)) {
            branchCosts.set(item.product_id, priceNum);
          }
          if (!fallbackCosts.has(item.product_id)) {
            fallbackCosts.set(item.product_id, priceNum);
          }
        }
      }
      if (purchaseRows.length < pageSize) break;
    }
    for (const [pid, val] of fallbackCosts.entries()) {
      costMap.set(pid, branchCosts.get(pid) ?? val);
    }
    for (const [pid, val] of branchCosts.entries()) {
      costMap.set(pid, val);
    }
  }

  return {
    products: productsRes.data || [],
    stock: stockRes.data || [],
    costMap,
    adjustmentHistoryCount: Number(adjustmentCountRes?.count ?? 0),
  };
}

// GET: Branch-wise inventory and stock levels
router.get("/", async (req, res) => {
  try {

    const profile = req.profile;
    const requestedBranch = req.query.branch_id;

    // Admin is restricted to the assigned branch.
    if (profile.role === "admin") {
      if (!profile.branch_id) {
        return sendError(res, { status: 403, message: "Admin branch is not assigned" });
      }

      if (requestedBranch && requestedBranch !== profile.branch_id) {
        return sendError(res, { status: 403, message: "Admin can only access the assigned branch" });
      }
    }

    if (profile.role === "owner" && requestedBranch === "all") {
      const [branchesRes, productsRes, stockRes, costRpcRes, adjustmentCountRes] = await Promise.all([
        supabaseAdmin
          .from("branches")
          .select("id, branch_code, branch_name")
          .eq("is_active", true)
          .order("branch_code"),
        supabaseAdmin
          .from("products")
          .select("id, product_code, barcode, product_name, brand, model, category_id, selling_price")
          .eq("is_active", true)
          .order("product_name"),
        supabaseAdmin
          .from("branch_stock")
          .select("branch_id, product_id, quantity, low_stock_level, updated_at"),
        supabaseAdmin.rpc("get_latest_purchase_costs", { p_branch_id: null }),
        supabaseAdmin
          .from("audit_logs")
          .select("id", { count: "exact", head: true })
          .eq("action", "stock_adjustment"),
      ]);

      if (branchesRes.error) throw branchesRes.error;
      if (productsRes.error) throw productsRes.error;
      if (stockRes.error) throw stockRes.error;

      const branchList = branchesRes.data || [];
      const productList = productsRes.data || [];
      const activeBranchIds = new Set(branchList.map((b) => b.id));
      const stockMap = new Map();
      for (const row of stockRes.data || []) {
        if (!activeBranchIds.has(row.branch_id)) continue;
        stockMap.set(`${row.branch_id}:${row.product_id}`, row);
      }

      const costMap = new Map();
      if (!costRpcRes?.error && Array.isArray(costRpcRes?.data)) {
        for (const row of costRpcRes.data) {
          const priceNum = Number(row.purchase_price);
          if (row.product_id && Number.isFinite(priceNum) && priceNum > 0 && !costMap.has(row.product_id)) {
            costMap.set(row.product_id, priceNum);
          }
        }
      }

      const lowStockRows = [];
      let totalUnits = 0;
      let totalStockValue = 0;
      let lowCount = 0;
      let outCount = 0;

      const inventory = productList.map((product) => {
        const latestCost = costMap.get(product.id) ?? 0;
        let productTotal = 0;
        let productValue = 0;
        let hasAnyStockRow = false;
        let hasOut = false;
        let hasLow = false;
        let hasIn = false;

        const branchCells = branchList.map((branch) => {
          const item = stockMap.get(`${branch.id}:${product.id}`);
          const hasStockRow = Boolean(item);
          const quantity = Number(item?.quantity ?? 0);
          const lowStockLevel = effectiveLowStockLevel(item?.low_stock_level);
          const statusKey = classifyStockStatus(quantity, lowStockLevel, hasStockRow);
          const statusLabel = formatStockStatusLabel(statusKey);

          if (hasStockRow) {
            hasAnyStockRow = true;
            if (statusKey === "out_of_stock") {
              hasOut = true;
              outCount += 1;
              lowStockRows.push({
                ...product,
                selling_price: Number(product.selling_price),
                cost_price: Number(latestCost),
                branch_id: branch.id,
                branch_code: branch.branch_code,
                branch_name: branch.branch_name,
                quantity,
                has_branch_stock: true,
                low_stock_level: lowStockLevel,
                stock_status_key: statusKey,
                stock_status: statusLabel,
              });
            } else if (statusKey === "low_stock") {
              hasLow = true;
              lowCount += 1;
              lowStockRows.push({
                ...product,
                selling_price: Number(product.selling_price),
                cost_price: Number(latestCost),
                branch_id: branch.id,
                branch_code: branch.branch_code,
                branch_name: branch.branch_name,
                quantity,
                has_branch_stock: true,
                low_stock_level: lowStockLevel,
                stock_status_key: statusKey,
                stock_status: statusLabel,
              });
            } else if (statusKey === "in_stock") {
              hasIn = true;
            }
          }

          productTotal += quantity;
          productValue += quantity * Number(latestCost);

          return {
            branch_id: branch.id,
            branch_code: branch.branch_code,
            branch_name: branch.branch_name,
            quantity,
            has_branch_stock: hasStockRow,
            low_stock_level: lowStockLevel,
            stock_status_key: statusKey,
            stock_status: statusLabel,
          };
        });

        totalUnits += productTotal;
        totalStockValue += productValue;

        const worstStatusKey = !hasAnyStockRow
          ? "not_stocked"
          : hasOut
            ? "out_of_stock"
            : hasLow
              ? "low_stock"
              : hasIn
                ? "in_stock"
                : "not_stocked";

        return {
          ...product,
          selling_price: Number(product.selling_price),
          cost_price: Number(latestCost),
          quantity: productTotal,
          total_quantity: productTotal,
          total_stock_value: Math.round(productValue * 100) / 100,
          has_branch_stock: hasAnyStockRow,
          low_stock_level: effectiveLowStockLevel(null),
          stock_status_key: worstStatusKey,
          stock_status: formatStockStatusLabel(worstStatusKey),
          branches: branchCells,
        };
      });

      return sendSuccess(res, {
        message: "OK",
        data: {
          all_branches: true,
          branch: null,
          branches: branchList,
          inventory,
          low_stock_rows: lowStockRows,
          summary: {
            total_products: inventory.length,
            total_units: totalUnits,
            total_stock_value: Math.round(totalStockValue * 100) / 100,
            low_stock_products: lowCount,
            out_of_stock_products: outCount,
            adjustment_history_count: Number(adjustmentCountRes?.count ?? 0),
          },
        },
      });
    }

    let branchId = profile.role === "admin" ? profile.branch_id : requestedBranch;

    let branches = null;
    let core = null;

    if (branchId) {
      const [branchesRes, loadedCore] = await Promise.all([
        supabaseAdmin
          .from("branches")
          .select("id, branch_code, branch_name")
          .eq("is_active", true)
          .order("branch_code"),
        fetchBranchInventoryCore(branchId),
      ]);

      if (branchesRes.error) throw branchesRes.error;
      branches = branchesRes.data;
      core = loadedCore;
    } else {
      const { data: branchRows, error: branchError } = await supabaseAdmin
        .from("branches")
        .select("id, branch_code, branch_name")
        .eq("is_active", true)
        .order("branch_code");

      if (branchError) throw branchError;
      branches = branchRows;
      if (branches?.length) {
        branchId = branches[0].id;
      }
    }

    const validBranch = (branches || []).find(
      (branch) => branch.id === branchId
    );

    if (!validBranch) {
      return sendError(res, { status: 400, message: "No active or permitted branch available" });
    }

    if (!core) {
      core = await fetchBranchInventoryCore(branchId);
    }

    const { products, stock, costMap, adjustmentHistoryCount } = core;

    const stockMap = new Map(
      (stock || []).map((item) => [item.product_id, item])
    );

    const inventory = (products || []).map((product) => {
      const item = stockMap.get(product.id);
      const hasStockRow = Boolean(item);

      const quantity = Number(item?.quantity ?? 0);
      const lowStockLevel = effectiveLowStockLevel(item?.low_stock_level);
      const statusKey = classifyStockStatus(quantity, lowStockLevel, hasStockRow);
      const latestCost = costMap.get(product.id) ?? 0;

      return {
        ...product,
        selling_price: Number(product.selling_price),
        cost_price: Number(latestCost),
        quantity,
        has_branch_stock: hasStockRow,
        low_stock_level: lowStockLevel,
        stock_status: formatStockStatusLabel(statusKey),
        stock_status_key: statusKey,
        updated_at: item?.updated_at ?? null,
      };
    });

    const totalStockValue =
      Math.round(
        inventory.reduce((total, item) => total + item.quantity * (item.cost_price || 0), 0) * 100
      ) / 100;

    return sendSuccess(res, { message: "OK", data: { branch: validBranch,
      inventory,
      summary: {
        total_products: inventory.length,
        total_units: inventory.reduce(
          (total, item) => total + item.quantity,
          0
        ),
        total_stock_value: totalStockValue,
        low_stock_products: inventory.filter(
          (item) => item.stock_status_key === "low_stock"
        ).length,
        out_of_stock_products: inventory.filter(
          (item) => item.stock_status_key === "out_of_stock"
        ).length,
        adjustment_history_count: adjustmentHistoryCount,
      } } });
  } catch (error) {
    console.error(
      "Branch-wise stock error:",
      error?.code ? `[${error.code}]` : "",
      error?.message || "Unknown error"
    );

    return sendError(res, { status: 500, message: "Unable to load inventory" });
  }
});

// GET: Active branch names for stock transfer destination selection
router.get("/transfer/branches", async (req, res) => {
  try {

    const { data: branches, error } = await supabaseAdmin
      .from("branches")
      .select("id, branch_code, branch_name")
      .eq("is_active", true)
      .order("branch_code");

    if (error) throw error;

    return sendSuccess(res, { message: "OK", data: { branches: branches || [] } });
  } catch (error) {
    console.error(
      "Branch-wise stock error:",
      error?.code ? `[${error.code}]` : "",
      error?.message || "Unknown error"
    );

    return sendError(res, { status: 500, message: "Unable to load transfer destination branches" });
  }
});

// GET: Stock adjustment history (read-only)
// Owner: All branches or selected branch
// Admin: Assigned branch only
router.get("/adjustments", async (req, res) => {
  try {

    const requestedBranchId = req.query.branch_id;

    if (requestedBranchId && !isUuid(requestedBranchId)) {
      return sendError(res, { status: 400, message: "Invalid branch ID" });
    }

    let query = supabaseAdmin
      .from("audit_logs")
      .select(`
        id,
        branch_id,
        user_id,
        action,
        table_name,
        record_id,
        details,
        created_at
      `)
      .eq("action", "stock_adjustment")
      .eq("table_name", "branch_stock")
      .order("created_at", { ascending: false })
      .limit(200);

    if (req.profile.role === "admin") {
      if (!req.profile.branch_id) {
        return sendError(res, { status: 403, message: "Admin branch assignment is missing" });
      }

      query = query.eq("branch_id", req.profile.branch_id);
    } else if (requestedBranchId) {
      query = query.eq("branch_id", requestedBranchId);
    }

    const { data: logs, error: logError } = await query;

    if (logError) throw logError;

    const history = logs || [];

    if (history.length === 0) {
      return sendSuccess(res, { message: "OK", data: { adjustments: [] } });
    }

    const branchIds = [
      ...new Set(history.map((log) => log.branch_id).filter(Boolean)),
    ];

    const productIds = [
      ...new Set(history.map((log) => log.record_id).filter(Boolean)),
    ];

    // Fetch the user IDs recorded in the audit history.
    const userIds = [
      ...new Set(history.map((log) => log.user_id).filter(Boolean)),
    ];

    const [
      { data: branches, error: branchError },
      { data: products, error: productError },
      { data: profiles, error: profileError },
    ] = await Promise.all([
      branchIds.length
        ? supabaseAdmin
            .from("branches")
            .select("id, branch_code, branch_name")
            .in("id", branchIds)
        : Promise.resolve({ data: [], error: null }),

      productIds.length
        ? supabaseAdmin
            .from("products")
            .select("id, product_code, product_name, brand, model")
            .in("id", productIds)
        : Promise.resolve({ data: [], error: null }),

      userIds.length
        ? supabaseAdmin
            .from("profiles")
            .select("id, full_name")
            .in("id", userIds)
        : Promise.resolve({ data: [], error: null }),
    ]);

    if (branchError) throw branchError;
    if (productError) throw productError;
    if (profileError) throw profileError;

    const branchMap = new Map(
      (branches || []).map((branch) => [branch.id, branch])
    );

    const productMap = new Map(
      (products || []).map((product) => [product.id, product])
    );

    const profileMap = new Map(
      (profiles || []).map((profile) => [profile.id, profile])
    );

    const adjustments = history.map((log) => {
      const profile = profileMap.get(log.user_id) || null;
      const liveProduct = productMap.get(log.record_id) || null;
      const fallbackProduct =
        !liveProduct && (log.details?.product_name || log.details?.product_code)
          ? {
              id: log.record_id,
              product_code: log.details.product_code || "",
              product_name: log.details.product_name || "Deleted product",
              brand: null,
              model: null,
            }
          : null;

      return {
        ...log,
        branch: branchMap.get(log.branch_id) || null,
        product: liveProduct || fallbackProduct,
        user: profile,
        user_name: profile?.full_name || "Unknown user",
        user_exists: Boolean(profile),
      };
    });

    return sendSuccess(res, { message: "OK", data: { adjustments } });
  } catch (error) {
    console.error(
      "Branch-wise stock error:",
      error?.code ? `[${error.code}]` : "",
      error?.message || "Unknown error"
    );

    return sendError(res, { status: 500, message: "Unable to load stock adjustment history" });
  }
});

// POST: Validate an Excel stock update without changing stock
router.post("/bulk-adjust/preview", async (req, res) => {
  try {
    const { branch_id, rows } = req.body || {};
    const preview = await validateBulkStockRows(req, branch_id, rows);
    return sendSuccess(res, { message: "OK", data: { branch: preview.branch, rows: preview.rows } });
  } catch (error) {
    return sendError(res, { status: 400, message: safeBusinessErrorMessage(error, "Unable to validate stock upload"), logLabel: "Operation error:", error });
  }
});

// POST: Apply a previously reviewed batch as one audited database transaction
router.post("/bulk-adjust", async (req, res) => {
  try {
    const { branch_id, rows } = req.body || {};
    const batch = await validateBulkStockRows(req, branch_id, rows);
    const adjustments = batch.rows.map((row) => ({
      product_id: row.product_id,
      quantity: row.quantity_to_add,
      reason: row.reason,
    }));
    const { data, error } = await supabaseAdmin.rpc("bulk_adjust_branch_stock", {
      p_user_id: req.user.id,
      p_branch_id: branch_id,
      p_adjustments: adjustments,
    });
    if (error) {
      console.error(
        "Inventory error:",
        error?.code ? `[${error.code}]` : "",
        error?.message || "Unknown error"
      );
      return sendError(res, { status: 400, message: safeBusinessErrorMessage(error, "Bulk stock update failed"), logLabel: "Operation error:", error });
    }
    return sendSuccess(res, { message: "OK", data: { branch: batch.branch, updated_count: batch.rows.length, result: data } });
  } catch (error) {
    return sendError(res, { status: 400, message: safeBusinessErrorMessage(error, "Unable to update stock"), logLabel: "Operation error:", error });
  }
});

// POST: Add or remove branch stock with audit history
router.post("/adjust", async (req, res) => {
  try {

    const {
      branch_id,
      product_id,
      adjustment_type,
      quantity,
      reason,
    } = req.body || {};

    if (!isUuid(product_id)) {
      return sendError(res, { status: 400, message: "A valid product ID is required" });
    }

    if (!["add", "remove"].includes(adjustment_type)) {
      return sendError(res, { status: 400, message: "Adjustment type must be add or remove" });
    }

    const adjustmentQuantity = Number(quantity);

    if (
      !Number.isSafeInteger(adjustmentQuantity) ||
      adjustmentQuantity <= 0
    ) {
      return sendError(res, { status: 400, message: "Quantity must be a positive whole number" });
    }

    const adjustmentReason =
      typeof reason === "string" ? reason.trim() : "";

    if (!adjustmentReason) {
      return sendError(res, { status: 400, message: "Adjustment reason is required" });
    }

    if (adjustmentReason.length > 500) {
      return sendError(res, { status: 400, message: "Reason cannot exceed 500 characters" });
    }

    let branchId = branch_id;

    if (req.profile.role === "admin") {
      if (!req.profile.branch_id) {
        return sendError(res, { status: 403, message: "Admin branch is not assigned" });
      }

      if (branch_id && branch_id !== req.profile.branch_id) {
        return sendError(res, { status: 403, message: "Admin can only adjust stock in the assigned branch" });
      }

      branchId = req.profile.branch_id;
    }

    if (!isUuid(branchId)) {
      return sendError(res, { status: 400, message: "A valid branch ID is required" });
    }

    const { data, error } = await supabaseAdmin.rpc(
      "adjust_branch_stock",
      {
        p_user_id: req.user.id,
        p_branch_id: branchId,
        p_product_id: product_id,
        p_adjustment_type: adjustment_type,
        p_quantity: adjustmentQuantity,
        p_reason: adjustmentReason,
      }
    );

    if (error) {
      console.error(
        "Inventory error:",
        error?.code ? `[${error.code}]` : "",
        error?.message || "Unknown error"
      );

      return sendError(res, { status: 400, message: safeBusinessErrorMessage(error, "Stock adjustment failed"), logLabel: "Operation error:", error });
    }

    // Save product name/code snapshot onto the latest stock_adjustment audit row
    try {
      const [{ data: prodSnap }, { data: latestLog }] = await Promise.all([
        supabaseAdmin
          .from("products")
          .select("product_name, product_code")
          .eq("id", product_id)
          .maybeSingle(),
        supabaseAdmin
          .from("audit_logs")
          .select("id, details")
          .eq("action", "stock_adjustment")
          .eq("branch_id", branchId)
          .eq("record_id", product_id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
      if (prodSnap && latestLog) {
        await supabaseAdmin
          .from("audit_logs")
          .update({
            details: {
              ...(latestLog.details || {}),
              product_name: prodSnap.product_name,
              product_code: prodSnap.product_code,
            },
          })
          .eq("id", latestLog.id);
      }
    } catch {
      // Non-fatal snapshot enrichment
    }

    return sendSuccess(res, { message: "Stock adjusted successfully", data: { adjustment: data } });
  } catch (error) {
    console.error(
      "Branch-wise stock error:",
      error?.code ? `[${error.code}]` : "",
      error?.message || "Unknown error"
    );

    return sendError(res, { status: 500, message: "Unable to adjust stock" });
  }
});

// POST: Initiate stock transfer
router.post("/transfer/initiate", async (req, res) => {
  try {

    const {
      from_branch_id,
      to_branch_id,
      product_id,
      quantity,
      notes,
    } = req.body || {};

    if (
      !isUuid(from_branch_id) ||
      !isUuid(to_branch_id) ||
      !isUuid(product_id)
    ) {
      return sendError(res, { status: 400, message: "Valid source branch, destination branch and product IDs are required" });
    }

    const transferQuantity = Number(quantity);

    if (!Number.isSafeInteger(transferQuantity) || transferQuantity <= 0) {
      return sendError(res, { status: 400, message: "Quantity must be a positive whole number" });
    }

    const transferNotes =
      typeof notes === "string" ? notes.trim() : "";

    if (transferNotes.length > 500) {
      return sendError(res, { status: 400, message: "Notes cannot exceed 500 characters" });
    }

    const { data, error } = await supabaseAdmin.rpc(
      "initiate_stock_transfer",
      {
        p_user_id: req.user.id,
        p_from_branch_id: from_branch_id,
        p_to_branch_id: to_branch_id,
        p_product_id: product_id,
        p_quantity: transferQuantity,
        p_notes: transferNotes || null,
      }
    );

    if (error) {
      console.error(
        "Inventory error:",
        error?.code ? `[${error.code}]` : "",
        error?.message || "Unknown error"
      );

      return sendError(res, { status: 400, message: safeBusinessErrorMessage(error, "Unable to initiate stock transfer"), logLabel: "Operation error:", error });
    }

    return sendSuccess(res, { message: "Stock transfer initiated successfully", data: { transfer: data } });
  } catch (error) {
    console.error(
      "Branch-wise stock error:",
      error?.code ? `[${error.code}]` : "",
      error?.message || "Unknown error"
    );

    return sendError(res, { status: 500, message: "Unable to initiate stock transfer" });
  }
});

// POST: Receive pending stock transfer
router.post("/transfer/:transferId/receive", async (req, res) => {
  try {

    const { transferId } = req.params;

    if (!isUuid(transferId)) {
      return sendError(res, { status: 400, message: "Valid transfer ID is required" });
    }

    const { data, error } = await supabaseAdmin.rpc(
      "receive_stock_transfer",
      {
        p_user_id: req.user.id,
        p_transfer_id: transferId,
      }
    );

    if (error) {
      console.error(
        "Inventory error:",
        error?.code ? `[${error.code}]` : "",
        error?.message || "Unknown error"
      );

      return sendError(res, { status: 400, message: safeBusinessErrorMessage(error, "Unable to receive stock transfer"), logLabel: "Operation error:", error });
    }

    return sendSuccess(res, { message: "Stock transfer received successfully", data: { transfer: data } });
  } catch (error) {
    console.error(
      "Branch-wise stock error:",
      error?.code ? `[${error.code}]` : "",
      error?.message || "Unknown error"
    );

    return sendError(res, { status: 500, message: "Unable to receive stock transfer" });
  }
});

// POST: Cancel pending stock transfer
router.post("/transfer/:transferId/cancel", async (req, res) => {
  try {

    const { transferId } = req.params;

    const reason =
      typeof req.body?.reason === "string"
        ? req.body.reason.trim()
        : "";

    if (!isUuid(transferId)) {
      return sendError(res, { status: 400, message: "Valid transfer ID is required" });
    }

    if (!reason) {
      return sendError(res, { status: 400, message: "Cancellation reason is required" });
    }

    if (reason.length > 500) {
      return sendError(res, { status: 400, message: "Reason cannot exceed 500 characters" });
    }

    const { data, error } = await supabaseAdmin.rpc(
      "cancel_stock_transfer",
      {
        p_user_id: req.user.id,
        p_transfer_id: transferId,
        p_reason: reason,
      }
    );

    if (error) {
      console.error(
        "Inventory error:",
        error?.code ? `[${error.code}]` : "",
        error?.message || "Unknown error"
      );

      return sendError(res, { status: 400, message: safeBusinessErrorMessage(error, "Unable to cancel stock transfer"), logLabel: "Operation error:", error });
    }

    return sendSuccess(res, { message: "Stock transfer cancelled successfully", data: { transfer: data } });
  } catch (error) {
    console.error(
      "Branch-wise stock error:",
      error?.code ? `[${error.code}]` : "",
      error?.message || "Unknown error"
    );

    return sendError(res, { status: 500, message: "Unable to cancel stock transfer" });
  }
});

// POST: Approve a stock transfer request (owner or source branch admin)
router.post("/transfer/:transferId/approve", async (req, res) => {
  try {
    const { transferId } = req.params;
    if (!isUuid(transferId)) {
      return sendError(res, { status: 400, message: "Valid transfer ID is required" });
    }

    const { data, error } = await supabaseAdmin.rpc("approve_stock_transfer_request", {
      p_user_id: req.user.id,
      p_transfer_id: transferId,
    });

    if (error) {
      return sendError(res, {
        status: 400,
        message: safeBusinessErrorMessage(error, "Unable to approve stock transfer request"),
        logLabel: "Approve transfer error:",
        error,
      });
    }

    return sendSuccess(res, {
      message: "Stock transfer request approved and stock moved",
      data: { transfer: data },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to approve stock transfer request",
      logLabel: "Approve transfer error:",
      error,
    });
  }
});

// POST: Reject a stock transfer request (owner or involved branch admin)
router.post("/transfer/:transferId/reject", async (req, res) => {
  try {
    const { transferId } = req.params;
    if (!isUuid(transferId)) {
      return sendError(res, { status: 400, message: "Valid transfer ID is required" });
    }

    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
    if (reason.length > 500) {
      return sendError(res, { status: 400, message: "Reason cannot exceed 500 characters" });
    }

    const { data, error } = await supabaseAdmin.rpc("reject_stock_transfer_request", {
      p_user_id: req.user.id,
      p_transfer_id: transferId,
      p_reason: reason || null,
    });

    if (error) {
      return sendError(res, {
        status: 400,
        message: safeBusinessErrorMessage(error, "Unable to reject stock transfer request"),
        logLabel: "Reject transfer error:",
        error,
      });
    }

    return sendSuccess(res, {
      message: "Stock transfer request rejected",
      data: { transfer: data },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to reject stock transfer request",
      logLabel: "Reject transfer error:",
      error,
    });
  }
});

// GET: List the latest 200 stock transfers (read-only).
// Admin sees only transfers connected to the assigned branch.
router.get("/transfers", async (req, res) => {
  try {

    let query = supabaseAdmin
      .from("stock_transfers")
      .select(`
        id,
        transfer_number,
        from_branch_id,
        to_branch_id,
        status,
        requested_by,
        requested_at,
        initiated_by,
        received_by,
        rejected_by,
        initiated_at,
        received_at,
        rejected_at,
        rejection_reason,
        notes
      `)
      .order("initiated_at", { ascending: false })
      .limit(200);

    if (req.profile.role === "admin") {
      if (!req.profile.branch_id) {
        return sendError(res, { status: 403, message: "Admin branch assignment is missing" });
      }

      query = query.or(
        `from_branch_id.eq.${req.profile.branch_id},to_branch_id.eq.${req.profile.branch_id}`
      );
    }

    const { data: transfers, error: transferError } = await query;

    if (transferError) throw transferError;

    const transferList = transfers || [];

    if (transferList.length === 0) {
      return sendSuccess(res, { message: "OK", data: { transfers: [] } });
    }

    const branchIds = [
      ...new Set(
        transferList.flatMap((transfer) => [
          transfer.from_branch_id,
          transfer.to_branch_id,
        ])
      ),
    ];

    const transferIds = transferList.map((transfer) => transfer.id);

    const [
      { data: branches, error: branchError },
      { data: items, error: itemError },
    ] = await Promise.all([
      supabaseAdmin
        .from("branches")
        .select("id, branch_code, branch_name")
        .in("id", branchIds),

      supabaseAdmin
        .from("stock_transfer_items")
        .select("id, transfer_id, product_id, quantity")
        .in("transfer_id", transferIds),
    ]);

    if (branchError) throw branchError;
    if (itemError) throw itemError;

    const productIds = [
      ...new Set((items || []).map((item) => item.product_id)),
    ];
    const actorIds = [
      ...new Set(
        transferList
          .flatMap((t) => [t.requested_by, t.initiated_by, t.received_by, t.rejected_by])
          .filter(Boolean)
      ),
    ];

    let actorProfiles = [];
    if (actorIds.length > 0) {
      const { data: actorsData, error: actorError } = await supabaseAdmin
        .from("profiles")
        .select("id, full_name")
        .in("id", actorIds);
      if (!actorError && actorsData) {
        actorProfiles = actorsData;
      }
    }
    const actorMap = new Map(actorProfiles.map((p) => [p.id, p.full_name]));

    let products = [];

    if (productIds.length > 0) {
      const { data, error: productError } = await supabaseAdmin
        .from("products")
        .select("id, product_code, product_name, brand, model")
        .in("id", productIds);

      if (productError) throw productError;

      products = data || [];
    }

    const branchMap = new Map(
      (branches || []).map((branch) => [branch.id, branch])
    );

    const productMap = new Map(
      products.map((product) => [product.id, product])
    );

    const sortedTransfers = [...transferList].sort((a, b) => {
      const ta = new Date(a.requested_at || a.initiated_at || 0).getTime();
      const tb = new Date(b.requested_at || b.initiated_at || 0).getTime();
      return tb - ta;
    });

    const result = sortedTransfers.map((transfer) => {
      const enriched = {
        ...transfer,
        from_branch: branchMap.get(transfer.from_branch_id) || null,
        to_branch: branchMap.get(transfer.to_branch_id) || null,
        requested_by_name: transfer.requested_by ? actorMap.get(transfer.requested_by) || null : null,
        initiated_by_name: transfer.initiated_by ? actorMap.get(transfer.initiated_by) || null : null,
        received_by_name: transfer.received_by ? actorMap.get(transfer.received_by) || null : null,
        rejected_by_name: transfer.rejected_by ? actorMap.get(transfer.rejected_by) || null : null,
        items: (items || [])
          .filter((item) => item.transfer_id === transfer.id)
          .map((item) => ({
            ...item,
            product: productMap.get(item.product_id) || null,
          })),
      };
      return {
        ...enriched,
        timeline: buildTransferTimeline(enriched),
      };
    });

    return sendSuccess(res, { message: "OK", data: { transfers: result } });
  } catch (error) {
    console.error(
      "Branch-wise stock error:",
      error?.code ? `[${error.code}]` : "",
      error?.message || "Unknown error"
    );

    return sendError(res, { status: 500, message: "Unable to load stock transfers" });
  }
});

module.exports = router;
