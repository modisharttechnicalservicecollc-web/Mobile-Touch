import type { Branch, InventoryItem } from "./types";

type StockTransferModalProps = {
  show: boolean;
  sourceBranch: Branch;
  selectedBranch: string;
  destinationBranches: Branch[];
  inventory: InventoryItem[];
  transferDestination: string;
  transferProductId: string;
  transferQuantity: string;
  transferNotes: string;
  transferMessage: string;
  transferSaving: boolean;
  transferLoading: boolean;
  onDestinationChange: (value: string) => void;
  onProductChange: (value: string) => void;
  onQuantityChange: (value: string) => void;
  onNotesChange: (value: string) => void;
  onSubmit: () => void;
  onClose: () => void;
};

export function StockTransferModal({
  show,
  sourceBranch,
  selectedBranch,
  destinationBranches,
  inventory,
  transferDestination,
  transferProductId,
  transferQuantity,
  transferNotes,
  transferMessage,
  transferSaving,
  transferLoading,
  onDestinationChange,
  onProductChange,
  onQuantityChange,
  onNotesChange,
  onSubmit,
  onClose,
}: StockTransferModalProps) {
  if (!show) return null;

  return (
    <div
      style={{
        padding: "18px",
        marginBottom: "18px",
        border: "1px solid #93c5fd",
        borderRadius: "10px",
        background: "#eff6ff",
      }}
    >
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
          <h2 style={{ margin: "0 0 6px" }}>Transfer Stock</h2>
          <p style={{ margin: 0, color: "#475569", fontSize: "14px" }}>
            Source: {sourceBranch.branch_name} ({sourceBranch.branch_code})
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          disabled={transferSaving}
          style={{
            padding: "8px 12px",
            border: "1px solid #cbd5e1",
            borderRadius: "7px",
            background: "#ffffff",
          }}
        >
          Close
        </button>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
          gap: "12px",
        }}
      >
        <label style={{ display: "block", fontSize: "14px" }}>
          Destination Branch
          <select
            value={transferDestination}
            onChange={(event) => onDestinationChange(event.target.value)}
            disabled={transferSaving}
            style={{
              display: "block",
              width: "100%",
              boxSizing: "border-box",
              marginTop: "6px",
              padding: "10px",
              border: "1px solid #cbd5e1",
              borderRadius: "7px",
              background: "#ffffff",
            }}
          >
            <option value="">Select destination branch</option>
            {destinationBranches
              .filter((branch) => branch.id !== selectedBranch)
              .map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.branch_name} ({branch.branch_code})
                </option>
              ))}
          </select>
        </label>

        <label style={{ display: "block", fontSize: "14px" }}>
          Product
          <select
            value={transferProductId}
            onChange={(event) => onProductChange(event.target.value)}
            disabled={transferSaving}
            style={{
              display: "block",
              width: "100%",
              boxSizing: "border-box",
              marginTop: "6px",
              padding: "10px",
              border: "1px solid #cbd5e1",
              borderRadius: "7px",
              background: "#ffffff",
            }}
          >
            <option value="">Select product</option>
            {inventory
              .filter((item) => item.quantity > 0)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.product_name} ({item.product_code}) - Stock: {item.quantity}
                </option>
              ))}
          </select>
        </label>

        <label style={{ display: "block", fontSize: "14px" }}>
          Quantity
          <input
            type="number"
            min="1"
            step="1"
            value={transferQuantity}
            onChange={(event) => onQuantityChange(event.target.value)}
            disabled={transferSaving}
            style={{
              display: "block",
              width: "100%",
              boxSizing: "border-box",
              marginTop: "6px",
              padding: "10px",
              border: "1px solid #cbd5e1",
              borderRadius: "7px",
            }}
          />
        </label>
      </div>

      <label style={{ display: "block", marginTop: "12px", fontSize: "14px" }}>
        Notes (optional)
        <textarea
          value={transferNotes}
          onChange={(event) => onNotesChange(event.target.value)}
          maxLength={500}
          rows={3}
          placeholder="Enter transfer notes..."
          disabled={transferSaving}
          style={{
            display: "block",
            width: "100%",
            boxSizing: "border-box",
            marginTop: "6px",
            padding: "10px",
            border: "1px solid #cbd5e1",
            borderRadius: "7px",
            resize: "vertical",
          }}
        />
        <span style={{ color: "#64748b", fontSize: "12px" }}>
          {transferNotes.trim().length}/500 characters
        </span>
      </label>

      {transferMessage && (
        <div
          role="alert"
          style={{
            marginTop: "12px",
            padding: "10px",
            borderRadius: "7px",
            background: "#fee2e2",
            color: "#991b1b",
          }}
        >
          {transferMessage}
        </div>
      )}

      <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginTop: "14px" }}>
        <button
          type="button"
          onClick={onSubmit}
          disabled={transferSaving || transferLoading}
          style={{
            padding: "10px 16px",
            border: "1px solid #1d4ed8",
            borderRadius: "7px",
            background: "#1d4ed8",
            color: "#ffffff",
            cursor: transferSaving ? "not-allowed" : "pointer",
          }}
        >
          {transferSaving ? "Initiating..." : "Initiate Transfer"}
        </button>

        <button
          type="button"
          onClick={onClose}
          disabled={transferSaving}
          style={{
            padding: "10px 16px",
            border: "1px solid #cbd5e1",
            borderRadius: "7px",
            background: "#ffffff",
          }}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
