const express = require("express");
const crypto = require("crypto");
const multer = require("multer");
const router = express.Router();
const supabaseAdmin = require("../supabase");
const { getNativePool } = require("../nativeSessions");
const { authenticate } = require("../middleware/authMiddleware");
const { validateUuidParam } = require("../middleware/validateUuid");
const { validateBody } = require("../middleware/validateBody");
const {
  createProductSchema,
  updateProductSchema,
  bulkUpdateProductGstSchema,
  createCategorySchema,
  updateCategorySchema,
} = require("../validation/schemas");
const { sendSuccess, sendError } = require("../utils/apiResponse");
const {
  PRODUCT_PHOTOS_BUCKET,
  MAX_PHOTO_BYTES,
  reencodeProductPhoto,
  signProductPhotoPath,
  signProductPhotoMap,
} = require("../utils/productPhotos");
const { effectiveLowStockLevel } = require("../utils/stockStatus");
const { nextInternalEan13 } = require("../utils/barcode");

const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PHOTO_BYTES },
});

router.param("id", validateUuidParam("id"));

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function createNativeProduct(req, res, profile) {
  const { product_code, product_name, barcode, brand, model, category_id, selling_price, branch_id } = req.body;
  const code = String(product_code || "").trim();
  const name = String(product_name || "").trim();
  const cleanBarcode = String(barcode || "").trim() || null;
  const price = Number(selling_price);
  if (!code || !name || selling_price === "" || selling_price === null || selling_price === undefined || !Number.isFinite(price) || price < 0) {
    return sendError(res, { status: 400, message: "Product code, product name and valid selling price are required" });
  }
  if (!UUID_PATTERN.test(String(branch_id || ""))) return sendError(res, { status: 400, message: "A valid branch is required" });
  if (profile.role === "admin" && profile.branch_id !== branch_id) return sendError(res, { status: 403, message: "Admin can only add products for the assigned branch" });
  if (category_id && !UUID_PATTERN.test(String(category_id))) return sendError(res, { status: 400, message: "Invalid category ID" });

  const db = getNativePool();
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const branch = await client.query("SELECT id FROM branches WHERE id = $1 AND is_active = true", [branch_id]);
    if (!branch.rowCount) {
      await client.query("ROLLBACK");
      return sendError(res, { status: 400, message: "Invalid or inactive branch" });
    }
    if (category_id) {
      const category = await client.query("SELECT id FROM categories WHERE id = $1 AND is_active = true", [category_id]);
      if (!category.rowCount) {
        await client.query("ROLLBACK");
        return sendError(res, { status: 400, message: "Invalid or inactive category" });
      }
    }
    const inserted = await client.query(
      `INSERT INTO products (product_code, product_name, barcode, brand, model, category_id, selling_price, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, true) RETURNING *`,
      [code, name, cleanBarcode, String(brand || "").trim() || null, String(model || "").trim() || null, category_id || null, price]
    );
    const product = inserted.rows[0];
    await client.query("INSERT INTO branch_stock (branch_id, product_id, quantity, low_stock_level) VALUES ($1, $2, 0, 1)", [branch_id, product.id]);
    await client.query("COMMIT");
    return sendSuccess(res, {
      status: 201,
      message: "Product created successfully.",
      data: { product: { ...product, selling_price: Number(product.selling_price) } },
    });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function updateNativeProduct(req, res, updates) {
  if (!UUID_PATTERN.test(String(req.params.id || ""))) return sendError(res, { status: 400, message: "Invalid product ID" });
  if (updates.category_id && !UUID_PATTERN.test(updates.category_id)) return sendError(res, { status: 400, message: "Invalid category ID" });
  const db = getNativePool();
  if (updates.category_id) {
    const category = await db.query("SELECT id FROM categories WHERE id = $1 AND is_active = true", [updates.category_id]);
    if (!category.rowCount) return sendError(res, { status: 400, message: "Invalid or inactive category" });
  }
  const fields = Object.keys(updates);
  const assignments = fields.map((field, index) => `${field} = $${index + 1}`).join(", ");
  const values = fields.map((field) => updates[field]);
  values.push(req.params.id);
  const result = await db.query(`UPDATE products SET ${assignments} WHERE id = $${values.length} RETURNING *`, values);
  if (!result.rowCount) return sendError(res, { status: 404, message: "Product not found." });
  const product = result.rows[0];
  return sendSuccess(res, {
    message: "Product updated successfully.",
    data: { product: { ...product, selling_price: Number(product.selling_price) } },
  });
}

async function getNativeProductCatalog(profile, requestedBranchId) {
  if (profile.role === "admin" && !profile.branch_id) {
    return { status: 403, error: "Admin branch is not assigned" };
  }
  if (profile.role === "admin" && requestedBranchId && requestedBranchId !== profile.branch_id) {
    return { status: 403, error: "Admin can only access the assigned branch" };
  }

  const branchScopeId = profile.role === "admin" ? profile.branch_id : null;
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
  const selectedBranchId = profile.role === "admin" ? profile.branch_id : requestedBranchId || branches[0]?.id;
  if (!selectedBranchId || !branches.some((branch) => branch.id === selectedBranchId)) {
    return { status: 400, error: "No active branch available" };
  }

  const [categoriesResult, productsResult, stockResult] = await Promise.all([
    db.query("SELECT id, category_name FROM categories WHERE is_active = true ORDER BY category_name"),
    db.query(
      `SELECT id, product_code, barcode, product_name, brand, model, category_id,
              selling_price, is_active, created_at
         FROM products
        ORDER BY product_name`
    ),
    db.query(
      "SELECT product_id, quantity, low_stock_level FROM branch_stock WHERE branch_id = $1",
      [selectedBranchId]
    ),
  ]);

  const stockMap = new Map(stockResult.rows.map((item) => [item.product_id, item]));
  return {
    success: true,
    role: profile.role,
    branches,
    categories: categoriesResult.rows,
    products: productsResult.rows.map((product) => {
      const stock = stockMap.get(product.id);
      return {
        ...product,
        selling_price: Number(product.selling_price),
        stock: Number(stock?.quantity || 0),
        low_stock_level: Number(stock?.low_stock_level ?? 1),
      };
    }),
    branch_id: selectedBranchId,
  };
}

async function validateBranch(branchId) {
  if (!branchId) return false;

  const { data, error } = await supabaseAdmin
    .from("branches")
    .select("id")
    .eq("id", branchId)
    .eq("is_active", true)
    .maybeSingle();

  return !error && !!data;
}

// GET: Products, categories, branches and selected branch stock
router.get("/", authenticate({ roles: ["owner", "admin"], allowNative: true }), async (req, res) => {
  try {
    const profile = req.profile;
    if (req.authMode === "native") {
      const result = await getNativeProductCatalog(profile, req.query.branch_id);
      if (result.status) return sendError(res, { status: result.status, message: result.error });
      const { success: _s, ...catalogData } = result;
      return sendSuccess(res, { message: "Products loaded.", data: catalogData });
    }

    const requestedBranch = req.query.branch_id;

    let branchId = requestedBranch;

    if (profile.role === "admin") {
      branchId = profile.branch_id;

      if (requestedBranch && requestedBranch !== profile.branch_id) {
        return sendError(res, {
          status: 403,
          message: "Admin can only access the assigned branch.",
        });
      }
    }

    const [
      { data: branches, error: branchError },
      { data: categories, error: categoryError },
      { data: products, error: productError },
    ] = await Promise.all([
      supabaseAdmin
        .from("branches")
        .select("id, branch_code, branch_name")
        .eq("is_active", true)
        .order("branch_code"),

      supabaseAdmin
        .from("categories")
        .select("id, category_name, is_active")
        .eq("is_active", true)
        .order("category_name"),

      supabaseAdmin
        .from("products")
        .select(
          "id, product_code, barcode, product_name, brand, model, compatible_models, photo_path, category_id, selling_price, gst_rate, price_includes_gst, is_active, created_at"
        )
        .order("product_name"),
    ]);

    if (branchError) throw branchError;
    if (categoryError) throw categoryError;
    if (productError) throw productError;

    if (!branchId && branches?.length) {
      branchId = branches[0].id;
    }

    if (!branchId || !(await validateBranch(branchId))) {
      return sendError(res, { status: 400, message: "No active branch available" });
    }

    const { data: stock, error: stockError } = await supabaseAdmin
      .from("branch_stock")
      .select("product_id, quantity, low_stock_level")
      .eq("branch_id", branchId);

    if (stockError) throw stockError;

    const stockMap = new Map(
      (stock || []).map((item) => [item.product_id, item])
    );

    const photoUrls = await signProductPhotoMap(
      supabaseAdmin,
      (products || []).map((p) => p.photo_path)
    );

    const result = (products || []).map((product) => {
      const branchStock = stockMap.get(product.id);

      return {
        ...product,
        photo_url: product.photo_path ? photoUrls.get(product.photo_path) || null : null,
        selling_price: Number(product.selling_price),
        gst_rate: Number(product.gst_rate ?? 18),
        price_includes_gst: product.price_includes_gst !== false,
        stock: Number(branchStock?.quantity || 0),
        has_branch_stock: Boolean(branchStock),
        low_stock_level: effectiveLowStockLevel(branchStock?.low_stock_level),
      };
    });

    return sendSuccess(res, {
      message: "Products loaded.",
      data: {
        role: profile.role,
        branches: branches || [],
        categories: categories || [],
        products: result,
        branch_id: branchId,
      },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to load products.",
      logLabel: "Products GET error:",
      error,
    });
  }
});

// POST: Create a product and its zero-stock branch record
router.post("/", authenticate({ roles: ["owner", "admin"], allowNative: true }), validateBody(createProductSchema), async (req, res) => {
  try {
    const profile = req.profile;
    if (req.authMode === "native") return await createNativeProduct(req, res, profile);

    const {
      product_code,
      product_name,
      barcode,
      brand,
      model,
      category_id,
      selling_price,
      branch_id,
    } = req.body;

    const code = String(product_code || "").trim();
    const name = String(product_name || "").trim();
    const cleanBarcode = String(barcode || "").trim() || null;
    const price = Number(selling_price);

    if (!code || !name || selling_price === "" ||
        selling_price === null || selling_price === undefined ||
        !Number.isFinite(price) || price < 0) {
      return sendError(res, { status: 400, message: "Product code, product name and valid selling price are required" });
    }

    if (!branch_id) {
      return sendError(res, { status: 400, message: "Branch is required" });
    }

    if (
      profile.role === "admin" &&
      profile.branch_id !== branch_id
    ) {
      return sendError(res, { status: 403, message: "Admin can only add products for the assigned branch" });
    }

    if (!(await validateBranch(branch_id))) {
      return sendError(res, { status: 400, message: "Invalid or inactive branch" });
    }

    if (category_id) {
      const { data: category, error: categoryError } =
        await supabaseAdmin
          .from("categories")
          .select("id")
          .eq("id", category_id)
          .eq("is_active", true)
          .maybeSingle();

      if (categoryError || !category) {
        return sendError(res, { status: 400, message: "Invalid or inactive category" });
      }
    }

    const { data: existingCode, error: codeError } =
      await supabaseAdmin
        .from("products")
        .select("id")
        .eq("product_code", code)
        .maybeSingle();

    if (codeError) throw codeError;

    if (existingCode) {
      return sendError(res, { status: 409, message: "Product code already exists" });
    }

    if (cleanBarcode) {
      const { data: existingBarcode, error: barcodeError } =
        await supabaseAdmin
          .from("products")
          .select("id")
          .eq("barcode", cleanBarcode)
          .maybeSingle();

      if (barcodeError) throw barcodeError;

      if (existingBarcode) {
        return sendError(res, { status: 409, message: "Barcode already assigned to another product" });
      }
    }

    const finalBarcode = cleanBarcode || (await nextInternalEan13(supabaseAdmin));

    const { data: product, error: insertError } =
      await supabaseAdmin
        .from("products")
        .insert({
          product_code: code,
          product_name: name,
          barcode: finalBarcode,
          brand: String(brand || "").trim() || null,
          model: String(model || "").trim() || null,
          compatible_models: String(req.body.compatible_models || "").trim() || null,
          category_id: category_id || null,
          selling_price: price,
          gst_rate: Number(req.validatedBody.gst_rate ?? 18),
          price_includes_gst: req.validatedBody.price_includes_gst !== false,
          is_active: true,
        })
        .select()
        .single();

    if (insertError) throw insertError;

    const parsedLowStockLevel =
      req.body.low_stock_level !== undefined && req.body.low_stock_level !== null && req.body.low_stock_level !== ""
        ? Math.max(0, Math.floor(Number(req.body.low_stock_level)))
        : 5;

    const { error: stockError } = await supabaseAdmin
      .from("branch_stock")
      .insert({
        branch_id,
        product_id: product.id,
        quantity: 0,
        low_stock_level: Number.isFinite(parsedLowStockLevel) ? parsedLowStockLevel : 5,
      });

    if (stockError) {
      // Remove only this newly created product if stock setup fails.
      const { error: rollbackError } = await supabaseAdmin
        .from("products")
        .delete()
        .eq("id", product.id);

      if (rollbackError) {
        console.error("Product rollback error:", rollbackError?.code ? `[${rollbackError.code}] ${rollbackError.message}` : rollbackError?.message);
      }

      throw stockError;
    }

    return sendSuccess(res, { status: 201, message: "Product created successfully", data: { product } });
  } catch (error) {
    console.error("Products POST error:", error?.code ? `[${error.code}] ${error.message}` : error?.message);

    if (error.code === "23505") {
      return sendError(res, { status: 409, message: "Product code or barcode already exists" });
    }

    return sendError(res, { status: 500, message: "Unable to create product" });
  }
});

// PATCH: Edit product details or deactivate/reactivate
router.patch("/:id", authenticate({ roles: ["owner", "admin"], allowNative: true }), validateBody(updateProductSchema), async (req, res) => {
  try {
    const nativeProfile = req.authMode === "native" ? req.profile : null;

    const updates = {};
    const allowedFields = [
      "product_code",
      "product_name",
      "barcode",
      "brand",
      "model",
      "compatible_models",
      "category_id",
      "selling_price",
      "gst_rate",
      "price_includes_gst",
      "is_active",
    ];

    for (const field of allowedFields) {
      if (Object.prototype.hasOwnProperty.call(req.body, field)) {
        updates[field] = req.body[field];
      }
    }
if (
  updates.is_active !== undefined &&
  typeof updates.is_active !== "boolean"
) {
  return sendError(res, { status: 400, message: "is_active must be true or false" });
}

if (updates.category_id !== undefined) {
  if (updates.category_id === "" || updates.category_id === null) {
    updates.category_id = null;
  } else if (typeof updates.category_id !== "string") {
    return sendError(res, { status: 400, message: "Invalid category ID" });
  }
}

if (
  updates.selling_price !== undefined &&
  (updates.selling_price === null ||
(typeof updates.selling_price === "string" &&
 updates.selling_price.trim() === ""))
) {
  return sendError(res, { status: 400, message: "Selling price is required" });
}
    if (Object.keys(updates).length === 0) {
      return sendError(res, { status: 400, message: "No product fields supplied" });
    }

    if (updates.product_code !== undefined) {
      updates.product_code = String(updates.product_code).trim();

      if (!updates.product_code) {
        return sendError(res, { status: 400, message: "Product code cannot be empty" });
      }
    }

    if (updates.product_name !== undefined) {
      updates.product_name = String(updates.product_name).trim();

      if (!updates.product_name) {
        return sendError(res, { status: 400, message: "Product name cannot be empty" });
      }
    }

    if (updates.barcode !== undefined) {
      updates.barcode = String(updates.barcode || "").trim() || null;
    }

    if (updates.selling_price !== undefined) {
      updates.selling_price = Number(updates.selling_price);

      if (!Number.isFinite(updates.selling_price) ||
          updates.selling_price < 0) {
        return sendError(res, { status: 400, message: "Invalid selling price" });
      }
    }

    if (updates.category_id) {
      const { data: category, error } = await supabaseAdmin
        .from("categories")
        .select("id")
        .eq("id", updates.category_id)
        .eq("is_active", true)
        .maybeSingle();

      if (error || !category) {
        return sendError(res, { status: 400, message: "Invalid or inactive category" });
      }
    }

    if (updates.product_code !== undefined) {
      const { data: duplicate, error } = await supabaseAdmin
        .from("products")
        .select("id")
        .eq("product_code", updates.product_code)
        .neq("id", req.params.id)
        .maybeSingle();

      if (error) throw error;

      if (duplicate) {
        return sendError(res, { status: 409, message: "Product code already exists" });
      }
    }

    if (updates.barcode) {
      const { data: duplicate, error } = await supabaseAdmin
        .from("products")
        .select("id")
        .eq("barcode", updates.barcode)
        .neq("id", req.params.id)
        .maybeSingle();

      if (error) throw error;

      if (duplicate) {
        return sendError(res, { status: 409, message: "Barcode already exists" });
      }
    }

    for (const field of ["brand", "model"]) {
      if (updates[field] !== undefined) {
        updates[field] = String(updates[field] || "").trim() || null;
      }
    }

    if (nativeProfile) return await updateNativeProduct(req, res, updates);

    const { data: product, error } = await supabaseAdmin
      .from("products")
      .update(updates)
      .eq("id", req.params.id)
      .select()
      .single();

    if (error) throw error;

    const targetBranchId =
      req.profile.role === "admin" ? req.profile.branch_id : req.body.branch_id;
    if (
      req.body.low_stock_level !== undefined &&
      req.body.low_stock_level !== null &&
      req.body.low_stock_level !== "" &&
      targetBranchId
    ) {
      const nextLevel = Math.max(0, Math.floor(Number(req.body.low_stock_level)));
      if (Number.isFinite(nextLevel)) {
        await supabaseAdmin
          .from("branch_stock")
          .update({ low_stock_level: nextLevel })
          .eq("product_id", req.params.id)
          .eq("branch_id", targetBranchId);
      }
    }

    return sendSuccess(res, { message: "Product updated successfully", data: { product } });
  } catch (error) {
    console.error("Products PATCH error:", error?.code ? `[${error.code}] ${error.message}` : error?.message);

    if (error.code === "23505") {
      return sendError(res, { status: 409, message: "Product code or barcode already exists" });
    }

    return sendError(res, { status: 500, message: "Unable to update product" });
  }
});
// GET: Load all categories for category management
router.get("/categories", authenticate({ roles: ["owner", "admin"], allowNative: true }), async (req, res) => {
  try {
    if (req.authMode === "native") {
      const { rows } = await getNativePool().query(
        "SELECT id, category_name, is_active, created_at FROM categories ORDER BY category_name"
      );
      return sendSuccess(res, { message: "Categories loaded.", data: { categories: rows } });
    }

    const { data: categories, error } = await supabaseAdmin
      .from("categories")
      .select("id, category_name, is_active, created_at")
      .order("category_name");

    if (error) throw error;

    return sendSuccess(res, {
      message: "Categories loaded.",
      data: { categories: categories || [] },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to load categories.",
      logLabel: "Categories GET error:",
      error,
    });
  }
});
// POST: Create a new category
router.post("/categories", authenticate({ roles: ["owner", "admin"], allowNative: true }), validateBody(createCategorySchema), async (req, res) => {
  try {
    if (req.authMode === "native") {
      const categoryName = req.validatedBody.category_name;
      const db = getNativePool();
      const duplicate = await db.query("SELECT id FROM categories WHERE lower(category_name) = lower($1)", [categoryName]);
      if (duplicate.rowCount) return sendError(res, { status: 409, message: "This category already exists." });
      const inserted = await db.query("INSERT INTO categories (category_name, is_active) VALUES ($1, true) RETURNING *", [categoryName]);
      return sendSuccess(res, { status: 201, message: "Category created successfully.", data: { category: inserted.rows[0] } });
    }

    const categoryName = req.validatedBody.category_name;

    if (!categoryName) {
      return sendError(res, { status: 400, message: "Category name is required" });
    }

    if (categoryName.length > 100) {
      return sendError(res, { status: 400, message: "Category name cannot exceed 100 characters" });
    }

    const { data: existingCategories, error: checkError } =
      await supabaseAdmin
        .from("categories")
        .select("id, category_name");

    if (checkError) throw checkError;

    const duplicate = (existingCategories || []).some(
      (category) =>
        category.category_name.trim().toLowerCase() ===
        categoryName.toLowerCase()
    );

    if (duplicate) {
      return sendError(res, { status: 409, message: "This category already exists" });
    }

    const { data: category, error } = await supabaseAdmin
      .from("categories")
      .insert({
        category_name: categoryName,
        is_active: true,
      })
      .select()
      .single();

    if (error) throw error;

    return sendSuccess(res, { status: 201, message: "Category created successfully", data: { category } });
  } catch (error) {
    console.error("Category POST error:", error?.code ? `[${error.code}] ${error.message}` : error?.message);

    if (error.code === "23505") {
      return sendError(res, { status: 409, message: "This category already exists" });
    }

    return sendError(res, { status: 500, message: "Unable to create category" });
  }
});

// PATCH: Rename, activate or deactivate a category
router.patch("/categories/:id", authenticate({ roles: ["owner", "admin"], allowNative: true }), validateBody(updateCategorySchema), async (req, res) => {
  try {
    const nativeProfile = req.authMode === "native" ? req.profile : null;

    const updates = {};

    if (
      Object.prototype.hasOwnProperty.call(
        req.body,
        "category_name"
      )
    ) {
      const categoryName = String(req.body.category_name || "").trim();

      if (!categoryName || categoryName.length > 100) {
        return sendError(res, { status: 400, message: "Enter a valid category name (maximum 100 characters)" });
      }

      const { data: existingCategories, error: checkError } =
        await supabaseAdmin
          .from("categories")
          .select("id, category_name")
          .neq("id", req.params.id);

      if (checkError) throw checkError;

      const duplicate = (existingCategories || []).some(
        (category) =>
          category.category_name.trim().toLowerCase() ===
          categoryName.toLowerCase()
      );

      if (duplicate) {
        return sendError(res, { status: 409, message: "This category name already exists" });
      }

      updates.category_name = categoryName;
    }

    if (
      Object.prototype.hasOwnProperty.call(req.body, "is_active")
    ) {
      if (typeof req.body.is_active !== "boolean") {
        return sendError(res, { status: 400, message: "is_active must be true or false" });
      }

      updates.is_active = req.body.is_active;
    }

    if (Object.keys(updates).length === 0) {
      return sendError(res, { status: 400, message: "No category changes supplied" });
    }

    if (nativeProfile) {
      if (!UUID_PATTERN.test(String(req.params.id || ""))) return sendError(res, { status: 400, message: "Invalid category ID" });
      const db = getNativePool();
      if (updates.category_name) {
        const duplicate = await db.query(
          "SELECT id FROM categories WHERE lower(category_name) = lower($1) AND id <> $2",
          [updates.category_name, req.params.id]
        );
        if (duplicate.rowCount) return sendError(res, { status: 409, message: "This category name already exists" });
      }
      const fields = Object.keys(updates);
      const values = fields.map((field) => updates[field]);
      const assignments = fields.map((field, index) => `${field} = $${index + 1}`).join(", ");
      values.push(req.params.id);
      const result = await db.query(`UPDATE categories SET ${assignments} WHERE id = $${values.length} RETURNING *`, values);
      if (!result.rowCount) return sendError(res, { status: 404, message: "Category not found" });
      return sendSuccess(res, { message: "Category updated successfully", data: { category: result.rows[0] } });
    }

    const { data: category, error } = await supabaseAdmin
      .from("categories")
      .update(updates)
      .eq("id", req.params.id)
      .select()
      .maybeSingle();

    if (error) throw error;

    if (!category) {
      return sendError(res, { status: 404, message: "Category not found" });
    }

    return sendSuccess(res, { message: "Category updated successfully", data: { category } });
  } catch (error) {
    console.error("Category PATCH error:", error?.code ? `[${error.code}] ${error.message}` : error?.message);

    if (error.code === "23505") {
      return sendError(res, { status: 409, message: "This category name already exists" });
    }

    return sendError(res, { status: 500, message: "Unable to update category" });
  }
});

// POST: Upload/replace product photo (Owner/Admin only; private bucket, max 1 MB, 400px WebP)
router.post(
  "/:id/photo",
  authenticate({ roles: ["owner", "admin"] }),
  (req, res, next) => {
    photoUpload.single("photo")(req, res, (err) => {
      if (err) {
        if (err.code === "LIMIT_FILE_SIZE") {
          return sendError(res, { status: 400, message: "Product photo must be 1 MB or smaller." });
        }
        return sendError(res, { status: 400, message: "Invalid photo upload request." });
      }
      return next();
    });
  },
  async (req, res) => {
    try {
      if (!req.file?.buffer) {
        return sendError(res, { status: 400, message: "Please select an image file to upload." });
      }

      const { data: product, error: prodError } = await supabaseAdmin
        .from("products")
        .select("id, photo_path")
        .eq("id", req.params.id)
        .maybeSingle();

      if (prodError) throw prodError;
      if (!product) {
        return sendError(res, { status: 404, message: "Product not found." });
      }

      let webpBuffer;
      try {
        webpBuffer = await reencodeProductPhoto(req.file.buffer);
      } catch (imgErr) {
        return sendError(res, {
          status: imgErr.status || 400,
          message: imgErr.message || "Only JPEG, PNG, or WebP images are allowed.",
        });
      }

      const newPath = `${product.id}/${crypto.randomUUID()}.webp`;
      const { error: uploadError } = await supabaseAdmin.storage
        .from(PRODUCT_PHOTOS_BUCKET)
        .upload(newPath, webpBuffer, {
          contentType: "image/webp",
          upsert: false,
        });

      if (uploadError) throw uploadError;

      const { error: updateError } = await supabaseAdmin
        .from("products")
        .update({ photo_path: newPath })
        .eq("id", product.id);

      if (updateError) {
        await supabaseAdmin.storage.from(PRODUCT_PHOTOS_BUCKET).remove([newPath]);
        throw updateError;
      }

      if (product.photo_path && product.photo_path !== newPath) {
        await supabaseAdmin.storage.from(PRODUCT_PHOTOS_BUCKET).remove([product.photo_path]);
      }

      const photoUrl = await signProductPhotoPath(supabaseAdmin, newPath);
      return sendSuccess(res, {
        message: "Product photo updated.",
        data: { photo_path: newPath, photo_url: photoUrl },
      });
    } catch (error) {
      console.error("Product photo POST error:", error?.code ? `[${error.code}] ${error.message}` : error?.message);
      return sendError(res, { status: 500, message: "Unable to upload product photo." });
    }
  }
);

// DELETE: Remove product photo (Owner/Admin only)
router.delete("/:id/photo", authenticate({ roles: ["owner", "admin"] }), async (req, res) => {
  try {
    const { data: product, error: prodError } = await supabaseAdmin
      .from("products")
      .select("id, photo_path")
      .eq("id", req.params.id)
      .maybeSingle();

    if (prodError) throw prodError;
    if (!product) {
      return sendError(res, { status: 404, message: "Product not found." });
    }

    const oldPath = product.photo_path;
    const { error: updateError } = await supabaseAdmin
      .from("products")
      .update({ photo_path: null })
      .eq("id", product.id);

    if (updateError) throw updateError;

    if (oldPath) {
      await supabaseAdmin.storage.from(PRODUCT_PHOTOS_BUCKET).remove([oldPath]);
    }

    return sendSuccess(res, { message: "Product photo removed.", data: { photo_path: null, photo_url: null } });
  } catch (error) {
    console.error("Product photo DELETE error:", error?.code ? `[${error.code}] ${error.message}` : error?.message);
    return sendError(res, { status: 500, message: "Unable to remove product photo." });
  }
});

// POST: Bulk update GST rate and price_includes_gst (by product_ids or Excel product_code items)
router.post(
  "/bulk-gst",
  authenticate({ roles: ["owner", "admin"] }),
  validateBody(bulkUpdateProductGstSchema),
  async (req, res) => {
    try {
      const { product_ids, gst_rate, price_includes_gst, items } = req.validatedBody;
      let updatedCount = 0;

      if (Array.isArray(product_ids) && product_ids.length > 0) {
        const updates = {};
        if (gst_rate !== undefined) updates.gst_rate = Number(gst_rate);
        if (price_includes_gst !== undefined) updates.price_includes_gst = Boolean(price_includes_gst);
        if (Object.keys(updates).length === 0) {
          return sendError(res, { status: 400, message: "Select a GST rate or inclusive option to update." });
        }

        const { data: updatedRows, error: updateError } = await supabaseAdmin
          .from("products")
          .update(updates)
          .in("id", product_ids)
          .select("id");
        if (updateError) throw updateError;
        updatedCount = (updatedRows || []).length;
      } else if (Array.isArray(items) && items.length > 0) {
        const codes = Array.from(new Set(items.map((item) => item.product_code.trim())));
        const { data: existingProducts, error: findError } = await supabaseAdmin
          .from("products")
          .select("id, product_code")
          .in("product_code", codes);
        if (findError) throw findError;

        const idByCode = new Map(
          (existingProducts || []).map((p) => [String(p.product_code).trim().toLowerCase(), p.id])
        );
        const missingCodes = [];
        for (const item of items) {
          const prodId = idByCode.get(item.product_code.trim().toLowerCase());
          if (!prodId) {
            missingCodes.push(item.product_code);
            continue;
          }
          const { error: rowError } = await supabaseAdmin
            .from("products")
            .update({
              gst_rate: Number(item.gst_rate),
              price_includes_gst: Boolean(item.price_includes_gst),
            })
            .eq("id", prodId);
          if (rowError) throw rowError;
          updatedCount += 1;
        }

        if (updatedCount === 0 && missingCodes.length > 0) {
          return sendError(res, {
            status: 400,
            message: `No matching products found. Unknown codes: ${missingCodes.slice(0, 5).join(", ")}`,
          });
        }
      } else {
        return sendError(res, { status: 400, message: "Select products or upload an Excel file." });
      }

      await supabaseAdmin.from("audit_logs").insert({
        branch_id: req.profile.branch_id || null,
        user_id: req.user.id,
        action: "products_bulk_gst_updated",
        table_name: "products",
        details: { updated_count: updatedCount, gst_rate, price_includes_gst },
      });

      return sendSuccess(res, {
        message: `Updated GST settings on ${updatedCount} ${updatedCount === 1 ? "product" : "products"}.`,
        data: { updated_count: updatedCount },
      });
    } catch (error) {
      console.error("Bulk GST update error:", error?.code ? `[${error.code}] ${error.message}` : error?.message);
      return sendError(res, { status: 500, message: "Unable to bulk update product GST settings." });
    }
  }
);

const ALLOWED_IMPORT_GST_RATES = new Set([0, 5, 12, 18, 28]);

async function evaluateProductImportRows({
  rows,
  profile,
  createMissingCategories = false,
}) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error("No product rows found in the uploaded file.");
  }
  if (rows.length > 2000) {
    throw new Error("A single import file can include at most 2,000 rows.");
  }

  const [{ data: existingProducts, error: prodErr }, { data: categories, error: catErr }, { data: branches, error: brErr }] =
    await Promise.all([
      supabaseAdmin
        .from("products")
        .select("id, product_code, barcode, product_name, category_id"),
      supabaseAdmin
        .from("categories")
        .select("id, category_name, is_active"),
      supabaseAdmin
        .from("branches")
        .select("id, branch_code, branch_name")
        .eq("is_active", true)
        .order("branch_code"),
    ]);

  if (prodErr) throw prodErr;
  if (catErr) throw catErr;
  if (brErr) throw brErr;

  const byBarcode = new Map();
  const byCode = new Map();
  for (const p of existingProducts || []) {
    if (p.barcode) byBarcode.set(String(p.barcode).trim().toLowerCase(), p);
    if (p.product_code) byCode.set(String(p.product_code).trim().toLowerCase(), p);
  }

  const categoryMap = new Map();
  for (const c of categories || []) {
    if (c.category_name) {
      categoryMap.set(String(c.category_name).trim().toLowerCase(), c);
    }
  }

  const branchByCode = new Map();
  for (const b of branches || []) {
    if (b.branch_code) {
      const upper = String(b.branch_code).trim().toUpperCase();
      branchByCode.set(upper, b);
      branchByCode.set(upper.replace(/[^A-Z0-9]/g, ""), b);
    }
  }

  const seenBarcodes = new Set();
  const seenCodes = new Set();
  const unknownCategories = new Set();
  const evaluated = [];

  for (let idx = 0; idx < rows.length; idx += 1) {
    const raw = rows[idx] || {};
    const rowNumber = Number(raw.row_number) || idx + 2;
    const productCode = String(raw.product_code || "").trim();
    const productName = String(raw.product_name || "").trim();
    const brand = String(raw.brand || "").trim();
    const model = String(raw.model || "").trim();
    const categoryName = String(raw.category || "").trim();
    const barcode = String(raw.barcode || "").trim();
    const sellingPrice = Number(raw.selling_price);
    const purchasePriceRaw =
      raw.purchase_price !== undefined && raw.purchase_price !== null && String(raw.purchase_price).trim() !== ""
        ? Number(raw.purchase_price)
        : null;
    const gstRateRaw =
      raw.gst_rate !== undefined && raw.gst_rate !== null && String(raw.gst_rate).trim() !== ""
        ? Number(raw.gst_rate)
        : 18;
    const priceIncludesGst =
      raw.price_includes_gst === undefined || raw.price_includes_gst === null || raw.price_includes_gst === ""
        ? true
        : typeof raw.price_includes_gst === "boolean"
          ? raw.price_includes_gst
          : !["no", "false", "0", "n"].includes(String(raw.price_includes_gst).trim().toLowerCase());
    const lowStockRaw =
      raw.low_stock_level !== undefined && raw.low_stock_level !== null && String(raw.low_stock_level).trim() !== ""
        ? Number(raw.low_stock_level)
        : 5;

    const reasons = [];
    if (!productName) reasons.push("Missing product_name");
    if (!categoryName) reasons.push("Missing category");
    if (
      raw.selling_price === undefined ||
      raw.selling_price === null ||
      String(raw.selling_price).trim() === "" ||
      !Number.isFinite(sellingPrice) ||
      sellingPrice < 0
    ) {
      reasons.push("Invalid selling_price");
    }
    if (purchasePriceRaw !== null && (!Number.isFinite(purchasePriceRaw) || purchasePriceRaw < 0)) {
      reasons.push("Invalid purchase_price");
    }
    if (!ALLOWED_IMPORT_GST_RATES.has(gstRateRaw)) {
      reasons.push("gst_rate must be 0, 5, 12, 18, or 28");
    }
    if (!Number.isInteger(lowStockRaw) || lowStockRaw < 0) {
      reasons.push("low_stock_level must be a non-negative whole number");
    }

    const barcodeKey = barcode.toLowerCase();
    const codeKey = productCode.toLowerCase();

    if (barcode) {
      if (seenBarcodes.has(barcodeKey)) {
        reasons.push(`Duplicate barcode in file: ${barcode}`);
      }
      seenBarcodes.add(barcodeKey);
    }
    if (productCode) {
      if (seenCodes.has(codeKey)) {
        reasons.push(`Duplicate product_code in file: ${productCode}`);
      }
      seenCodes.add(codeKey);
    }

    const matchedByBarcode = barcode ? byBarcode.get(barcodeKey) || null : null;
    const matchedByCode = productCode ? byCode.get(codeKey) || null : null;
    let matchedProduct = matchedByBarcode || matchedByCode;

    if (matchedByBarcode && matchedByCode && matchedByBarcode.id !== matchedByCode.id) {
      reasons.push("Barcode and product_code match two different existing products");
      matchedProduct = null;
    } else if (matchedByCode && barcode && matchedByBarcode && matchedByBarcode.id !== matchedByCode.id) {
      reasons.push(`Barcode ${barcode} already belongs to another product in DB`);
    }

    const catKey = categoryName.toLowerCase();
    const matchedCategory = categoryName ? categoryMap.get(catKey) || null : null;
    let unknownCategoryFlag = false;
    if (categoryName && !matchedCategory) {
      unknownCategories.add(categoryName);
      if (!createMissingCategories) {
        unknownCategoryFlag = true;
        reasons.push(`Unknown category: ${categoryName}`);
      }
    }

    const openingStocks = {};
    const rawStocks = raw.opening_stocks && typeof raw.opening_stocks === "object" ? raw.opening_stocks : {};
    for (const [rawBranchCode, rawQty] of Object.entries(rawStocks)) {
      if (rawQty === undefined || rawQty === null || String(rawQty).trim() === "") continue;
      const qty = Number(rawQty);
      const bCode = String(rawBranchCode).trim().toUpperCase();
      const branch = branchByCode.get(bCode) || branchByCode.get(bCode.replace(/[^A-Z0-9]/g, ""));
      if (!branch) {
        reasons.push(`Unknown branch code in opening stock: ${bCode}`);
        continue;
      }
      if (!Number.isInteger(qty) || qty < 0) {
        reasons.push(`Invalid opening stock for ${bCode}`);
        continue;
      }
      if (qty > 0 && profile.role === "admin" && branch.id !== profile.branch_id) {
        reasons.push(`Admin can only set opening stock for assigned branch (${branch.branch_code} blocked)`);
        continue;
      }
      if (qty > 0) {
        openingStocks[branch.branch_code.toUpperCase()] = qty;
      }
    }

    const action = reasons.length > 0 ? "error" : matchedProduct ? "update" : "new";
    evaluated.push({
      row_number: rowNumber,
      action,
      reason: reasons.join("; "),
      unknown_category: unknownCategoryFlag,
      matched_product_id: matchedProduct?.id || null,
      product_code: productCode,
      product_name: productName,
      brand,
      model,
      category: categoryName,
      category_id: matchedCategory?.id || null,
      barcode,
      selling_price: Number.isFinite(sellingPrice) ? sellingPrice : 0,
      purchase_price: purchasePriceRaw,
      gst_rate: gstRateRaw,
      price_includes_gst: priceIncludesGst,
      low_stock_level: Number.isInteger(lowStockRaw) && lowStockRaw >= 0 ? lowStockRaw : 5,
      opening_stocks: openingStocks,
    });
  }

  return {
    branches: branches || [],
    summary: {
      total: evaluated.length,
      new_count: evaluated.filter((r) => r.action === "new").length,
      update_count: evaluated.filter((r) => r.action === "update").length,
      error_count: evaluated.filter((r) => r.action === "error").length,
      unknown_categories: Array.from(unknownCategories),
    },
    rows: evaluated,
  };
}

