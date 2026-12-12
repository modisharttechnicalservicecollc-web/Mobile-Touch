const test = require("node:test");
const assert = require("node:assert/strict");
const { createAccessToken, hashAccessToken } = require("../localAuthTokens");

test("creates unpredictable URL-safe access tokens", () => {
  const first = createAccessToken();
  const second = createAccessToken();
  assert.match(first, /^mt1_[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first, second);
});

test("stores a SHA-256 token digest instead of the bearer token", () => {
  const token = createAccessToken();
  const digest = hashAccessToken(token);
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.notEqual(digest, token);
  assert.equal(hashAccessToken(token), digest);
});
