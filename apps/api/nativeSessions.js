const { createNativePool } = require("./nativeDatabase");
const { hashAccessToken, isNativeAccessToken } = require("./localAuthTokens");

let pool;

function getNativePool() {
  if (!pool) pool = createNativePool();
  return pool;
}

async function getNativeSession(token) {
  if (!isNativeAccessToken(token)) return null;

  const result = await getNativePool().query(
    `SELECT u.id, u.email, p.full_name, p.role, p.branch_id, p.is_active
       FROM local_auth_sessions s
       JOIN local_auth_users u ON u.id = s.user_id
       JOIN profiles p ON p.id = u.id
      WHERE s.token_hash = $1
        AND s.revoked_at IS NULL
        AND s.expires_at > now()
        AND p.is_active = true
      LIMIT 1`,
    [hashAccessToken(token)]
  );

  return result.rows[0] || null;
}

module.exports = { getNativePool, getNativeSession };
