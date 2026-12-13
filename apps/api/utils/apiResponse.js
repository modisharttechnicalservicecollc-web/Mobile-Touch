function sendSuccess(res, { status = 200, message = "OK", data = null } = {}) {
  return res.status(status).json({
    success: true,
    message,
    data,
  });
}

function sendError(res, { status = 500, message = "Internal server error.", data = null, logLabel, error } = {}) {
  if (error || logLabel) {
    const detail = error?.code
      ? `[${error.code}] ${error.message || message}`
      : error?.message || (typeof error === "string" ? error : message);
    console.error(logLabel || "API Error:", detail);
  }
  return res.status(status).json({
    success: false,
    message,
    data,
  });
}

const SAFE_RPC_MESSAGE_PATTERNS = [
  /insufficient stock/i,
  /discount/i,
  /gst rate/i,
  /serial number/i,
  /only completed bills/i,
  /cancellation reason/i,
  /another branch/i,
  /only owner or admin/i,
  /only an active owner/i,
  /active user not found/i,
  /bill not found/i,
  /transfer not found/i,
  /only pending transfers/i,
  /product not found/i,
  /invalid or inactive/i,
  /supplier not found/i,
  /unregistered supplier/i,
  /at least one/i,
  /required/i,
  /upload between 1 and 500/i,
  /source and destination branches/i,
  /access denied/i,
  /cannot exceed/i,
  /must be greater than zero/i,
  /positive whole number/i,
  /already exists/i,
];

/**
 * Returns the RPC/business error message only if it matches a known safe
 * user-facing validation message; otherwise returns fallbackMessage.
 */
function safeBusinessErrorMessage(error, fallbackMessage) {
  const raw = typeof error?.message === "string" ? error.message.trim() : "";
  if (raw && SAFE_RPC_MESSAGE_PATTERNS.some((pattern) => pattern.test(raw))) {
    return raw;
  }
  return fallbackMessage;
}

module.exports = {
  sendSuccess,
  sendError,
  safeBusinessErrorMessage,
};
