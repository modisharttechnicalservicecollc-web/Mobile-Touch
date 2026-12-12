import type { InventoryItem } from "./types";

type StockAdjustmentModalProps = {
  selectedItem: InventoryItem | null;
  adjustmentType: "add" | "remove";
  adjustmentQuantity: string;
  adjustmentReason: string;
  adjustmentSaving: boolean;
  adjustmentMessage: string;
  onTypeChange: (type: "add" | "remove") => void;
  onQuantityChange: (quantity: string) => void;
  onReasonChange: (reason: string) => void;
  onSubmit: () => void;
  onClose: () => void;
};

export function StockAdjustmentModal({
  selectedItem,
  adjustmentType,
  adjustmentQuantity,
  adjustmentReason,
  adjustmentSaving,
  adjustmentMessage,
  onTypeChange,
  onQuantityChange,
  onReasonChange,
  onSubmit,
  onClose,
}: StockAdjustmentModalProps) {
  if (!selectedItem) return null;

  return (
    <div
      style={{
        padding: "18px",
        marginBottom: "18px",
        border: "1px solid #cbd5e1",
        borderRadius: "10px",
        background: "#f8fafc",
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
          <h2 style={{ margin: "0 0 6px" }}>Adjust Stock</h2>
          <strong>{selectedItem.product_name}</strong>
          <p style={{ margin: "5px 0 0", color: "#64748b" }}>
            Code: {selectedItem.product_code} | Current stock: {selectedItem.quantity}
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          disabled={adjustmentSaving}
          style={{
            padding: "8px 12px",
            border: "1px solid #cbd5e1",
            borderRadius: "7px",
            background: "#ffffff",
            cursor: adjustmentSaving ? "not-allowed" : "pointer",
          }}
        >
          Close
        </button>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
          gap: "12px",
        }}
      >
        <label style={{ display: "block", fontSize: "14px" }}>
          Adjustment Type
          <select
            value={adjustmentType}
            onChange={(event) => onTypeChange(event.target.value as "add" | "remove")}
            disabled={adjustmentSaving}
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
            <option value="add">Add Stock</option>
            <option value="remove">Remove Stock</option>
          </select>
        </label>

        <label style={{ display: "block", fontSize: "14px" }}>
          Quantity
          <input
            type="number"
            min="1"
            step="1"
            value={adjustmentQuantity}
            onChange={(event) => onQuantityChange(event.target.value)}
            disabled={adjustmentSaving}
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
        Reason (required)
        <textarea
          value={adjustmentReason}
          onChange={(event) => onReasonChange(event.target.value)}
          maxLength={500}
          rows={3}
          placeholder="Enter why stock is being added or removed..."
          disabled={adjustmentSaving}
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
          {adjustmentReason.trim().length}/500 characters
        </span>
      </label>

      {adjustmentMessage && (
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
          {adjustmentMessage}
        </div>
      )}

      <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginTop: "14px" }}>
        <button
          type="button"
          onClick={onSubmit}
          disabled={adjustmentSaving}
          style={{
            padding: "10px 16px",
            border: "1px solid #1d4ed8",
            borderRadius: "7px",
            background: "#1d4ed8",
            color: "#ffffff",
            cursor: adjustmentSaving ? "not-allowed" : "pointer",
          }}
        >
          {adjustmentSaving ? "Saving..." : "Save Adjustment"}
        </button>

        <button
          type="button"
          onClick={onClose}
          disabled={adjustmentSaving}
          style={{
            padding: "10px 16px",
            border: "1px solid #cbd5e1",
            borderRadius: "7px",
            background: "#ffffff",
            cursor: adjustmentSaving ? "not-allowed" : "pointer",
          }}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
