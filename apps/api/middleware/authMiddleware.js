const defaultSupabaseAdmin = require("../supabase");
const { getNativeSession: defaultGetNativeSession } = require("../nativeSessions");
const { isNativeAccessToken } = require("../localAuthTokens");
const { sendError } = require("../utils/apiResponse");

function createAuthMiddleware({
  supabaseAdmin = defaultSupabaseAdmin,
  getNativeSession = defaultGetNativeSession,
} = {}) {
  /**
   * Authenticates either a native "mt1_" session token or a Supabase Bearer JWT,
   * verifies an active profile, enforces allowed roles, and sets req.user & req.profile.
   */
  function authenticate({ roles = ["owner", "admin", "staff"], allowNative = false } = {}) {
    const allowedRoles = Array.isArray(roles) ? roles : [roles];

    return async (req, res, next) => {
      try {
        const authHeader = req.headers.authorization || "";
        if (!authHeader.startsWith("Bearer ")) {
          return sendError(res, {
            status: 401,
            message: "Authentication required.",
          });
        }

        const token = authHeader.slice(7).trim();
        if (!token) {
          return sendError(res, {
            status: 401,
            message: "Authentication required.",
          });
        }

        if (isNativeAccessToken(token)) {
          if (!allowNative) {
            return sendError(res, {
              status: 401,
              message: "Invalid or expired login session.",
            });
          }

          const session = await getNativeSession(token);
          if (!session) {
            return sendError(res, {
              status: 401,
              message: "Invalid or expired login session.",
            });
          }

          if (!session.is_active) {
            return sendError(res, {
              status: 403,
              message: "Account is inactive or profile not found.",
            });
          }

          if (allowedRoles.length > 0 && !allowedRoles.includes(session.role)) {
            return sendError(res, {
              status: 403,
              message: "You are not authorized to perform this action.",
            });
          }

          req.authMode = "native";
          req.user = {
            id: session.id,
            email: session.email || null,
          };
          req.profile = {
            id: session.id,
            full_name: session.full_name,
            role: session.role,
            branch_id: session.branch_id,
            is_active: session.is_active,
          };
          return next();
        }

        const { data: userData, error: userError } = await supabaseAdmin.auth.getUser(token);
        if (userError || !userData?.user) {
          return sendError(res, {
            status: 401,
            message: "Invalid or expired login session.",
          });
        }

        const { data: profile, error: profileError } = await supabaseAdmin
          .from("profiles")
          .select("id, full_name, role, branch_id, is_active")
          .eq("id", userData.user.id)
          .single();

        if (profileError || !profile || !profile.is_active) {
          return sendError(res, {
            status: 403,
            message: "Account is inactive or profile not found.",
          });
        }

        if (allowedRoles.length > 0 && !allowedRoles.includes(profile.role)) {
          return sendError(res, {
            status: 403,
            message: "You are not authorized to perform this action.",
          });
        }

        req.authMode = "supabase";
        req.user = userData.user;
        req.profile = profile;
        return next();
      } catch (error) {
        return sendError(res, {
          status: 500,
          message: "Authentication verification failed.",
          logLabel: "Authentication error:",
          error,
        });
      }
    };
  }

  return {
    authenticate,
    requireOwnerOrAdmin: authenticate({ roles: ["owner", "admin"] }),
  };
}

const defaultAuth = createAuthMiddleware();

module.exports = {
  createAuthMiddleware,
  authenticate: defaultAuth.authenticate,
  requireOwnerOrAdmin: defaultAuth.requireOwnerOrAdmin,
};
