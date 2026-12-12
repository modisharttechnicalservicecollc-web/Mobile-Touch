/**
 * Creates an in-memory fixed-window rate limiter keyed by client IP and
 * normalized login identifier (e.g., mobile number or email).
 */
// Note: this limiter is in-memory (resets on restart) and needs app.set('trust proxy', 1) if behind a proxy/VPN gateway that changes client IP.
function createLoginRateLimiter({
  windowMs = 15 * 60 * 1000,
  maxAttempts = 10,
  getIdentifier = () => "",
} = {}) {
  const buckets = new Map();

  function pruneExpired(now) {
    for (const [key, entry] of buckets.entries()) {
      if (entry.resetAt <= now) {
        buckets.delete(key);
      }
    }
  }

  function recordAttempt(key, now) {
    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      const entry = { count: 1, resetAt: now + windowMs };
      buckets.set(key, entry);
      return entry;
    }
    existing.count += 1;
    return existing;
  }

  function middleware(req, res, next) {
    const now = Date.now();
    if (buckets.size > 1000) {
      pruneExpired(now);
    }

    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const rawIdentifier = getIdentifier(req);
    const identifier = typeof rawIdentifier === "string"
      ? rawIdentifier.trim().toLowerCase()
      : "";

    const keys = [`ip:${ip}`];
    if (identifier) {
      keys.push(`id:${identifier}`);
    }

    for (const key of keys) {
      const entry = buckets.get(key);
      if (entry && entry.resetAt > now && entry.count >= maxAttempts) {
        const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
        res.set("Retry-After", String(retryAfterSeconds));
        return res.status(429).json({
          success: false,
          message: "Too many login attempts. Please try again later.",
        });
      }
    }

    for (const key of keys) {
      recordAttempt(key, now);
    }

    return next();
  }

  middleware.reset = () => buckets.clear();

  return middleware;
}

module.exports = {
  createLoginRateLimiter,
};
