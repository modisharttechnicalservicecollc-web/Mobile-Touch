const test = require("node:test");
const assert = require("node:assert/strict");
const { getNativeDatabaseUrl } = require("../nativeDatabase");

test("accepts a loopback PostgreSQL URL", () => {
  const url = "postgresql://user:pass@127.0.0.1:5432/mobile_touch";
  assert.equal(getNativeDatabaseUrl({ NATIVE_DATABASE_URL: url }), url);
});

test("accepts IPv6 loopback PostgreSQL URL", () => {
  const url = "postgresql://user:pass@[::1]:5432/mobile_touch";
  assert.equal(getNativeDatabaseUrl({ NATIVE_DATABASE_URL: url }), url);
});

test("rejects a remote database host", () => {
  assert.throws(
    () => getNativeDatabaseUrl({ NATIVE_DATABASE_URL: "postgresql://user:pass@db.example.com:5432/mobile_touch" }),
    /only permits a local PostgreSQL server/
  );
});

test("rejects missing or invalid database URLs", () => {
  assert.throws(() => getNativeDatabaseUrl({}), /NATIVE_DATABASE_URL is required/);
  assert.throws(
    () => getNativeDatabaseUrl({ NATIVE_DATABASE_URL: "not a database URL" }),
    /not a valid PostgreSQL URL/
  );
});

test("requires a database name", () => {
  assert.throws(
    () => getNativeDatabaseUrl({ NATIVE_DATABASE_URL: "postgresql://user:pass@localhost:5432" }),
    /must include a database name/
  );
});
