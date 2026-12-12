const { Pool } = require("pg");

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

function getNativeDatabaseUrl(env = process.env) {
  const value = env.NATIVE_DATABASE_URL;
  if (!value) {
    throw new Error("NATIVE_DATABASE_URL is required for the local database.");
  }

  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("NATIVE_DATABASE_URL is not a valid PostgreSQL URL.");
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!LOOPBACK_HOSTS.has(host)) {
    throw new Error("Mobile Touch native mode only permits a local PostgreSQL server.");
  }

  if (!parsed.pathname || parsed.pathname === "/") {
    throw new Error("NATIVE_DATABASE_URL must include a database name.");
  }

  return value;
}

function createNativePool(env = process.env) {
  return new Pool({
    connectionString: getNativeDatabaseUrl(env),
    ssl: false,
    max: Number(env.NATIVE_DB_POOL_MAX || 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
}

module.exports = { createNativePool, getNativeDatabaseUrl };
