const test = require("node:test");
const assert = require("node:assert/strict");
const { getBusinessDayBounds } = require("../utils/businessTime");

test("getBusinessDayBounds treats 00:30 IST as the new business day even though UTC is previous day", () => {
  // 2026-12-12 00:30:00 IST (+05:30) == 2026-12-11 19:00:00.000Z
  const billAt0030Ist = new Date("2026-12-11T19:00:00.000Z");

  const bounds = getBusinessDayBounds(billAt0030Ist, "Asia/Kolkata");
  assert.equal(bounds.date, "2026-12-12");
  assert.equal(bounds.fromIso, "2026-12-11T18:30:00.000Z");
  assert.equal(bounds.toIso, "2026-12-12T18:30:00.000Z");

  const billMs = billAt0030Ist.getTime();
  assert.ok(billMs >= Date.parse(bounds.fromIso) && billMs < Date.parse(bounds.toIso));
});
