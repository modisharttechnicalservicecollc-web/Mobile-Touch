const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createSaleSchema,
  createPurchaseSchema,
  createProductSchema,
  createCategorySchema,
  createCustomerSchema,
  updateCustomerSchema,
  createSupplierSchema,
  createExpenseSchema,
  createStaffSchema,
  updateStaffStatusSchema,
  updateBranchSettingsSchema,
  adjustStockSchema,
  bulkAdjustStockSchema,
  initiateTransferSchema,
} = require("../validation/schemas");
const { createLoginRateLimiter } = require("../middleware/rateLimit");
const { validateUuidParam } = require("../middleware/validateUuid");
const { safeBusinessErrorMessage } = require("../utils/apiResponse");

const VALID_UUID_1 = "11111111-1111-4111-8111-111111111111";
const VALID_UUID_2 = "22222222-2222-4222-8222-222222222222";

test("createSaleSchema preserves all sale and warranty serial fields without stripping", () => {
  const parsed = createSaleSchema.safeParse({
    branch_id: VALID_UUID_1,
    invoice_number: "PENDING",
    customer_id: VALID_UUID_2,
    customer_name: "Ali",
    customer_mobile: "9876543210",
    payment_method: "cash",
    discount_type: "percentage",
    discount_value: 10,
    gst_enabled: true,
    gst_rate: 18,
    items: [
      {
        product_id: VALID_UUID_1,
        quantity: 2,
        warranty_enabled: true,
        serial_number: "SN-1",
        serial_numbers: ["SN-1", "SN-2"],
      },
    ],
  });

  assert.equal(parsed.success, true);
  assert.deepEqual(parsed.data.items[0], {
    product_id: VALID_UUID_1,
    quantity: 2,
    warranty_enabled: true,
    serial_number: "SN-1",
    serial_numbers: ["SN-1", "SN-2"],
  });
});

test("createSaleSchema rejects GST rate outside 0-100 and empty items", () => {
  const badGst = createSaleSchema.safeParse({
    branch_id: VALID_UUID_1,
    invoice_number: "PENDING",
    gst_enabled: true,
    gst_rate: 105,
    items: [{ product_id: VALID_UUID_1, quantity: 1 }],
  });
  assert.equal(badGst.success, false);

  const emptyItems = createSaleSchema.safeParse({
    branch_id: VALID_UUID_1,
    invoice_number: "PENDING",
    items: [],
  });
  assert.equal(emptyItems.success, false);
});

test("createPurchaseSchema, createProductSchema, and updateBranchSettingsSchema preserve all expected fields", () => {
  const purchase = createPurchaseSchema.safeParse({
    branch_id: VALID_UUID_1,
    purchase_number: "PUR-100",
    supplier_id: "other",
    supplier_name: "Local Distributor",
    purchase_date: "2026-12-12",
    notes: "Cash purchase",
    items: [{ product_id: VALID_UUID_2, quantity: 5, purchase_price: 250.5 }],
  });
  assert.equal(purchase.success, true);
  assert.equal(purchase.data.supplier_name, "Local Distributor");
  assert.equal(purchase.data.items[0].purchase_price, 250.5);

  const product = createProductSchema.safeParse({
    product_code: "P-100",
    barcode: "890123",
    product_name: "Fast Charger",
    brand: "Samsung",
    model: "25W",
    category_id: VALID_UUID_1,
    selling_price: 999,
    opening_stock: 10,
    branch_id: VALID_UUID_2,
  });
  assert.equal(product.success, true);
  assert.equal(product.data.opening_stock, 10);

  const settings = updateBranchSettingsSchema.safeParse({
    branch_id: VALID_UUID_1,
    branch_name: "Main Branch",
    social_media: { whatsapp: "9876543210", instagram: "@shop" },
    invoice_settings: { paper_size: "A5", show_logo: true },
  });
  assert.equal(settings.success, true);
  assert.equal(settings.data.social_media.whatsapp, "9876543210");
  assert.equal(settings.data.invoice_settings.paper_size, "A5");
});

