const crypto = require("node:crypto");

function hashAccessToken(token) {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

function createAccessToken() {
  return `mt1_${crypto.randomBytes(32).toString("base64url")}`;
}

function isNativeAccessToken(token) {
  return typeof token === "string" && /^mt1_[A-Za-z0-9_-]{43}$/.test(token);
}

module.exports = { createAccessToken, hashAccessToken, isNativeAccessToken };
