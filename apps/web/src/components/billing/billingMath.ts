import type { CartItem } from "./types";

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculateSubtotal(cart: CartItem[]): number {
  return roundMoney(
    cart.reduce((sum, item) => sum + item.product.price * item.quantity, 0)
  );
}

export function calculateDiscountAmount(
  subtotal: number,
  discountApplied: boolean,
  discountMode: "percent" | "amount",
  enteredDiscount: number
): number {
  if (!discountApplied || subtotal <= 0 || !Number.isFinite(enteredDiscount) || enteredDiscount <= 0) {
    return 0;
  }

  if (discountMode === "percent") {
    return roundMoney(Math.min((subtotal * enteredDiscount) / 100, subtotal));
  }

  return roundMoney(Math.min(enteredDiscount, subtotal));
}

export function calculateGstAmount(
  subtotal: number,
  discountAmount: number,
  gstEnabled: boolean,
  gstRate: number
): number {
  if (!gstEnabled || !Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) {
    return 0;
  }

  const taxableAmount = Math.max(subtotal - discountAmount, 0);
  return roundMoney((taxableAmount * gstRate) / 100);
}

export function calculateGrandTotal(
  subtotal: number,
  discountAmount: number,
  gstAmount: number
): number {
  const taxableAmount = Math.max(subtotal - discountAmount, 0);
  return roundMoney(taxableAmount + gstAmount);
}
