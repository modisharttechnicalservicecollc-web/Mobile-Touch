const express = require("express");
const router = express.Router();
const supabaseAdmin = require("../supabase");
const { authenticate } = require("../middleware/authMiddleware");
const { sendSuccess, sendError } = require("../utils/apiResponse");
const { getBusinessDayBounds } = require("../utils/businessTime");

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Read-only Audit Log Viewer (Owner only)
router.get("/", authenticate({ roles: ["owner"] }), async (req, res) => {
  try {
    const requestedPage = Number(req.query.page);
    const page = Number.isInteger(requestedPage) && requestedPage >= 1 ? requestedPage : 1;

    const requestedPageSize = Number(req.query.page_size ?? req.query.limit);
    const pageSize =
      Number.isInteger(requestedPageSize) && requestedPageSize >= 1
        ? Math.min(requestedPageSize, 200)
        : 50;

    const offset = (page - 1) * pageSize;

    const branchId =
      typeof req.query.branch_id === "string" ? req.query.branch_id.trim() : "";
    const userId =
      typeof req.query.user_id === "string" ? req.query.user_id.trim() : "";
    const action =
      typeof req.query.action === "string" ? req.query.action.trim() : "";
    const from = typeof req.query.from === "string" ? req.query.from.trim() : "";
    const to = typeof req.query.to === "string" ? req.query.to.trim() : "";

    let logsQuery = supabaseAdmin
      .from("audit_logs")
      .select(
        "id, branch_id, user_id, action, table_name, record_id, details, created_at",
        { count: "exact" }
      )
      .order("created_at", { ascending: false })
      .range(offset, offset + pageSize - 1);

    if (branchId && UUID_REGEX.test(branchId)) {
      logsQuery = logsQuery.eq("branch_id", branchId);
    }
    if (userId && UUID_REGEX.test(userId)) {
      logsQuery = logsQuery.eq("user_id", userId);
    }
    if (action) {
      logsQuery = logsQuery.eq("action", action);
    }
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
      const { fromIso } = getBusinessDayBounds(from);
      logsQuery = logsQuery.gte("created_at", fromIso);
    }
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
      const { toIso } = getBusinessDayBounds(to);
      logsQuery = logsQuery.lt("created_at", toIso);
    }

    const [logsResult, branchesResult, profilesResult] = await Promise.all([
      logsQuery,
      supabaseAdmin
        .from("branches")
        .select("id, branch_code, branch_name")
        .order("branch_name"),
      supabaseAdmin
        .from("profiles")
        .select("id, full_name, role")
        .order("full_name"),
    ]);

    if (logsResult.error) throw logsResult.error;
    if (branchesResult.error) throw branchesResult.error;
    if (profilesResult.error) throw profilesResult.error;

    const logs = logsResult.data || [];
    const total = Number(logsResult.count ?? logs.length);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const actions = Array.from(
      new Set(logs.map((entry) => entry.action).filter(Boolean))
    ).sort();

    return sendSuccess(res, {
      message: "Audit logs loaded.",
      data: {
        logs,
        total,
        page,
        page_size: pageSize,
        total_pages: totalPages,
        branches: branchesResult.data || [],
        users: profilesResult.data || [],
        actions,
      },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      message: "Unable to load audit logs.",
      logLabel: "Audit logs GET error:",
      error,
    });
  }
});

module.exports = router;
