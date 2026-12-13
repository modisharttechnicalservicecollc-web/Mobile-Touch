const express = require("express");
const router = express.Router();
const supabaseAdmin = require("../supabase");
const { normalizeMobile, mobileToAuthEmail } = require("../staffAuth");
const { authenticate } = require("../middleware/authMiddleware");
const { validateUuidParam } = require("../middleware/validateUuid");
const { sendSuccess, sendError } = require("../utils/apiResponse");

const GENERIC_RESET_MESSAGE = "If this account exists, the owner has been notified.";
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;

function createPasswordResetLimiter({
  windowMs = ONE_HOUR_MS,
  maxPerIdentifier = 3,
  maxPerIp = 10,
} = {}) {
  const ipHits = new Map();
  const idHits = new Map();

  function checkAndBump(map, key, limit, now) {
    const entry = map.get(key);
    if (!entry || now >= entry.resetAt) {
      map.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    if (entry.count >= limit) return false;
    entry.count += 1;
    return true;
  }

  return function passwordResetRateLimit(req, res, next) {
    const now = Date.now();
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const norm = normalizeIdentifier(req.body?.identifier);

    if (!checkAndBump(ipHits, ip, maxPerIp, now)) {
      return sendError(res, {
        status: 429,
        message: "Too many password reset requests. Please try again later.",
      });
    }

    if (norm && !checkAndBump(idHits, norm, maxPerIdentifier, now)) {
      return sendError(res, {
        status: 429,
        message: "Too many password reset requests for this account. Please try again later.",
      });
    }

    return next();
  };
}

function normalizeIdentifier(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed || trimmed.length > 100) return "";
  if (trimmed.includes("@")) {
    return trimmed.toLowerCase();
  }
  const digitsOnly = trimmed.replace(/\D/g, "");
  if (digitsOnly.length === 12 && digitsOnly.startsWith("91")) {
    return digitsOnly.slice(2);
  }
  if (digitsOnly.length === 10) {
    return digitsOnly;
  }
  return trimmed.toLowerCase();
}

async function autoResolveExpiredResetRequests() {
  const cutoffIso = new Date(Date.now() - SEVEN_DAYS_MS).toISOString();
  await supabaseAdmin
    .from("password_reset_requests")
    .update({ status: "resolved", resolved_at: new Date().toISOString() })
    .eq("status", "pending")
    .lt("requested_at", cutoffIso);
}

router.param("id", validateUuidParam("id"));

const resetRateLimiter = createPasswordResetLimiter();

// Public: Request owner password reset (never leaks account existence)
router.post("/request", resetRateLimiter, async (req, res) => {
  try {
    const raw = String(req.body?.identifier || "").trim();
    if (!raw || raw.length > 100) {
      return sendError(res, {
        status: 400,
        message: "Enter a valid email or mobile number (max 100 characters).",
      });
    }

    const identifier = normalizeIdentifier(raw);
    await autoResolveExpiredResetRequests();

    let matchedProfile = null;
    if (/^\d{10}$/.test(identifier)) {
      const { data } = await supabaseAdmin
        .from("profiles")
        .select("id, branch_id, is_active")
        .eq("mobile_number", identifier)
        .maybeSingle();
      matchedProfile = data || null;
    } else if (identifier.includes("@")) {
      const { data: usersData } = await supabaseAdmin.auth.admin.listUsers({
        page: 1,
        perPage: 200,
      });
      const authUser = (usersData?.users || []).find(
        (u) =>
          String(u.email || "").toLowerCase() === identifier ||
          String(u.email || "").toLowerCase() === mobileToAuthEmail(identifier)
      );
      if (authUser) {
        const { data } = await supabaseAdmin
          .from("profiles")
          .select("id, branch_id, is_active")
          .eq("id", authUser.id)
          .maybeSingle();
        matchedProfile = data || null;
      }
    }

    if (matchedProfile && matchedProfile.is_active !== false) {
      const { data: existingPending } = await supabaseAdmin
        .from("password_reset_requests")
        .select("id")
        .eq("profile_id", matchedProfile.id)
        .eq("status", "pending")
        .maybeSingle();

      if (!existingPending) {
        await supabaseAdmin.from("password_reset_requests").insert({
          identifier,
          profile_id: matchedProfile.id,
          branch_id: matchedProfile.branch_id || null,
          status: "pending",
        });
      }
    }

    return sendSuccess(res, {
      message: GENERIC_RESET_MESSAGE,
      data: { notified: true },
    });
  } catch (error) {
    console.error("Password reset request error:", error?.code ? `[${error.code}] ${error.message}` : error?.message);
    return sendSuccess(res, {
      message: GENERIC_RESET_MESSAGE,
      data: { notified: true },
    });
  }
});

