const test = require("node:test");
const assert = require("node:assert/strict");
const { computeGrossProfit } = require("../utils/dashboardMetrics");
const { computeBusinessReport } = require("../utils/businessReports");
const {
  createProductSchema,
  updateProductSchema,
  bulkUpdateProductGstSchema,
} = require("../validation/schemas");

test("computeGrossProfit uses taxable_amount (excluding GST) when saved on sale_items and leaves old sales unchanged", () => {
  const costMap = new Map([["b1:p1", 80]]);

  // New inclusive sale: ₹118 @ 18% GST -> taxable_amount = 100.00, gst = 18.00, line_total = 118.00
  const newSaleResult = computeGrossProfit(
    [
      {
        branch_id: "b1",
        status: "completed",
        subtotal: 118,
        discount_amount: 0,
        sale_items: [
          {
            product_id: "p1",
            quantity: 1,
            selling_price: 118,
            taxable_amount: 100,
            gst_amount: 18,
            line_total: 118,
          },
        ],
      },
    ],
    costMap
  );
  // Profit = taxable 100 - cost 80 = 20 (NOT 118 - 80 = 38)
  assert.equal(newSaleResult.profit, 20);

  // Old legacy sale (taxable_amount is null) keeps existing behavior
  const legacySaleResult = computeGrossProfit(
    [
      {
        branch_id: "b1",
        status: "completed",
        subtotal: 100,
        discount_amount: 0,
        sale_items: [
          {
            product_id: "p1",
            quantity: 1,
            selling_price: 100,
            taxable_amount: null,
            line_total: 100,
          },
        ],
      },
    ],
    costMap
  );
  assert.equal(legacySaleResult.profit, 20);
});

test("computeBusinessReport summarizes GST collected by rate with CGST/SGST and uses taxable_amount for profit", () => {
  const costMap = new Map([
    ["b1:p1", 80],
    ["b1:p2", 150],
  ]);
  const report = computeBusinessReport({
    salesRows: [
      {
        id: "s1",
        branch_id: "b1",
        status: "completed",
        invoice_date: "2026-12-13T10:00:00+05:30",
        subtotal: 318,
        discount_amount: 0,
        gst_enabled: true,
        gst_amount: 28,
        grand_total: 328,
        sale_items: [
          {
            product_id: "p1",
            quantity: 1,
            selling_price: 118,
            gst_rate: 18,
            taxable_amount: 100,
            gst_amount: 18,
            line_total: 118,
            products: { product_name: "Case", product_code: "C1", brand: "X" },
          },
          {
            product_id: "p2",
            quantity: 1,
            selling_price: 200,
            gst_rate: 5,
            taxable_amount: 200,
            gst_amount: 10,
            line_total: 210,
            products: { product_name: "Cable", product_code: "C2", brand: "X" },
          },
        ],
      },
    ],
    expenseRows: [],
    costByProductBranch: costMap,
  });

  // Profit: (100 - 80) + (200 - 150) = 70
  assert.equal(report.summary.grossProfit, 70);
  assert.equal(report.gstSummary.totalGstCollected, 28);
  assert.equal(report.gstSummary.byRate.length, 2);
  assert.deepEqual(report.gstSummary.byRate[0], {
    rate: 5,
    taxableAmount: 200,
    cgstAmount: 5,
    sgstAmount: 5,
    gstAmount: 10,
  });
  assert.deepEqual(report.gstSummary.byRate[1], {
    rate: 18,
    taxableAmount: 100,
    cgstAmount: 9,
    sgstAmount: 9,
    gstAmount: 18,
  });
});

test("Product and bulk GST schemas validate allowed GST rates (0, 5, 12, 18, 28) and price_includes_gst", () => {
  const validCreate = createProductSchema.parse({
    product_code: "P-10",
    product_name: "Tempered Glass",
    selling_price: 199,
    gst_rate: 12,
    price_includes_gst: false,
  });
  assert.equal(validCreate.gst_rate, 12);
  assert.equal(validCreate.price_includes_gst, false);

  const defaultCreate = createProductSchema.parse({
    product_code: "P-11",
    product_name: "Back Cover",
    selling_price: 299,
  });
  assert.equal(defaultCreate.gst_rate, 18);
  assert.equal(defaultCreate.price_includes_gst, true);

  assert.throws(() =>
    updateProductSchema.parse({ gst_rate: 15 })
  );

  const validBulk = bulkUpdateProductGstSchema.parse({
    items: [{ product_code: "P-10", gst_rate: 28, price_includes_gst: true }],
  });
  assert.equal(validBulk.items.length, 1);
});
