const SALE_PAYMENT_METHODS = ["cash", "upi", "card", "other"];
const EXPENSE_PAYMENT_METHODS = ["cash", "upi", "card", "bank", "other"];

const PAYMENT_METHOD_LABELS = {
  cash: "Cash",
  upi: "UPI",
  card: "Card",
  bank: "Bank",
  other: "Other",
};

function formatPaymentMethod(value) {
  if (!value) return "-";
  const normalized = String(value).trim().toLowerCase();
  return PAYMENT_METHOD_LABELS[normalized] || value;
}

module.exports = {
  SALE_PAYMENT_METHODS,
  EXPENSE_PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  formatPaymentMethod,
};
