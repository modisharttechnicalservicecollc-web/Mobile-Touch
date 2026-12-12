export const SALE_PAYMENT_METHODS = ["cash", "upi", "card", "other"] as const;
export type SalePaymentMethod = (typeof SALE_PAYMENT_METHODS)[number];

export const EXPENSE_PAYMENT_METHODS = [
  "cash",
  "upi",
  "card",
  "bank",
  "other",
] as const;
export type ExpensePaymentMethod = (typeof EXPENSE_PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: "Cash",
  upi: "UPI",
  card: "Card",
  bank: "Bank",
  other: "Other",
};

export function formatPaymentMethod(value: string | null | undefined): string {
  if (!value) return "-";
  const normalized = value.trim().toLowerCase();
  return PAYMENT_METHOD_LABELS[normalized] || value;
}
