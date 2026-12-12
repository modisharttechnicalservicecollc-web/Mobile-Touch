function getBusinessTimeZone() {
  return process.env.BUSINESS_TIMEZONE || "Asia/Kolkata";
}

function formatDateInTimeZone(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;
  return `${year}-${month}-${day}`;
}

function getTimeZoneOffsetMs(utcDate, timeZone) {
  const tzString = utcDate.toLocaleString("en-US", { timeZone });
  const utcString = utcDate.toLocaleString("en-US", { timeZone: "UTC" });
  return new Date(tzString).getTime() - new Date(utcString).getTime();
}

function zonedMidnightToUtcIso(dateStr, timeZone) {
  const [year, month, day] = dateStr.split("-").map(Number);
  const approxUtc = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
  const offsetMs = getTimeZoneOffsetMs(approxUtc, timeZone);
  return new Date(approxUtc.getTime() - offsetMs).toISOString();
}

function nextCalendarDate(dateStr) {
  const [year, month, day] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day));
  dt.setUTCDate(dt.getUTCDate() + 1);
  return dt.toISOString().slice(0, 10);
}

/**
 * Returns { date, fromIso, toIso } for the given YYYY-MM-DD (or current business date)
 * in the configured BUSINESS_TIMEZONE (default Asia/Kolkata).
 */
function getBusinessDayBounds(dateInput, timeZone = getBusinessTimeZone()) {
  const dateStr =
    typeof dateInput === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)
      ? dateInput
      : formatDateInTimeZone(dateInput instanceof Date ? dateInput : new Date(), timeZone);

  const fromIso = zonedMidnightToUtcIso(dateStr, timeZone);
  const toIso = zonedMidnightToUtcIso(nextCalendarDate(dateStr), timeZone);
  return { date: dateStr, fromIso, toIso };
}

module.exports = {
  getBusinessTimeZone,
  formatDateInTimeZone,
  getBusinessDayBounds,
  nextCalendarDate,
};