// Owner & Admin: List pending and recently resolved password reset requests
// Admin sees only requests for staff in their own assigned branch.
router.get("/requests", authenticate({ roles: ["owner", "admin"] }), async (req, res) => {
  try {
    await autoResolveExpiredResetRequests();

    let pendingQuery = supabaseAdmin
      .from("password_reset_requests")
      .select("id, identifier, profile_id, branch_id, status, requested_at")
      .eq("status", "pending")
      .order("requested_at", { ascending: false })
      .limit(100);

    let resolvedQuery = supabaseAdmin
      .from("password_reset_requests")
      .select("id, identifier, profile_id, branch_id, status, requested_at, resolved_at, resolved_by")
      .eq("status", "resolved")
      .order("resolved_at", { ascending: false })
      .limit(20);

    if (req.profile.role === "admin") {
      if (!req.profile.branch_id) {
        return sendSuccess(res, {
          message: "Password reset requests loaded.",
          data: { requests: [], resolved_requests: [] },
        });
      }
      pendingQuery = pendingQuery.eq("branch_id", req.profile.branch_id);
      resolvedQuery = resolvedQuery.eq("branch_id", req.profile.branch_id);
    }

    const [{ data: pendingRows, error: pendingErr }, { data: resolvedRows, error: resolvedErr }] =
      await Promise.all([pendingQuery, resolvedQuery]);

    if (pendingErr) throw pendingErr;
    if (resolvedErr) throw resolvedErr;

    const allRows = [...(pendingRows || []), ...(resolvedRows || [])];
    const profileIds = [
      ...new Set(
        allRows.flatMap((r) => [r.profile_id, r.resolved_by]).filter(Boolean)
      ),
    ];
    const branchIds = [...new Set(allRows.map((r) => r.branch_id).filter(Boolean))];

    const [profilesRes, branchesRes] = await Promise.all([
      profileIds.length > 0
        ? supabaseAdmin.from("profiles").select("id, full_name, role").in("id", profileIds)
        : Promise.resolve({ data: [], error: null }),
      branchIds.length > 0
        ? supabaseAdmin.from("branches").select("id, branch_name, branch_code").in("id", branchIds)
        : Promise.resolve({ data: [], error: null }),
    ]);

    const profileMap = new Map((profilesRes.data || []).map((p) => [p.id, p]));
    const branchMap = new Map((branchesRes.data || []).map((b) => [b.id, b]));

    const enrich = (r) => ({
      ...r,
      full_name: r.profile_id ? profileMap.get(r.profile_id)?.full_name || null : null,
      role: r.profile_id ? profileMap.get(r.profile_id)?.role || null : null,
      branch_name: r.branch_id ? branchMap.get(r.branch_id)?.branch_name || null : null,
      resolved_by_name: r.resolved_by ? profileMap.get(r.resolved_by)?.full_name || null : null,
    });

    const filterForRole = (items) =>
      req.profile.role === "admin"
        ? items.filter((item) => item.role === "staff")
        : items;

    return sendSuccess(res, {
      message: "Password reset requests loaded.",
      data: {
        requests: filterForRole((pendingRows || []).map(enrich)),
        resolved_requests: filterForRole((resolvedRows || []).map(enrich)),
      },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to load password reset requests.",
      logLabel: "Password reset list error:",
      error,
    });
  }
});

