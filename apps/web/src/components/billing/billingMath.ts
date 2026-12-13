import type { CartItem, GstRateSummaryRow } from "./types";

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

export type CalculatedLineTax = {
  grossLine: number;
  discountShare: number;
  gstRate: number;
  priceIncludesGst: boolean;
  taxableAmount: number;
  gstAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  lineTotal: number;
};

export type BillCalculationResult = {
  subtotal: number;
  discountAmount: number;
  taxableTotal: number;
  gstTotal: number;
  grandTotal: number;
  hasInclusiveItems: boolean;
  lines: CalculatedLineTax[];
  rateSummary: GstRateSummaryRow[];
};

export function groupGstSummaryRows(
  items: Array<{ gstRate: number; taxableAmount: number; gstAmount: number }>
): GstRateSummaryRow[] {
  const byRate = new Map<number, { taxable: number; gst: number }>();
  for (const item of items) {
    const rate = roundMoney(Number(item.gstRate || 0));
    const entry = byRate.get(rate) || { taxable: 0, gst: 0 };
    entry.taxable = roundMoney(entry.taxable + Number(item.taxableAmount || 0));
    entry.gst = roundMoney(entry.gst + Number(item.gstAmount || 0));
    byRate.set(rate, entry);
  }
  return Array.from(byRate.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([rate, totals]) => {
      const cgstAmount = roundMoney(totals.gst / 2);
      const sgstAmount = roundMoney(totals.gst - cgstAmount);
      return {
        rate,
        taxableAmount: totals.taxable,
        cgstRate: roundMoney(rate / 2),
        cgstAmount,
        sgstRate: roundMoney(rate / 2),
        sgstAmount,
        totalGst: roundMoney(cgstAmount + sgstAmount),
      };
    });
}

export function calculateBillBreakdown(
  cart: CartItem[],
  discountAmount: number,
  gstEnabled: boolean
): BillCalculationResult {
  const subtotal = calculateSubtotal(cart);
  const clampedDiscount = roundMoney(Math.min(Math.max(0, discountAmount), subtotal));
  let allocatedDiscount = 0;
  const lines: CalculatedLineTax[] = [];

  for (let i = 0; i < cart.length; i += 1) {
    const item = cart[i];
    const grossLine = roundMoney(Number(item.product.price || 0) * item.quantity);
    const discountShare =
      i === cart.length - 1
        ? roundMoney(clampedDiscount - allocatedDiscount)
        : subtotal > 0
          ? roundMoney((clampedDiscount * grossLine) / subtotal)
          : 0;
    allocatedDiscount = roundMoney(allocatedDiscount + discountShare);
    const netAmount = roundMoney(Math.max(0, grossLine - discountShare));

    const prodRate = Number(
      item.gst_rate_override ?? item.gst_rate ?? item.product.gst_rate ?? 18
    );
    let priceIncludesGst =
      item.price_includes_gst ?? item.product.price_includes_gst ?? true;

    let effRate = 0;
    let taxableAmount = netAmount;
    let gstAmount = 0;
    let lineTotal = netAmount;

    if (gstEnabled) {
      effRate = Number.isFinite(prodRate) ? prodRate : 18;
      if (item.gst_mode_override === "inclusive") {
        priceIncludesGst = true;
      } else if (item.gst_mode_override === "exclusive") {
        priceIncludesGst = false;
      } else if (item.gst_mode_override === "none") {
        effRate = 0;
        priceIncludesGst = false;
      }

      if (effRate === 0) {
        taxableAmount = netAmount;
        gstAmount = 0;
        lineTotal = netAmount;
      } else if (priceIncludesGst) {
        lineTotal = netAmount;
        taxableAmount = roundMoney(lineTotal / (1 + effRate / 100));
        gstAmount = roundMoney(lineTotal - taxableAmount);
      } else {
        taxableAmount = netAmount;
        gstAmount = roundMoney((taxableAmount * effRate) / 100);
        lineTotal = roundMoney(taxableAmount + gstAmount);
      }
    }

    const cgstAmount = roundMoney(gstAmount / 2);
    const sgstAmount = roundMoney(gstAmount - cgstAmount);
    lines.push({
      grossLine,
      discountShare,
      gstRate: effRate,
      priceIncludesGst,
      taxableAmount,
      gstAmount,
      cgstAmount,
      sgstAmount,
      lineTotal,
    });
  }

  const taxableTotal = roundMoney(lines.reduce((s, l) => s + l.taxableAmount, 0));
  const gstTotal = roundMoney(lines.reduce((s, l) => s + l.gstAmount, 0));
  const grandTotal = roundMoney(lines.reduce((s, l) => s + l.lineTotal, 0));
  const hasInclusiveItems = gstEnabled && lines.some((l) => l.priceIncludesGst);
  const rateSummary = gstEnabled
    ? groupGstSummaryRows(lines.filter((l) => l.gstRate > 0 || l.gstAmount > 0))
    : [];

  return {
    subtotal,
    discountAmount: clampedDiscount,
    taxableTotal,
    gstTotal,
    grandTotal,
    hasInclusiveItems,
    lines,
    rateSummary,
  };
}
