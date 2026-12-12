require("dotenv").config();
const { createNativePool } = require("./nativeDatabase");

const pool = createNativePool();

pool.on("error", (err) => {
  console.error("Database connection error:", err.message);
});

module.exports = pool;
