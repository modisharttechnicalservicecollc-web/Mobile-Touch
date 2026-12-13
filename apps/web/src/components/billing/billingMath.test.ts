import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateBillBreakdown,
  calculateDiscountAmount,
  calculateGrandTotal,
  calculateGstAmount,
  calculateSubtotal,
  roundMoney,
} from "./billingMath.ts";
import type { CartItem } from "./types.ts";

function item(
  price: number,
  quantity: number,
  gstRate = 18,
  priceIncludesGst = true
): CartItem {
  return {
    product: {
      id: "p1",
      code: "P-1",
      barcode: "",
      name: "Item",
      brand: "",
      model: "",
      category: "",
      price,
      gst_rate: gstRate,
      price_includes_gst: priceIncludesGst,
      stock: 100,
    },
    quantity,
    warranty: false,
    serialNumber: "",
    serialNumbers: [],
  };
}

test("calculateSubtotal sums line totals with 2-decimal rounding", () => {
  const subtotal = calculateSubtotal([item(199.99, 2), item(49.5, 1)]);
  assert.equal(subtotal, 449.48);
});

test("calculateDiscountAmount handles percentage and fixed discounts and caps at subtotal", () => {
  assert.equal(calculateDiscountAmount(1000, false, "percent", 10), 0);
  assert.equal(calculateDiscountAmount(999, true, "percent", 12.5), 124.88);
  assert.equal(calculateDiscountAmount(500, true, "amount", 150), 150);
  assert.equal(calculateDiscountAmount(500, true, "amount", 800), 500);
});

test("calculateGstAmount computes GST on (subtotal - discount) rounded to 2 decimals", () => {
  assert.equal(calculateGstAmount(1000, 100, false, 18), 0);
  assert.equal(calculateGstAmount(1000, 100, true, 18), 162);
  assert.equal(calculateGstAmount(333.33, 0, true, 18), 60);
  assert.equal(roundMoney(10.005), 10.01);
});

test("calculateGrandTotal computes subtotal - discount + gst", () => {
  const subtotal = 1000;
  const discount = calculateDiscountAmount(subtotal, true, "percent", 10);
  const gst = calculateGstAmount(subtotal, discount, true, 18);
  assert.equal(calculateGrandTotal(subtotal, discount, gst), 1062);
});

test("calculateBillBreakdown handles inclusive 118 @18% -> taxable 100, CGST 9, SGST 9, total 118", () => {
  const res = calculateBillBreakdown([item(118, 1, 18, true)], 0, true);
  assert.equal(res.taxableTotal, 100);
  assert.equal(res.gstTotal, 18);
  assert.equal(res.grandTotal, 118);
  assert.equal(res.hasInclusiveItems, true);
  assert.equal(res.lines[0].cgstAmount, 9);
  assert.equal(res.lines[0].sgstAmount, 9);
  assert.equal(res.rateSummary[0].rate, 18);
  assert.equal(res.rateSummary[0].cgstAmount, 9);
  assert.equal(res.rateSummary[0].sgstAmount, 9);
});

test("calculateBillBreakdown handles exclusive 100 @18% -> taxable 100, total 118", () => {
  const res = calculateBillBreakdown([item(100, 1, 18, false)], 0, true);
  assert.equal(res.taxableTotal, 100);
  assert.equal(res.gstTotal, 18);
  assert.equal(res.grandTotal, 118);
  assert.equal(res.hasInclusiveItems, false);
  assert.equal(res.lines[0].cgstAmount, 9);
  assert.equal(res.lines[0].sgstAmount, 9);
});

test("calculateBillBreakdown handles mixed inclusive & exclusive bill with different rates", () => {
  const res = calculateBillBreakdown(
    [item(118, 1, 18, true), item(200, 1, 5, false)],
    0,
    true
  );
  // Line 1: 118 incl @18% -> taxable 100, gst 18, total 118
  // Line 2: 200 excl @5% -> taxable 200, gst 10, total 210
  assert.equal(res.taxableTotal, 300);
  assert.equal(res.gstTotal, 28);
  assert.equal(res.grandTotal, 328);
  assert.equal(res.rateSummary.length, 2);
  assert.equal(res.rateSummary[0].rate, 5);
  assert.equal(res.rateSummary[1].rate, 18);
});

test("calculateBillBreakdown spreads bill-level discount proportionally before GST", () => {
  // 118 incl @18% with 10% bill discount (11.80) -> net 106.20 -> taxable 90.00, gst 16.20
  const res = calculateBillBreakdown([item(118, 1, 18, true)], 11.8, true);
  assert.equal(res.taxableTotal, 90);
  assert.equal(res.gstTotal, 16.2);
  assert.equal(res.grandTotal, 106.2);
});

test("calculateBillBreakdown Non-GST bill keeps listed prices with 0 GST", () => {
  const res = calculateBillBreakdown(
    [item(118, 1, 18, true), item(100, 1, 18, false)],
    0,
    false
  );
  assert.equal(res.gstTotal, 0);
  assert.equal(res.grandTotal, 218);
  assert.equal(res.rateSummary.length, 0);
  assert.equal(res.hasInclusiveItems, false);
});

test("calculateBillBreakdown applies per-line GST mode overrides (inclusive / exclusive / none)", () => {
  const inclLine = item(118, 1, 18, false);
  inclLine.gst_mode_override = "inclusive";
  const noneLine = item(100, 1, 18, false);
  noneLine.gst_mode_override = "none";
  const exclLine = item(100, 1, 18, true);
  exclLine.gst_mode_override = "exclusive";

  const res = calculateBillBreakdown([inclLine, noneLine, exclLine], 0, true);
  // inclLine: 118 incl -> taxable 100, gst 18, total 118
  // noneLine: 100 none -> taxable 100, gst 0, total 100
  // exclLine: 100 excl -> taxable 100, gst 18, total 118
  assert.equal(res.taxableTotal, 300);
  assert.equal(res.gstTotal, 36);
  assert.equal(res.grandTotal, 336);
  assert.equal(res.lines[1].gstAmount, 0);
  assert.equal(res.lines[1].gstRate, 0);
});

test("calculateBillBreakdown overrides 0% product (1199) to 18% +GST and 18% incl.", () => {
  const excl = item(1199, 1, 0, true);
  excl.gst_mode_override = "exclusive";
  excl.gst_rate_override = 18;
  const resExcl = calculateBillBreakdown([excl], 0, true);
  assert.equal(resExcl.taxableTotal, 1199);
  assert.equal(resExcl.gstTotal, 215.82);
  assert.equal(resExcl.grandTotal, 1414.82);

  const incl = item(1199, 1, 0, true);
  incl.gst_mode_override = "inclusive";
  incl.gst_rate_override = 18;
  const resIncl = calculateBillBreakdown([incl], 0, true);
  assert.equal(resIncl.taxableTotal, 1016.1);
  assert.equal(resIncl.gstTotal, 182.9);
  assert.equal(resIncl.grandTotal, 1199);
});
