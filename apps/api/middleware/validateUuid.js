const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUuid(value) {
  return typeof value === "string" && UUID_REGEX.test(value.trim());
}

/**
 * Express router.param handler that rejects malformed UUID route parameters
 * before they reach database queries or RPCs.
 */
function validateUuidParam(paramName) {
  return (req, res, next, value) => {
    if (!isValidUuid(value)) {
      return res.status(400).json({
        success: false,
        message: `Invalid ${paramName} format.`,
      });
    }
    return next();
  };
}

module.exports = {
  isValidUuid,
  validateUuidParam,
};
