const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
require("dotenv").config();

const { createNativePool } = require("../nativeDatabase");

async function migrate() {
  const pool = createNativePool({
    ...process.env,
    NATIVE_DB_POOL_MAX: "1",
  });
  const client = await pool.connect();
  const migrationsDirectory = path.join(__dirname, "..", "migrations", "native");

  try {
    await client.query("SELECT pg_advisory_lock(hashtext('mobile_touch_native_migrations'))");
    await client.query(`
      CREATE TABLE IF NOT EXISTS native_schema_migrations (
        version text PRIMARY KEY,
        checksum char(64) NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const files = fs.readdirSync(migrationsDirectory)
      .filter((file) => /^\d+_[a-z0-9_-]+\.sql$/i.test(file))
      .sort();

    if (files.length === 0) {
      console.log("No native database migrations are available.");
      return;
    }

    for (const version of files) {
      const filePath = path.join(migrationsDirectory, version);
      const sql = fs.readFileSync(filePath, "utf8");
      const checksum = crypto.createHash("sha256").update(sql).digest("hex");
      const existing = await client.query(
        "SELECT checksum FROM native_schema_migrations WHERE version = $1",
        [version]
      );

      if (existing.rowCount > 0) {
        if (existing.rows[0].checksum.trim() !== checksum) {
          throw new Error(`Applied migration ${version} was changed; refusing to continue.`);
        }
        console.log(`Already applied: ${version}`);
        continue;
      }

      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          "INSERT INTO native_schema_migrations (version, checksum) VALUES ($1, $2)",
          [version, checksum]
        );
        await client.query("COMMIT");
        console.log(`Applied: ${version}`);
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    }
  } finally {
    try {
      await client.query("SELECT pg_advisory_unlock(hashtext('mobile_touch_native_migrations'))");
    } finally {
      client.release();
      await pool.end();
    }
  }
}

migrate().catch((error) => {
  console.error(`Native database migration stopped: ${error.message}`);
  process.exitCode = 1;
});
