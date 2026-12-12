const { sendError } = require("../utils/apiResponse");

/**
 * Validates req.body against a Zod schema, returning 400 with a clean
 * { success: false, message, data: null } response on failure, and storing
 * parsed data in req.validatedBody (and req.body).
 */
function validateBody(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) {
      const firstIssue = result.error?.issues?.[0];
      const message = firstIssue?.message || "Invalid request payload.";
      return sendError(res, {
        status: 400,
        message,
      });
    }
    req.validatedBody = result.data;
    req.body = result.data;
    return next();
  };
}

module.exports = {
  validateBody,
};