test("customers, suppliers, expenses, staff, categories, and inventory schemas preserve all fields", () => {
  const customer = createCustomerSchema.safeParse({
    customer_name: "Amina",
    mobile: "9876543210",
    alternate_mobile: "9123456789",
    address: "MG Road",
  });
  assert.equal(customer.success, true);
  assert.deepEqual(customer.data, {
    customer_name: "Amina",
    mobile: "9876543210",
    alternate_mobile: "9123456789",
    address: "MG Road",
  });

  const customerPatch = updateCustomerSchema.safeParse({
    customer_name: "Amina K",
    mobile: "9876543210",
    alternate_mobile: null,
    address: "New Road",
    is_active: false,
  });
  assert.equal(customerPatch.success, true);
  assert.equal(customerPatch.data.is_active, false);

  const supplier = createSupplierSchema.safeParse({
    supplier_name: "Apex Tech",
    contact_person: "Ravi",
    phone: "9876543210",
    alternate_phone: "9123456780",
    address: "Market",
    gst_number: "27AAAAA0000A1Z5",
  });
  assert.equal(supplier.success, true);
  assert.equal(supplier.data.gst_number, "27AAAAA0000A1Z5");

  const expense = createExpenseSchema.safeParse({
    expense_title: "Electricity Bill",
    amount: 1450.5,
    category_id: VALID_UUID_1,
    branch_id: VALID_UUID_2,
    expense_date: "2026-12-12",
    notes: "November",
  });
  assert.equal(expense.success, true);
  assert.equal(expense.data.amount, 1450.5);

  const staff = createStaffSchema.safeParse({
    full_name: "Zaid Khan",
    role: "staff",
    branch_id: VALID_UUID_1,
    mobile: "9876543210",
    email: "zaid@shop.local",
    password: "password123",
  });
  assert.equal(staff.success, true);
  assert.equal(staff.data.mobile, "9876543210");
  assert.equal(updateStaffStatusSchema.safeParse({ is_active: true }).data.is_active, true);

  const category = createCategorySchema.safeParse({ category_name: "Chargers" });
  assert.equal(category.success, true);
  assert.equal(category.data.category_name, "Chargers");

  const adjust = adjustStockSchema.safeParse({
    branch_id: VALID_UUID_1,
    product_id: VALID_UUID_2,
    adjustment_type: "add",
    quantity: 4,
    reason: "Physical count",
  });
  assert.equal(adjust.success, true);
  assert.equal(adjust.data.reason, "Physical count");

  const bulk = bulkAdjustStockSchema.safeParse({
    branch_id: VALID_UUID_1,
    rows: [{ product_code: "P-1", quantity: 3, reason: "Opening" }],
  });
  assert.equal(bulk.success, true);
  assert.equal(bulk.data.rows[0].product_code, "P-1");

  const transfer = initiateTransferSchema.safeParse({
    from_branch_id: VALID_UUID_1,
    to_branch_id: VALID_UUID_2,
    product_id: VALID_UUID_1,
    quantity: 2,
    notes: "Urgent",
  });
  assert.equal(transfer.success, true);
  assert.equal(transfer.data.notes, "Urgent");
});

test("login rate limiter blocks the 11th attempt per IP and mobile number", () => {
  const limiter = createLoginRateLimiter({
    windowMs: 60_000,
    maxAttempts: 10,
    getIdentifier: (req) => req.body?.mobile || "",
  });

  const makeRes = () => ({
    statusCode: 200,
    headers: {},
    body: null,
    set(k, v) { this.headers[k] = v; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  });

  for (let i = 0; i < 10; i++) {
    let passed = false;
    limiter({ ip: "10.0.0.1", body: { mobile: "9876543210" } }, makeRes(), () => {
      passed = true;
    });
    assert.equal(passed, true);
  }

  // 11th attempt from a DIFFERENT IP but SAME mobile is still blocked
  const blockedRes = makeRes();
  let blockedNext = false;
  limiter({ ip: "10.0.0.2", body: { mobile: "9876543210" } }, blockedRes, () => {
    blockedNext = true;
  });
  assert.equal(blockedNext, false);
  assert.equal(blockedRes.statusCode, 429);
  assert.equal(blockedRes.body.success, false);
});

test("validateUuidParam rejects malformed UUIDs before DB access", () => {
  const middleware = validateUuidParam("saleId");
  const res = {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
  let nextCalled = false;
  middleware({}, res, () => { nextCalled = true; }, "not-a-uuid");
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.success, false);
});

test("safeBusinessErrorMessage hides raw SQL errors", () => {
  assert.equal(
    safeBusinessErrorMessage(new Error("Insufficient stock for product abc"), "Fallback"),
    "Insufficient stock for product abc"
  );
  assert.equal(
    safeBusinessErrorMessage(new Error('column "secret_col" of relation "profiles" does not exist'), "Unable to save."),
    "Unable to save."
  );
});
