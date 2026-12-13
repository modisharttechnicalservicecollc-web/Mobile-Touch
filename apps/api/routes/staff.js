const express = require("express");
const router = express.Router();

const supabaseAdmin = require("../supabase");
const createStaffAuthClient = require("../supabaseAuth");
const { normalizeMobile, mobileToAuthEmail } = require("../staffAuth");
const { authenticate } = require("../middleware/authMiddleware");
const { createLoginRateLimiter } = require("../middleware/rateLimit");
const { validateUuidParam } = require("../middleware/validateUuid");
const { validateBody } = require("../middleware/validateBody");
const {
  createStaffSchema,
  updateStaffSchema,
  updateStaffStatusSchema,
} = require("../validation/schemas");
const { sendSuccess, sendError, safeBusinessErrorMessage } = require("../utils/apiResponse");

router.param("userId", validateUuidParam("userId"));

const staffLoginRateLimiter = createLoginRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxAttempts: 10,
  getIdentifier: (req) => normalizeMobile(req.body?.mobile) || "",
});

async function validateBranch(branchId) {
  const { data, error } = await supabaseAdmin
    .from("branches")
    .select("id, branch_name")
    .eq("id", branchId)
    .eq("is_active", true)
    .maybeSingle();

  if (error) throw error;
  return data;
}

// STAFF LOGIN — Mobile number and password
router.post("/login", staffLoginRateLimiter, async (req, res) => {
  try {
    const mobile = normalizeMobile(req.body?.mobile);
    const password = String(req.body?.password || "");

    if (!mobile || !password) {
      return sendError(res, {
        status: 400,
        message: "Mobile number and password are required.",
      });
    }

    const email = mobileToAuthEmail(mobile);
    const staffAuth = createStaffAuthClient();

    const { data, error } = await staffAuth.auth.signInWithPassword({
      email,
      password,
    });

    if (error || !data.user) {
      return sendError(res, {
        status: 401,
        message: "Invalid mobile number or password.",
      });
    }

    const { data: profile, error: profileError } = await supabaseAdmin
      .from("profiles")
      .select("id, full_name, role, branch_id, is_active")
      .eq("id", data.user.id)
      .single();

    if (
      profileError ||
      !profile ||
      !profile.is_active ||
      profile.role !== "staff"
    ) {
      await staffAuth.auth.signOut();

      return sendError(res, {
        status: 403,
        message: "Active Staff account required.",
      });
    }

    return sendSuccess(res, {
      message: "Signed in successfully.",
      data: {
        session: data.session,
        user: data.user,
        profile,
      },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to login.",
      logLabel: "Staff login error:",
      error,
    });
  }
});

// GET — List Admin and Staff accounts (Owner only)
router.get("/", authenticate({ roles: ["owner"] }), async (req, res) => {
  try {
    const includeInactive = req.query.include_inactive === "true";

    let query = supabaseAdmin
      .from("profiles")
      .select("id, full_name, role, branch_id, mobile_number, is_active")
      .in("role", ["admin", "staff"])
      .order("full_name");

    if (!includeInactive) {
      query = query.eq("is_active", true);
    }

    const { data: profiles, error } = await query;
    if (error) throw error;

    const { data: branches, error: branchError } = await supabaseAdmin
      .from("branches")
      .select("id, branch_name, branch_code");
    if (branchError) throw branchError;

    const users = await Promise.all(
      (profiles || []).map(async (profile) => {
        const { data } = await supabaseAdmin.auth.admin.getUserById(profile.id);
        return {
          ...profile,
          email: data?.user?.email || null,
          last_sign_in_at: data?.user?.last_sign_in_at || null,
          branch_name:
            branches?.find((branch) => branch.id === profile.branch_id)?.branch_name || null,
        };
      })
    );

    return sendSuccess(res, {
      message: "User accounts loaded.",
      data: {
        users,
        branches: branches || [],
      },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to load user accounts.",
      logLabel: "Staff GET error:",
      error,
    });
  }
});

