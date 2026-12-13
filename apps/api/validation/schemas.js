const { z } = require("zod");
const {
  SALE_PAYMENT_METHODS,
  EXPENSE_PAYMENT_METHODS,
} = require("../constants/paymentMethods");

const uuidSchema = z.string().uuid("Invalid identifier format.");

const lowercaseEnum = (values, label) =>
  z.preprocess(
    (val) => (typeof val === "string" ? val.trim().toLowerCase() : val),
    z.enum(values, {
      message: `${label} must be one of: ${values.join(", ")}.`,
    })
  );

const optionalTrimmedString = (maxLength, label) =>
  z.preprocess(
    (val) => (val === undefined || val === null ? "" : String(val).trim()),
    z.string().max(maxLength, `${label} cannot exceed ${maxLength} characters.`)
  );

// Sales
const saleItemSchema = z.object({
  product_id: uuidSchema,
  quantity: z.coerce.number().int("Quantity must be a whole number.").positive("Quantity must be greater than zero."),
  warranty_enabled: z.boolean().optional().default(false),
  serial_number: z.string().nullable().optional(),
  serial_numbers: z.array(z.string()).optional(),
  gst_mode_override: z.enum(["inclusive", "exclusive", "none"]).nullable().optional(),
  gst_rate_override: z.coerce
    .number()
    .refine((v) => [0, 5, 12, 18, 28].includes(v), {
      message: "GST rate override must be 0, 5, 12, 18, or 28.",
    })
    .nullable()
    .optional(),
});

const createSaleSchema = z.object({
  branch_id: uuidSchema.optional(),
  invoice_number: z.string().trim().min(1, "Invoice number is required.").max(100),
  customer_id: uuidSchema.nullable().optional(),
  customer_name: optionalTrimmedString(150, "Customer name").optional(),
  customer_mobile: optionalTrimmedString(20, "Customer mobile").optional(),
  payment_method: lowercaseEnum(SALE_PAYMENT_METHODS, "Payment method").optional().default("cash"),
  discount_type: z.enum(["percentage", "fixed"]).nullable().optional(),
  discount_value: z.coerce.number().min(0, "Discount cannot be negative.").optional().default(0),
  gst_enabled: z.boolean().optional().default(false),
  gst_rate: z.coerce.number().min(0, "GST rate must be between 0 and 100.").max(100, "GST rate must be between 0 and 100.").optional().default(0),
  items: z.array(saleItemSchema).min(1, "At least one bill item is required."),
});

const cancelSaleSchema = z.object({
  reason: z.string().trim().min(1, "Cancellation reason is required.").max(500, "Cancellation reason cannot exceed 500 characters."),
});

// Purchases
const purchaseItemSchema = z.object({
  product_id: uuidSchema,
  quantity: z.coerce.number().int("Quantity must be a whole number.").positive("Purchase quantity must be greater than zero."),
  purchase_price: z.coerce.number().min(0, "Purchase price cannot be negative."),
  is_free: z.boolean().optional().default(false),
});

const createPurchaseSchema = z
  .object({
    branch_id: uuidSchema,
    purchase_number: z.string().trim().min(1, "Purchase number is required.").max(100),
    supplier_id: z.union([uuidSchema, z.literal("other"), z.literal(""), z.null()]).optional(),
    supplier_name: optionalTrimmedString(150, "Supplier name").optional(),
    purchase_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid purchase date (YYYY-MM-DD)."),
    notes: optionalTrimmedString(1000, "Notes").optional(),
    items: z.array(purchaseItemSchema).min(1, "At least one purchase item is required."),
  })
  .superRefine((val, ctx) => {
    let total = 0;
    let allFree = true;
    val.items.forEach((item, idx) => {
      if (!item.is_free) allFree = false;
      const lineTotal = Number(item.quantity || 0) * Number(item.purchase_price || 0);
      total += lineTotal;
      if (Number(item.purchase_price) <= 0 && !item.is_free) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["items", idx, "purchase_price"],
          message: "Purchase price must be greater than ₹0 unless marked as a Free item.",
        });
      }
    });
    if (total <= 0 && !allFree) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["items"],
        message: "Purchase total cannot be ₹0.00 unless every item is marked Free.",
      });
    }
  });

// Products & Categories
const gstRateSchema = z.coerce
  .number()
  .refine((v) => [0, 5, 12, 18, 28].includes(v), {
    message: "GST rate must be 0, 5, 12, 18, or 28.",
  });

