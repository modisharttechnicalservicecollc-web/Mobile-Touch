import type { Branch, StockTransfer } from "./types";
import { TableSkeleton } from "../ui/Skeleton";

type StockTransferHistoryProps = {
  transfers: StockTransfer[];
  branches: Branch[];
  transferLoading: boolean;
  transferActionId: string;
  dateTime: (value: string | null) => string;
  statusStyle: (status: string) => { background: string; color: string };
  onRefresh: () => void;
  onReceive: (transfer: StockTransfer) => void;
  onCancel: (transfer: StockTransfer) => void;
  onApproveRequest?: (transfer: StockTransfer) => void;
  onRejectRequest?: (transfer: StockTransfer) => void;
};

export function StockTransferHistory({
  transfers,
  branches,
  transferLoading,
  transferActionId,
  dateTime,
  statusStyle,
  onRefresh,
  onReceive,
  onCancel,
  onApproveRequest,
  onRejectRequest,
}: StockTransferHistoryProps) {
  return (
    <div style={{ marginTop: "28px" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "10px",
          marginBottom: "14px",
        }}
      >
        <div>
          <h2 style={{ margin: 0 }}>Stock Transfer History</h2>
          <p style={{ margin: "6px 0 0", color: "#64748b", fontSize: "13px" }}>
            View pending, received and cancelled branch transfers.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={transferLoading || !!transferActionId}
          style={{
            padding: "9px 14px",
            border: "1px solid #cbd5e1",
            borderRadius: "7px",
            background: "#ffffff",
            cursor: "pointer",
          }}
        >
          {transferLoading ? "Loading..." : "Refresh Transfers"}
        </button>
      </div>

      {transferLoading && transfers.length === 0 ? (
        <TableSkeleton rows={4} />
      ) : (
        <div
          style={{
            overflowX: "auto",
            border: "1px solid var(--border-color, #e2e8f0)",
            borderRadius: "10px",
            background: "var(--bg-surface, #ffffff)",
          }}
        >
          <table
            className="mobile-stack-table"
            style={{
              width: "100%",
              borderCollapse: "collapse",
              minWidth: "1050px",
            }}
          >
            <thead>
              <tr style={{ background: "#f1f5f9", textAlign: "left" }}>
                {[
                  "Transfer No.",
                  "From Branch",
                  "To Branch",
                  "Products",
                  "Timeline",
                  "Status",
                  "Action",
                ].map((heading) => (
                  <th key={heading} style={{ padding: "12px", whiteSpace: "nowrap" }}>
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {transfers.map((transfer) => {
                const statusLower = transfer.status.toLowerCase();
                const isPending = statusLower === "pending";
                const isRequested = statusLower === "requested";
                const canReceive = branches.some(
                  (branch) => branch.id === transfer.to_branch?.id
                );
                const canCancel = branches.some(
                  (branch) => branch.id === transfer.from_branch?.id
                );
                const canApprove = branches.some(
                  (branch) => branch.id === transfer.from_branch?.id
                );
                const canReject = branches.some(
                  (branch) =>
                    branch.id === transfer.from_branch?.id ||
                    branch.id === transfer.to_branch?.id
                );

                return (
                  <tr key={transfer.id} style={{ borderTop: "1px solid #e2e8f0" }}>
                    <td data-label="Transfer No." style={{ padding: "12px" }}>
                      <strong>{transfer.transfer_number}</strong>
                      {transfer.notes && (
                        <p
                          style={{
                            margin: "5px 0 0",
                            color: "#64748b",
                            fontSize: "12px",
                            maxWidth: "180px",
                            whiteSpace: "normal",
                          }}
                        >
                          {transfer.notes}
                        </p>
                      )}
                    </td>

                    <td data-label="From Branch" style={{ padding: "12px" }}>
                      {transfer.from_branch?.branch_name || "-"}
                    </td>

                    <td data-label="To Branch" style={{ padding: "12px" }}>
                      {transfer.to_branch?.branch_name || "-"}
                    </td>

                    <td data-label="Products" style={{ padding: "12px" }}>
                      {(transfer.items || []).map((item) => (
                        <div key={item.id} style={{ marginBottom: "5px" }}>
                          {item.product?.product_name || "Product"} × {item.quantity}
                          {item.product?.product_code && (
                            <span style={{ color: "#64748b", fontSize: "12px" }}>
                              {" "}({item.product.product_code})
                            </span>
                          )}
                        </div>
                      ))}
                    </td>

                    <td data-label="Timeline" style={{ padding: "12px" }}>
                      <div className="transfer-timeline">
                        {(
                          transfer.timeline || [
                            {
                              key: "initiated",
                              label: "Initiated",
                              state: "completed" as const,
                              timestamp: transfer.initiated_at,
                              user: transfer.initiated_by_name || transfer.from_branch?.branch_name || "",
                            },
                            {
                              key: "in_transit",
                              label: "In transit",
                              state:
                                transfer.status.toLowerCase() === "pending"
                                  ? ("active" as const)
                                  : ("completed" as const),
                              timestamp: transfer.initiated_at,
                              user: transfer.from_branch?.branch_name || "",
                            },
                            {
                              key: transfer.status.toLowerCase() === "cancelled" ? "cancelled" : "received",
                              label: transfer.status.toLowerCase() === "cancelled" ? "Cancelled" : "Received",
                              state:
                                transfer.status.toLowerCase() === "cancelled"
                                  ? ("cancelled" as const)
                                  : transfer.status.toLowerCase() === "received"
                                    ? ("completed" as const)
                                    : ("pending" as const),
                              timestamp: transfer.received_at,
                              user: transfer.received_by_name || transfer.to_branch?.branch_name || "",
                            },
                          ]
                        ).map((step) => {
                          const icon =
                            step.state === "completed"
                              ? "✓"
                              : step.state === "cancelled"
                                ? "✕"
                                : step.state === "active"
                                  ? "→"
                                  : "•";
                          return (
                            <div key={step.key} className={`transfer-step transfer-step-${step.state}`}>
                              <span className="transfer-step-dot" aria-hidden="true">{icon}</span>
                              <div className="transfer-step-meta">
                                <strong>{step.label}</strong>
                                {step.timestamp && <span>{dateTime(step.timestamp)}</span>}
                                {step.user && <span>{step.user}</span>}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </td>

                    <td data-label="Status" style={{ padding: "12px" }}>
                      <span
                        style={{
                          display: "inline-block",
                          padding: "5px 9px",
                          borderRadius: "20px",
                          fontSize: "12px",
                          fontWeight: 600,
                          ...statusStyle(transfer.status),
                        }}
                      >
                        {transfer.status}
                      </span>
                    </td>

                    <td data-label="" style={{ padding: "12px" }}>
                      {isRequested ? (
                        <div style={{ display: "flex", gap: "7px", flexWrap: "wrap" }}>
                          {canApprove && onApproveRequest && (
                            <button
                              type="button"
                              onClick={() => onApproveRequest(transfer)}
                              disabled={!!transferActionId}
                              style={{
                                padding: "7px 10px",
                                border: "1px solid #16a34a",
                                borderRadius: "6px",
                                background: "#16a34a",
                                color: "#ffffff",
                                cursor: "pointer",
                              }}
                            >
                              {transferActionId === transfer.id ? "Processing..." : "Approve"}
                            </button>
                          )}
                          {canReject && onRejectRequest && (
                            <button
                              type="button"
                              onClick={() => onRejectRequest(transfer)}
                              disabled={!!transferActionId}
                              style={{
                                padding: "7px 10px",
                                border: "1px solid #dc2626",
                                borderRadius: "6px",
                                background: "#ffffff",
                                color: "#dc2626",
                                cursor: "pointer",
                              }}
                            >
                              Reject
                            </button>
                          )}
                          {!canApprove && !canReject && (
                            <span style={{ color: "#64748b" }}>Awaiting approval</span>
                          )}
                        </div>
                      ) : isPending ? (
                        <div style={{ display: "flex", gap: "7px", flexWrap: "wrap" }}>
                          {canReceive && (
                            <button
                              type="button"
                              onClick={() => onReceive(transfer)}
                              disabled={!!transferActionId}
                              style={{
                                padding: "7px 10px",
                                border: "1px solid #16a34a",
                                borderRadius: "6px",
                                background: "#16a34a",
                                color: "#ffffff",
                                cursor: "pointer",
                              }}
                            >
                              {transferActionId === transfer.id
                                ? "Processing..."
                                : "Receive"}
                            </button>
                          )}

                          {canCancel && (
                            <button
                              type="button"
                              onClick={() => onCancel(transfer)}
                              disabled={!!transferActionId}
                              style={{
                                padding: "7px 10px",
                                border: "1px solid #dc2626",
                                borderRadius: "6px",
                                background: "#ffffff",
                                color: "#dc2626",
                                cursor: "pointer",
                              }}
                            >
                              Cancel
                            </button>
                          )}

                          {!canReceive && !canCancel && (
                            <span style={{ color: "#64748b" }}>No action available</span>
                          )}
                        </div>
                      ) : (
                        <span style={{ color: "#64748b" }}>Completed</span>
                      )}
                    </td>
                  </tr>
                );
              })}

              {transfers.length === 0 && (
                <tr>
                  <td colSpan={8} style={{ padding: "24px", textAlign: "center" }}>
                    No stock transfers found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
