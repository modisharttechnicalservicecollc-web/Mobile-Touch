function effectiveLowStockLevel(lowStockLevel) {
  if (lowStockLevel === null || lowStockLevel === undefined || lowStockLevel === "") {
    return 5;
  }
  const parsed = Number(lowStockLevel);
  if (!Number.isFinite(parsed) || parsed <= 0) return 5;
  return parsed;
}

function classifyStockStatus(quantity, lowStockLevel, hasStockRow = true) {
  if (!hasStockRow) return "never_stocked";
  const qty = Number(quantity ?? 0);
  const threshold = effectiveLowStockLevel(lowStockLevel);
  if (qty <= 0) return "out_of_stock";
  if (qty <= threshold) return "low_stock";
  return "in_stock";
}

function formatStockStatusLabel(status) {
  if (status === "never_stocked") return "Not stocked";
  if (status === "out_of_stock") return "Out of stock";
  if (status === "low_stock") return "Low stock";
  return "In stock";
}

module.exports = {
  effectiveLowStockLevel,
  classifyStockStatus,
  formatStockStatusLabel,
};