const createProductSchema = z.object({
  product_code: z.string().trim().min(1, "Product code is required.").max(100),
  barcode: z.string().trim().max(100).nullable().optional(),
  product_name: z.string().trim().min(1, "Product name is required.").max(200),
  brand: z.string().trim().max(100).nullable().optional(),
  model: z.string().trim().max(100).nullable().optional(),
  compatible_models: z.string().trim().max(300, "Compatible models cannot exceed 300 characters.").nullable().optional(),
  category_id: uuidSchema.nullable().optional(),
  selling_price: z.coerce.number().min(0, "Selling price cannot be negative."),
  gst_rate: gstRateSchema.optional().default(18),
  price_includes_gst: z.boolean().optional().default(true),
  opening_stock: z.coerce.number().int("Opening stock must be a whole number.").min(0, "Opening stock cannot be negative.").optional(),
  low_stock_level: z.coerce.number().int("Low stock level must be a whole number.").min(0, "Low stock level cannot be negative.").optional(),
  branch_id: uuidSchema.nullable().optional(),
});

const updateProductSchema = z.object({
  product_code: z.string().trim().min(1).max(100).optional(),
  barcode: z.string().trim().max(100).nullable().optional(),
  product_name: z.string().trim().min(1).max(200).optional(),
  brand: z.string().trim().max(100).nullable().optional(),
  model: z.string().trim().max(100).nullable().optional(),
  compatible_models: z.string().trim().max(300, "Compatible models cannot exceed 300 characters.").nullable().optional(),
  category_id: uuidSchema.nullable().optional(),
  selling_price: z.coerce.number().min(0).optional(),
  gst_rate: gstRateSchema.optional(),
  price_includes_gst: z.boolean().optional(),
  low_stock_level: z.coerce.number().int("Low stock level must be a whole number.").min(0).optional(),
  branch_id: uuidSchema.nullable().optional(),
  is_active: z.boolean().optional(),
});

const bulkUpdateProductGstSchema = z.object({
  product_ids: z.array(uuidSchema).min(1).max(500).optional(),
  gst_rate: gstRateSchema.optional(),
  price_includes_gst: z.boolean().optional(),
  items: z
    .array(
      z.object({
        product_code: z.string().trim().min(1, "Product code is required.").max(100),
        gst_rate: gstRateSchema,
        price_includes_gst: z.boolean(),
      })
    )
    .min(1)
    .max(500)
    .optional(),
});

const createCategorySchema = z.object({
  category_name: z.string().trim().min(2, "Category name must be at least 2 characters.").max(100),
});

const updateCategorySchema = z.object({
  category_name: z.string().trim().min(2, "Category name must be at least 2 characters.").max(100).optional(),
  is_active: z.boolean().optional(),
});

// Customers
const createCustomerSchema = z.object({
  mobile: z.string().trim().min(10, "Enter a valid 10-digit mobile number.").max(20),
  customer_name: z.string().trim().min(1, "Customer name is required.").max(150, "Customer name cannot exceed 150 characters."),
  alternate_mobile: z.string().trim().max(20).nullable().optional(),
  address: z.string().trim().max(1000, "Address cannot exceed 1000 characters.").nullable().optional(),
});

const updateCustomerSchema = z.object({
  customer_name: z.string().trim().min(1).max(150).optional(),
  mobile: z.string().trim().min(10, "Invalid mobile number.").max(20).optional(),
  alternate_mobile: z.string().trim().max(20).nullable().optional(),
  address: z.string().trim().max(1000).nullable().optional(),
  is_active: z.boolean().optional(),
});

// Suppliers
const createSupplierSchema = z.object({
  supplier_name: z.string().trim().min(2, "Valid supplier name is required.").max(150),
  contact_person: z.string().trim().max(150).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  alternate_phone: z.string().trim().max(20).nullable().optional(),
  address: z.string().trim().max(1000).nullable().optional(),
  gst_number: z.string().trim().max(50).nullable().optional(),
});

const updateSupplierSchema = z.object({
  supplier_name: z.string().trim().min(2, "Valid supplier name is required.").max(150).optional(),
  contact_person: z.string().trim().max(150).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  alternate_phone: z.string().trim().max(20).nullable().optional(),
  address: z.string().trim().max(1000).nullable().optional(),
  gst_number: z.string().trim().max(50).nullable().optional(),
  is_active: z.boolean().optional(),
});

// Expenses
const createExpenseSchema = z.object({
  branch_id: uuidSchema,
  category_id: uuidSchema.nullable().optional(),
  expense_title: z.string().trim().min(2, "Expense title must be 2 to 120 characters.").max(120, "Expense title must be 2 to 120 characters."),
  amount: z.coerce.number().positive("Enter a valid expense amount greater than zero.").max(999999999),
  expense_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid expense date."),
  payment_method: lowercaseEnum(EXPENSE_PAYMENT_METHODS, "Payment method").optional().default("cash"),
  notes: z.string().trim().max(1000, "Notes must be 1000 characters or fewer.").nullable().optional(),
});

// Staff
const createStaffSchema = z.object({
  full_name: z.string().trim().min(2, "Enter a valid full name.").max(100),
  role: z.enum(["admin", "staff"]).optional().default("staff"),
  password: z.string().min(8, "Password must contain at least 8 characters.").max(1024),
  branch_id: uuidSchema,
  email: z.string().trim().optional(),
  mobile: z.string().trim().optional(),
});