// POST — Create Admin or Staff (Owner only)
router.post(
  "/",
  authenticate({ roles: ["owner"] }),
  validateBody(createStaffSchema),
  async (req, res) => {
    let createdAuthUserId = null;

    try {
      const { full_name: fullName, role, password, branch_id: branchId } = req.validatedBody;

      const branch = await validateBranch(branchId);
      if (!branch) {
        return sendError(res, {
          status: 400,
          message: "Selected branch is not active.",
        });
      }

      let email;
      let mobileNumber = null;

      if (role === "admin") {
        email = String(req.validatedBody.email || "").trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          return sendError(res, {
            status: 400,
            message: "Enter a valid Admin email address.",
          });
        }
      } else {
        mobileNumber = normalizeMobile(req.validatedBody.mobile);
        if (!/^\d{10}$/.test(mobileNumber)) {
          return sendError(res, {
            status: 400,
            message: "Enter a valid 10-digit Staff mobile number.",
          });
        }

        const { data: existing } = await supabaseAdmin
          .from("profiles")
          .select("id")
          .eq("mobile_number", mobileNumber)
          .maybeSingle();

        if (existing) {
          return sendError(res, {
            status: 409,
            message: "This mobile number is already registered.",
          });
        }

        email = mobileToAuthEmail(mobileNumber);
      }

      const { data: authData, error: authError } =
        await supabaseAdmin.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: {
            full_name: fullName,
            role,
          },
        });

      if (authError) throw authError;

      createdAuthUserId = authData.user.id;

      const { data: profileData, error: profileError } =
        await supabaseAdmin.rpc("create_staff_account_with_audit", {
          p_actor_user_id: req.user.id,
          p_user_id: createdAuthUserId,
          p_full_name: fullName,
          p_role: role,
          p_branch_id: branchId,
          p_mobile_number: mobileNumber,
          p_email: email,
        });

      if (profileError) throw profileError;

      const profile = profileData?.profile;
      if (!profile) {
        throw new Error("Account profile was not returned");
      }

      createdAuthUserId = null;

      return sendSuccess(res, {
        status: 201,
        message: `${role} account created successfully.`,
        data: {
          user: {
            ...profile,
            email,
            branch_name: branch.branch_name,
          },
        },
      });
    } catch (error) {
      console.error("Create user error:", error?.code ? `[${error.code}] ${error.message}` : error?.message);

      if (createdAuthUserId) {
        const authUserIdToRollback = createdAuthUserId;
        createdAuthUserId = null;

        try {
          const { error: rollbackError } =
            await supabaseAdmin.auth.admin.deleteUser(authUserIdToRollback);
          if (rollbackError) throw rollbackError;
        } catch (rollbackError) {
          return sendError(res, {
            status: 500,
            message: "Account setup failed and the new sign-in account could not be removed. Contact the Owner before retrying.",
            logLabel: `Auth user rollback failed (${authUserIdToRollback}):`,
            error: rollbackError,
          });
        }
      }

      return sendError(res, {
        status: 500,
        message: safeBusinessErrorMessage(error, "Unable to create account."),
      });
    }
  }
);

// PATCH — Edit name or branch (Owner only)
router.patch(
  "/:userId",
  authenticate({ roles: ["owner"] }),
  validateBody(updateStaffSchema),
  async (req, res) => {
    try {
      const userId = req.params.userId;

      const { data: target, error: targetError } = await supabaseAdmin
        .from("profiles")
        .select("id, role, full_name, branch_id, is_active")
        .eq("id", userId)
        .single();

      if (targetError || !target) {
        return sendError(res, { status: 404, message: "User account not found." });
      }

      if (!["admin", "staff"].includes(target.role)) {
        return sendError(res, {
          status: 403,
          message: "Owner account cannot be edited here.",
        });
      }

      const updates = {};
      if (req.validatedBody.full_name !== undefined) {
        updates.full_name = req.validatedBody.full_name;
      }
      if (req.validatedBody.branch_id !== undefined) {
        const branch = await validateBranch(req.validatedBody.branch_id);
        if (!branch) {
          return sendError(res, { status: 400, message: "Selected branch is not active." });
        }
        updates.branch_id = req.validatedBody.branch_id;
      }

      if (Object.keys(updates).length === 0) {
        return sendError(res, { status: 400, message: "No valid changes provided." });
      }

      const { data, error } = await supabaseAdmin.rpc("manage_staff_account", {
        p_action: "update",
        p_actor_user_id: req.user.id,
        p_target_user_id: userId,
        p_full_name: updates.full_name || null,
        p_branch_id: updates.branch_id || null,
      });

      if (error) throw error;

      return sendSuccess(res, {
        message: "User account updated successfully.",
        data: { user: data.user },
      });
    } catch (error) {
      return sendError(res, {
        status: 500,
        message: safeBusinessErrorMessage(error, "Unable to update user account."),
        logLabel: "Update user error:",
        error,
      });
    }
  }
);

// PATCH — Activate or deactivate Admin/Staff (Owner only)
router.patch(
  "/:userId/status",
  authenticate({ roles: ["owner"] }),
  validateBody(updateStaffStatusSchema),
  async (req, res) => {
    try {
      const userId = req.params.userId;
      const isActive = req.validatedBody.is_active;

      if (userId === req.user.id) {
        return sendError(res, {
          status: 400,
          message: "You cannot deactivate your own account.",
        });
      }

      const { data: target, error: targetError } = await supabaseAdmin
        .from("profiles")
        .select("id, role, full_name, is_active")
        .eq("id", userId)
        .single();

      if (targetError || !target) {
        return sendError(res, { status: 404, message: "User account not found." });
      }

      if (!["admin", "staff"].includes(target.role)) {
        return sendError(res, {
          status: 403,
          message: "Owner account cannot be managed here.",
        });
      }

      const { data, error } = await supabaseAdmin.rpc("manage_staff_account", {
        p_action: "status",
        p_actor_user_id: req.user.id,
        p_target_user_id: userId,
        p_is_active: isActive,
      });

      if (error) throw error;

      return sendSuccess(res, {
        message: isActive
          ? "User account activated successfully."
          : "User account deactivated successfully.",
        data: { user: data.user },
      });
    } catch (error) {
      return sendError(res, {
        status: 500,
        message: safeBusinessErrorMessage(error, "Unable to update account status."),
        logLabel: "User status error:",
        error,
      });
    }
  }
);

module.exports = router;