// Owner & Admin: Reset the user's password directly and resolve the request
router.post("/requests/:id/reset-password", authenticate({ roles: ["owner", "admin"] }), async (req, res) => {
  try {
    const newPassword = String(req.body?.password || "");
    if (newPassword.length < 8 || newPassword.length > 128) {
      return sendError(res, {
        status: 400,
        message: "New password must be between 8 and 128 characters.",
      });
    }

    const { data: existing, error: findErr } = await supabaseAdmin
      .from("password_reset_requests")
      .select("id, identifier, profile_id, branch_id, status")
      .eq("id", req.params.id)
      .maybeSingle();

    if (findErr) throw findErr;
    if (!existing) {
      return sendError(res, { status: 404, message: "Password reset request not found." });
    }
    if (!existing.profile_id) {
      return sendError(res, { status: 400, message: "No user account linked to this request." });
    }

    const { data: targetProfile, error: targetErr } = await supabaseAdmin
      .from("profiles")
      .select("id, full_name, role, branch_id")
      .eq("id", existing.profile_id)
      .maybeSingle();

    if (targetErr) throw targetErr;
    if (!targetProfile) {
      return sendError(res, { status: 404, message: "Target user account not found." });
    }

    if (req.profile.role === "admin") {
      if (
        !req.profile.branch_id ||
        targetProfile.branch_id !== req.profile.branch_id ||
        targetProfile.role !== "staff"
      ) {
        return sendError(res, {
          status: 403,
          message: "Admins can only reset passwords for staff in their assigned branch.",
        });
      }
    }

    const { error: authErr } = await supabaseAdmin.auth.admin.updateUserById(
      targetProfile.id,
      { password: newPassword }
    );
    if (authErr) throw authErr;

    const nowIso = new Date().toISOString();
    const { data: updated, error: updateErr } = await supabaseAdmin
      .from("password_reset_requests")
      .update({
        status: "resolved",
        resolved_at: nowIso,
        resolved_by: req.profile.id,
      })
      .eq("id", existing.id)
      .select()
      .single();

    if (updateErr) throw updateErr;

    await supabaseAdmin.from("audit_logs").insert({
      user_id: req.profile.id,
      branch_id: targetProfile.branch_id || existing.branch_id || req.profile.branch_id || null,
      action: "password_reset_completed",
      table_name: "password_reset_requests",
      record_id: existing.id,
      details: {
        identifier: existing.identifier,
        profile_id: targetProfile.id,
        target_name: targetProfile.full_name,
        target_role: targetProfile.role,
      },
    });

    return sendSuccess(res, {
      message: `Password reset for ${targetProfile.full_name}.`,
      data: { request: updated },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to reset password.",
      logLabel: "Password reset action error:",
      error,
    });
  }
});

// Owner & Admin: Dismiss or resolve a password reset request (logged to audit_logs)
router.post("/requests/:id/resolve", authenticate({ roles: ["owner", "admin"] }), async (req, res) => {
  try {
    const { data: existing, error: findErr } = await supabaseAdmin
      .from("password_reset_requests")
      .select("id, identifier, profile_id, branch_id, status")
      .eq("id", req.params.id)
      .maybeSingle();

    if (findErr) throw findErr;
    if (!existing) {
      return sendError(res, { status: 404, message: "Password reset request not found." });
    }

    if (req.profile.role === "admin") {
      const { data: targetProfile } = existing.profile_id
        ? await supabaseAdmin
            .from("profiles")
            .select("id, role, branch_id")
            .eq("id", existing.profile_id)
            .maybeSingle()
        : { data: null };
      if (
        !req.profile.branch_id ||
        existing.branch_id !== req.profile.branch_id ||
        targetProfile?.role !== "staff"
      ) {
        return sendError(res, {
          status: 403,
          message: "Admins can only manage requests for staff in their assigned branch.",
        });
      }
    }

    const resolution = req.body?.resolution === "dismissed" ? "dismissed" : "resolved";
    const nowIso = new Date().toISOString();
    const { data: updated, error: updateErr } = await supabaseAdmin
      .from("password_reset_requests")
      .update({
        status: "resolved",
        resolved_at: nowIso,
        resolved_by: req.profile.id,
      })
      .eq("id", existing.id)
      .select()
      .single();

    if (updateErr) throw updateErr;

    await supabaseAdmin.from("audit_logs").insert({
      user_id: req.profile.id,
      branch_id: existing.branch_id || req.profile.branch_id || null,
      action:
        resolution === "dismissed"
          ? "password_reset_request_dismissed"
          : "password_reset_request_resolved",
      table_name: "password_reset_requests",
      record_id: existing.id,
      details: {
        identifier: existing.identifier,
        profile_id: existing.profile_id,
        resolution,
      },
    });

    return sendSuccess(res, {
      message:
        resolution === "dismissed"
          ? "Password reset request dismissed."
          : "Password reset request marked as resolved.",
      data: { request: updated },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to resolve password reset request.",
      logLabel: "Password reset resolve error:",
      error,
    });
  }
});

module.exports = {
  router,
  normalizeIdentifier,
  createPasswordResetLimiter,
  GENERIC_RESET_MESSAGE,
};