// POST: Owner-only bulk generate internal EAN-13 barcodes for products missing one
router.post("/generate-barcodes", authenticate({ roles: ["owner"] }), async (req, res) => {
  try {
    const { data, error } = await supabaseAdmin.rpc("generate_missing_barcodes", {
      p_user_id: req.user.id,
    });

    if (!error && data) {
      return sendSuccess(res, {
        message: `Generated barcodes for ${data.updated_count || 0} products.`,
        data: { updated_count: Number(data.updated_count || 0) },
      });
    }

    // Fallback if RPC is not yet migrated
    const { data: missing, error: listErr } = await supabaseAdmin
      .from("products")
      .select("id")
      .or("barcode.is.null,barcode.eq.");
    if (listErr) throw listErr;

    let updatedCount = 0;
    for (const row of missing || []) {
      const code = await nextInternalEan13(supabaseAdmin);
      const { error: updErr } = await supabaseAdmin
        .from("products")
        .update({ barcode: code })
        .eq("id", row.id);
      if (updErr) throw updErr;
      updatedCount += 1;
    }

    return sendSuccess(res, {
      message: `Generated barcodes for ${updatedCount} ${updatedCount === 1 ? "product" : "products"}.`,
      data: { updated_count: updatedCount },
    });
  } catch (error) {
    console.error("Generate barcodes error:", error?.code ? `[${error.code}] ${error.message}` : error?.message);
    return sendError(res, { status: 500, message: "Unable to generate missing barcodes." });
  }
});