const updateStaffSchema = z.object({
  full_name: z.string().trim().min(2, "Enter a valid full name.").max(100).optional(),
  branch_id: uuidSchema.optional(),
});

const updateStaffStatusSchema = z.object({
  is_active: z.boolean({ message: "is_active must be true or false." }),
});

// Settings
const updateProfileSettingsSchema = z.object({
  full_name: z.string().trim().min(2, "Name must be 2 to 100 characters.").max(100, "Name must be 2 to 100 characters."),
});

const updateBranchSettingsSchema = z.object({
  branch_id: uuidSchema.optional(),
  branch_name: z.string().trim().min(2, "Branch name must be 2 to 100 characters.").max(100).optional(),
  address: z.string().trim().max(500).nullable().optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  gst_number: z.string().trim().max(50).nullable().optional(),
  logo_url: z.string().max(1024 * 1024).nullable().optional(),
  social_media: z.record(z.string(), z.any()).optional(),
  invoice_settings: z.record(z.string(), z.any()).optional(),
  monthly_sales_target: z.union([z.coerce.number().min(0).max(999999999), z.literal(""), z.null()]).optional(),
  instagram_url: z.string().trim().max(200).nullable().optional(),
  invoice_shop_name: z.string().trim().max(120, "Shop name on invoice cannot exceed 120 characters.").nullable().optional(),
  gst_registration_type: z.enum(["regular", "composition", "unregistered"]).optional(),
});

// Reset
const resetBusinessDataSchema = z.object({
  confirmation: z.string().trim().min(1, "Confirmation phrase is required."),
});

// Inventory
const adjustStockSchema = z.object({
  branch_id: uuidSchema.optional(),
  product_id: uuidSchema,
  adjustment_type: z.enum(["add", "remove"]),
  quantity: z.coerce.number().int("Quantity must be a whole number.").positive("Quantity must be greater than zero."),
  reason: z.string().trim().min(1, "Adjustment reason is required.").max(500),
});

const bulkAdjustStockSchema = z.object({
  branch_id: uuidSchema,
  rows: z.array(z.object({
    product_code: z.string().optional(),
    barcode: z.string().nullable().optional(),
    branch_code: z.string().optional(),
    quantity: z.coerce.number().int().positive(),
    reason: z.string().optional(),
  }).passthrough()).min(1).max(500),
});

const initiateTransferSchema = z.object({
  from_branch_id: uuidSchema,
  to_branch_id: uuidSchema,
  product_id: uuidSchema,
  quantity: z.coerce.number().int().positive(),
  notes: z.string().trim().max(500).nullable().optional(),
});

const cancelTransferSchema = z.object({
  reason: z.string().trim().min(1, "Cancellation reason is required.").max(500),
});

// End-of-Day Cash Closings
const createCashClosingSchema = z.object({
  branch_id: uuidSchema,
  closing_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid closing date (YYYY-MM-DD)."),
  opening_float: z.coerce.number().min(0, "Opening float cannot be negative."),
  counted_cash: z.coerce.number().min(0, "Counted cash cannot be negative."),
  cash_left_in_drawer: z.coerce.number().min(0, "Cash left in drawer cannot be negative."),
  cash_handed_over: z.coerce.number().min(0, "Cash handed over cannot be negative."),
  notes: z.string().trim().max(1000, "Notes must be 1000 characters or fewer.").nullable().optional(),
});

const updateCashClosingSchema = z.object({
  opening_float: z.coerce.number().min(0, "Opening float cannot be negative."),
  counted_cash: z.coerce.number().min(0, "Counted cash cannot be negative."),
  cash_left_in_drawer: z.coerce.number().min(0, "Cash left in drawer cannot be negative."),
  cash_handed_over: z.coerce.number().min(0, "Cash handed over cannot be negative."),
  notes: z.string().trim().max(1000, "Notes must be 1000 characters or fewer.").nullable().optional(),
});

module.exports = {
  createSaleSchema,
  cancelSaleSchema,
  createPurchaseSchema,
  createProductSchema,
  updateProductSchema,
  bulkUpdateProductGstSchema,
  createCategorySchema,
  updateCategorySchema,
  createCustomerSchema,
  updateCustomerSchema,
  createSupplierSchema,
  updateSupplierSchema,
  createExpenseSchema,
  createStaffSchema,
  updateStaffSchema,
  updateStaffStatusSchema,
  updateProfileSettingsSchema,
  updateBranchSettingsSchema,
  resetBusinessDataSchema,
  adjustStockSchema,
  bulkAdjustStockSchema,
  initiateTransferSchema,
  cancelTransferSchema,
  createCashClosingSchema,
  updateCashClosingSchema,
};
