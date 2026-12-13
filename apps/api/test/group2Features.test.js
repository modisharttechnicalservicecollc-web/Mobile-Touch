const test = require("node:test");
const assert = require("node:assert/strict");
const sharp = require("sharp");

const { computeBusinessReport } = require("../utils/businessReports");
const { detectImageFormat, reencodeProductPhoto } = require("../utils/productPhotos");
const {
  normalizeIdentifier,
  createPasswordResetLimiter,
} = require("../routes/passwordReset");
const { createProductSchema, updateProductSchema } = require("../validation/schemas");

test("computeBusinessReport computes sales, bills, gross profit, and expenses by category", () => {
  const costs = new Map([["b1:p1", 600]]);
  const salesRows = [
    {
      branch_id: "b1",
      status: "completed",
      subtotal: 1000,
      discount_amount: 100,
      grand_total: 900,
      invoice_date: "2026-12-10T19:00:00.000Z", // 2026-12-11 00:30 IST
      sale_items: [{ product_id: "p1", quantity: 1, selling_price: 1000, line_total: 1000 }],
    },
    {
      branch_id: "b1",
      status: "completed",
      subtotal: 500,
      discount_amount: 0,
      grand_total: 500,
      invoice_date: "2026-12-11T08:00:00.000Z",
      sale_items: [{ product_id: "p-unknown", quantity: 1, selling_price: 500, line_total: 500 }],
    },
  ];
  const expenseRows = [
    { amount: 250, expense_categories: { category_name: "Utilities" } },
    { amount: 150, expense_categories: { category_name: "Snacks" } },
    { amount: 100, expense_categories: { category_name: "Utilities" } },
  ];

  const report = computeBusinessReport({
    salesRows,
    expenseRows,
    costByProductBranch: costs,
    timeZone: "Asia/Kolkata",
  });

  assert.equal(report.summary.totalSales, 1400);
  assert.equal(report.summary.totalBills, 2);
  assert.equal(report.summary.grossProfit, 300); // 900 - 600
  assert.equal(report.summary.excludedProfitItemCount, 1);
  assert.equal(report.summary.totalExpenses, 500);
  assert.equal(report.dailySeries.length, 1);
  assert.equal(report.dailySeries[0].date, "2026-12-11");
  assert.equal(report.expensesByCategory[0].category_name, "Utilities");
  assert.equal(report.expensesByCategory[0].amount, 350);
  assert.equal(report.expensesByCategory[0].count, 2);
});

test("productPhotos checks magic bytes and re-encodes valid PNG to <=400px WebP", async () => {
  const fakeText = Buffer.from("not really a jpeg image");
  assert.equal(detectImageFormat(fakeText), null);
  await assert.rejects(() => reencodeProductPhoto(fakeText), /Only JPEG, PNG, or WebP/);

  const pngBuffer = await sharp({
    create: { width: 800, height: 600, channels: 3, background: { r: 30, g: 80, b: 160 } },
  })
    .png()
    .toBuffer();

  assert.equal(detectImageFormat(pngBuffer), "png");
  const webpBuffer = await reencodeProductPhoto(pngBuffer);
  assert.equal(detectImageFormat(webpBuffer), "webp");

  const meta = await sharp(webpBuffer).metadata();
  assert.equal(meta.format, "webp");
  assert.ok((meta.width || 0) <= 400);
  assert.ok((meta.height || 0) <= 400);
});

test("createProductSchema & updateProductSchema validate compatible_models max 300 chars", () => {
  const ok = createProductSchema.safeParse({
    product_code: "COV-01",
    product_name: "Silicone Case",
    compatible_models: "iPhone 14, iPhone 15",
    selling_price: 499,
  });
  assert.equal(ok.success, true);

  const tooLong = updateProductSchema.safeParse({
    compatible_models: "x".repeat(301),
  });
  assert.equal(tooLong.success, false);
});

test("passwordReset normalizes identifiers and rate-limits 3/identifier/hr and 10/IP/hr", () => {
  assert.equal(normalizeIdentifier("  Admin@Shop.COM "), "admin@shop.com");
  assert.equal(normalizeIdentifier("+91 98765 43210"), "9876543210");
  assert.equal(normalizeIdentifier("a".repeat(101)), "");

  const limiter = createPasswordResetLimiter({ maxPerIdentifier: 3, maxPerIp: 10 });
  const run = (ip, identifier) => {
    let status = 200;
    let nextCalled = false;
    const req = { ip, body: { identifier } };
    const res = {
      status(code) {
        status = code;
        return this;
      },
      json() {
        return this;
      },
    };
    limiter(req, res, () => {
      nextCalled = true;
    });
    return { status, nextCalled };
  };

  for (let i = 0; i < 3; i += 1) {
    assert.equal(run("1.1.1.1", "9876543210").nextCalled, true);
  }
  const fourthSameId = run("1.1.1.1", "9876543210");
  assert.equal(fourthSameId.nextCalled, false);
  assert.equal(fourthSameId.status, 429);

  // Different identifiers from same IP hit IP limit at 11th request
  for (let i = 0; i < 6; i += 1) {
    assert.equal(run("2.2.2.2", `987654320${i}`).nextCalled, true);
  }
  for (let i = 0; i < 4; i += 1) {
    assert.equal(run("2.2.2.2", `999999990${i}`).nextCalled, true);
  }
  const eleventhIp = run("2.2.2.2", "9111111111");
  assert.equal(eleventhIp.nextCalled, false);
  assert.equal(eleventhIp.status, 429);
});