// POST: Preview Excel product import (no DB writes)
router.post("/import/preview", authenticate({ roles: ["owner", "admin"] }), async (req, res) => {
  try {
    const { rows, create_missing_categories } = req.body || {};
    const evaluation = await evaluateProductImportRows({
      rows,
      profile: req.profile,
      createMissingCategories: Boolean(create_missing_categories),
    });

    return sendSuccess(res, {
      message: "Import preview ready.",
      data: {
        summary: evaluation.summary,
        rows: evaluation.rows,
      },
    });
  } catch (error) {
    return sendError(res, {
      status: 400,
      message: error instanceof Error ? error.message : "Unable to preview product import.",
    });
  }
});

// POST: Confirm Excel product import (creates/updates products, optional categories, opening stock)
router.post("/import/confirm", authenticate({ roles: ["owner", "admin"] }), async (req, res) => {
  try {
    const { rows, create_missing_categories } = req.body || {};
    const evaluation = await evaluateProductImportRows({
      rows,
      profile: req.profile,
      createMissingCategories: Boolean(create_missing_categories),
    });

    const validRows = evaluation.rows.filter((r) => r.action !== "error");
    if (validRows.length === 0) {
      return sendError(res, {
        status: 400,
        message: "No valid rows to import. Fix the errors and try again.",
      });
    }

    const branchByCode = new Map(
      evaluation.branches.map((b) => [String(b.branch_code).toUpperCase(), b])
    );

    const createdCategories = new Map();
    if (create_missing_categories) {
      for (const row of validRows) {
        if (!row.category_id && row.category) {
          const catKey = row.category.toLowerCase();
          if (!createdCategories.has(catKey)) {
            const { data: newCat, error: catErr } = await supabaseAdmin
              .from("categories")
              .insert({ category_name: row.category, is_active: true })
              .select("id, category_name")
              .single();
            if (catErr) throw catErr;
            createdCategories.set(catKey, newCat.id);
          }
          row.category_id = createdCategories.get(catKey);
        }
      }
    }

    let createdCount = 0;
    let updatedCount = 0;
    let stockAdjustedCount = 0;

    for (const row of validRows) {
      let productId = row.matched_product_id;

      if (row.action === "new") {
        const autoCode =
          row.product_code ||
          `PRD-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
        const finalBarcode = row.barcode || (await nextInternalEan13(supabaseAdmin));

        const { data: inserted, error: insErr } = await supabaseAdmin
          .from("products")
          .insert({
            product_code: autoCode,
            product_name: row.product_name,
            barcode: finalBarcode,
            brand: row.brand || null,
            model: row.model || null,
            category_id: row.category_id,
            selling_price: row.selling_price,
            gst_rate: row.gst_rate,
            price_includes_gst: row.price_includes_gst,
            is_active: true,
          })
          .select("id")
          .single();
        if (insErr) throw insErr;
        productId = inserted.id;
        createdCount += 1;

        const targetBranchId = req.profile.branch_id || evaluation.branches[0]?.id;
        if (targetBranchId) {
          await supabaseAdmin
            .from("branch_stock")
            .upsert(
              {
                branch_id: targetBranchId,
                product_id: productId,
                quantity: 0,
                low_stock_level: row.low_stock_level,
              },
              { onConflict: "branch_id,product_id" }
            );
        }
      } else if (row.action === "update" && productId) {
        const updates = {
          product_name: row.product_name,
          brand: row.brand || null,
          model: row.model || null,
          category_id: row.category_id,
          selling_price: row.selling_price,
          gst_rate: row.gst_rate,
          price_includes_gst: row.price_includes_gst,
        };
        if (row.barcode) updates.barcode = row.barcode;

        const { error: updErr } = await supabaseAdmin
          .from("products")
          .update(updates)
          .eq("id", productId);
        if (updErr) throw updErr;
        updatedCount += 1;
      }

      if (productId) {
        for (const [bCode, qty] of Object.entries(row.opening_stocks || {})) {
          const branch = branchByCode.get(bCode);
          if (!branch || qty <= 0) continue;
          const { error: adjErr } = await supabaseAdmin.rpc("adjust_branch_stock", {
            p_user_id: req.user.id,
            p_branch_id: branch.id,
            p_product_id: productId,
            p_adjustment_type: "add",
            p_quantity: qty,
            p_reason: "Opening stock (import)",
          });
          if (adjErr) throw adjErr;
          stockAdjustedCount += 1;
        }
      }
    }

    await supabaseAdmin.from("audit_logs").insert({
      branch_id: req.profile.branch_id || null,
      user_id: req.user.id,
      action: "products_excel_imported",
      table_name: "products",
      details: {
        created_count: createdCount,
        updated_count: updatedCount,
        categories_created: createdCategories.size,
        stock_adjusted_count: stockAdjustedCount,
        skipped_errors: evaluation.summary.error_count,
      },
    });

    return sendSuccess(res, {
      message: `Imported ${createdCount} new and ${updatedCount} updated products.`,
      data: {
        created_count: createdCount,
        updated_count: updatedCount,
        categories_created: createdCategories.size,
        stock_adjusted_count: stockAdjustedCount,
        skipped_errors: evaluation.summary.error_count,
      },
    });
  } catch (error) {
    console.error("Product import confirm error:", error?.code ? `[${error.code}] ${error.message}` : error?.message);
    return sendError(res, { status: 500, message: "Unable to complete product import." });
  }
});

module.exports = router;
