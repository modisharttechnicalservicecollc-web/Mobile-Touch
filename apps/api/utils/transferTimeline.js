function buildTransferTimeline(transfer) {
  const status = String(transfer?.status || "pending").toLowerCase();
  const initiatedAt = transfer?.initiated_at || null;
  const receivedAt = transfer?.received_at || null;
  const cancelledAt = transfer?.cancelled_at || null;

  const initiatedBy =
    transfer?.initiated_by_name ||
    transfer?.from_branch?.branch_name ||
    "Branch Staff";

  const receivedBy =
    transfer?.received_by_name ||
    transfer?.to_branch?.branch_name ||
    "Receiving Branch";

  const cancelledBy = transfer?.cancelled_by_name || initiatedBy;

  const steps = [
    {
      key: "initiated",
      label: "Initiated",
      state: initiatedAt ? "completed" : "pending",
      timestamp: initiatedAt,
      user: initiatedBy,
    },
    {
      key: "in_transit",
      label: "In transit",
      state:
        status === "received" || status === "cancelled"
          ? "completed"
          : "active",
      timestamp: initiatedAt,
      user: transfer?.from_branch?.branch_name || initiatedBy,
    },
  ];

  if (status === "cancelled") {
    steps.push({
      key: "cancelled",
      label: "Cancelled",
      state: "cancelled",
      timestamp: cancelledAt || receivedAt || initiatedAt,
      user: cancelledBy,
    });
  } else {
    steps.push({
      key: "received",
      label: "Received",
      state: status === "received" ? "completed" : "pending",
      timestamp: status === "received" ? receivedAt : null,
      user: status === "received" ? receivedBy : transfer?.to_branch?.branch_name || "",
    });
  }

  return steps;
}

module.exports = { buildTransferTimeline };
