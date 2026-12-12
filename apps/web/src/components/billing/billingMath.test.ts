import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateDiscountAmount,
  calculateGrandTotal,
  calculateGstAmount,
  calculateSubtotal,
  roundMoney,
} from "./billingMath.ts";
import type { CartItem } from "./types.ts";

function item(price: number, quantity: number): CartItem {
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
