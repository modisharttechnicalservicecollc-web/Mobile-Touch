const express = require("express");
const router = express.Router();
const { createAccessToken, hashAccessToken } = require("../localAuthTokens");
const { getNativePool, getNativeSession } = require("../nativeSessions");
const { createLoginRateLimiter } = require("../middleware/rateLimit");

const SESSION_HOURS = 12;

const nativeLoginRateLimiter = createLoginRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxAttempts: 10,
  getIdentifier: (req) => {
    const raw = typeof req.body?.identifier === "string" ? req.body.identifier.trim() : "";
    return raw.includes("@") ? raw.toLowerCase() : raw.replace(/\D/g, "");
  },
});

function bearerToken(req) {
  const header = req.headers.authorization || "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}

async function getSession(req) {
  return getNativeSession(bearerToken(req));
}

router.post("/login", nativeLoginRateLimiter, async (req, res) => {
  try {
    const identifier = typeof req.body?.identifier === "string"
      ? req.body.identifier.trim()
      : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";

    if (!identifier || !password || identifier.length > 254 || password.length > 1024) {
      return res.status(400).json({ success: false, message: "Enter your login ID and password." });
    }

    const isEmail = identifier.includes("@");
    const email = isEmail ? identifier.toLowerCase() : null;
    const mobile = isEmail ? null : identifier.replace(/\D/g, "");
    if (!isEmail && !/^[6-9]\d{9}$/.test(mobile)) {
      return res.status(401).json({ success: false, message: "Login ID or password is incorrect." });
    }

    const accountResult = await getNativePool().query(
      `SELECT u.id, u.email, u.password_hash, p.full_name, p.role, p.branch_id, p.is_active
         FROM local_auth_users u
         JOIN profiles p ON p.id = u.id
        WHERE p.is_active = true
          AND (($1::text IS NOT NULL AND u.email = $1)
            OR ($2::text IS NOT NULL AND regexp_replace(p.mobile_number, '[^0-9]', '', 'g') = $2))
        LIMIT 1`,
      [email, mobile]
    );

    const account = accountResult.rows[0];
    if (!account) {
      return res.status(401).json({ success: false, message: "Login ID or password is incorrect." });
    }

    const verification = await getNativePool().query(
      "SELECT password_hash = public.crypt($1, password_hash) AS valid FROM local_auth_users WHERE id = $2",
      [password, account.id]
    );
    if (!verification.rows[0]?.valid) {
      return res.status(401).json({ success: false, message: "Login ID or password is incorrect." });
    }

    const token = createAccessToken();
    const expiresAt = new Date(Date.now() + SESSION_HOURS * 60 * 60 * 1000);
    const client = await getNativePool().connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "INSERT INTO local_auth_sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)",
        [hashAccessToken(token), account.id, expiresAt]
      );
      await client.query("UPDATE local_auth_users SET last_sign_in_at = now() WHERE id = $1", [account.id]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    return res.status(200).json({
      success: true,
      access_token: token,
      token_type: "Bearer",
      expires_at: expiresAt.toISOString(),
      user: { id: account.id, email: account.email },
      profile: {
        full_name: account.full_name,
        role: account.role,
        branch_id: account.branch_id,
        is_active: account.is_active,
      },
    });
  } catch (error) {
    console.error("Native login error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to sign in right now." });
  }
});

router.get("/session", async (req, res) => {
  try {
    const session = await getSession(req);
    if (!session) {
      return res.status(401).json({ success: false, message: "Session is invalid or expired." });
    }

    return res.json({
      success: true,
      user: { id: session.id, email: session.email },
      profile: {
        full_name: session.full_name,
        role: session.role,
        branch_id: session.branch_id,
        is_active: session.is_active,
      },
    });
  } catch (error) {
    console.error("Native session check error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to verify the session." });
  }
});

router.delete("/session", async (req, res) => {
  try {
    const token = bearerToken(req);
    if (token) {
      await getNativePool().query(
        "UPDATE local_auth_sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL",
        [hashAccessToken(token)]
      );
    }
    return res.json({ success: true });
  } catch (error) {
    console.error("Native logout error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to sign out right now." });
  }
});

router.post("/password", async (req, res) => {
  let client;
  try {
    const session = await getSession(req);
    if (!session) {
      return res.status(401).json({ success: false, message: "Session is invalid or expired." });
    }

    const currentPassword = typeof req.body?.current_password === "string" ? req.body.current_password : "";
    const newPassword = typeof req.body?.new_password === "string" ? req.body.new_password : "";
    if (newPassword.length < 8 || newPassword.length > 1024) {
      return res.status(400).json({ success: false, message: "New password must be at least 8 characters." });
    }

    client = await getNativePool().connect();
    await client.query("BEGIN");
    const result = await client.query(
      `UPDATE local_auth_users
          SET password_hash = public.crypt($1, public.gen_salt('bf', 12))
        WHERE id = $2
          AND password_hash = public.crypt($3, password_hash)`,
      [newPassword, session.id, currentPassword]
    );
    if (result.rowCount !== 1) {
      await client.query("ROLLBACK");
      return res.status(400).json({ success: false, message: "Current password is incorrect." });
    }

    await client.query(
      "UPDATE local_auth_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
      [session.id]
    );
    await client.query("COMMIT");
    return res.json({ success: true, message: "Password updated. Sign in again on your devices." });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    console.error("Native password update error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to update password right now." });
  } finally {
    client?.release();
  }
});

module.exports = router;
