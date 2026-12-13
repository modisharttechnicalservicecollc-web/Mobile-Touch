export const BUSINESS_TIMEZONE =
  (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env
    ?.VITE_BUSINESS_TIMEZONE || "Asia/Kolkata";

export function formatBusinessDateTime(
  value: string | number | Date | null | undefined
): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-IN", { timeZone: BUSINESS_TIMEZONE });
}

export function formatBusinessDate(
  value: string | number | Date | null | undefined
): string {
  if (!value) return "—";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", {
      timeZone: "UTC",
    });
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-IN", { timeZone: BUSINESS_TIMEZONE });
}

export function formatBusinessLongDate(
  value: string | number | Date | null | undefined
): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: BUSINESS_TIMEZONE,
  });
}

export function todayInBusinessTimeZone(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: BUSINESS_TIMEZONE });
}
