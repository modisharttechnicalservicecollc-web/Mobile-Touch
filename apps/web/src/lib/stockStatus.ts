export type StockStatusKey = "out_of_stock" | "low_stock" | "in_stock";

export function effectiveLowStockLevel(lowStockLevel: number | string | null | undefined): number {
  if (lowStockLevel === null || lowStockLevel === undefined || lowStockLevel === "") {
    return 5;
  }
  const parsed = Number(lowStockLevel);
  if (!Number.isFinite(parsed) || parsed <= 0) return 5;
  return parsed;
}

export function classifyStockStatus(
  quantity: number | string | null | undefined,
  lowStockLevel: number | string | null | undefined
): StockStatusKey {
  const qty = Number(quantity ?? 0);
  const threshold = effectiveLowStockLevel(lowStockLevel);
  if (qty <= 0) return "out_of_stock";
  if (qty <= threshold) return "low_stock";
  return "in_stock";
}
