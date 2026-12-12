import type { BulkStockPreviewRow } from "./types";

type BulkStockSectionProps = {
  hasInventoryData: boolean;
  selectedBranch: string;
  bulkBusy: boolean;
  bulkFileName: string;
  bulkMessage: string;
  bulkPreview: BulkStockPreviewRow[];
  onDownloadTemplate: () => void;
  onSelectFile: (file: File | undefined) => void;
  onClearPreview: () => void;
  onConfirmUpdate: () => void;
};

export function BulkStockSection({
  hasInventoryData,
  selectedBranch,
  bulkBusy,
  bulkFileName,
  bulkMessage,
  bulkPreview,
  onDownloadTemplate,
  onSelectFile,
  onClearPreview,
  onConfirmUpdate,
}: BulkStockSectionProps) {
  return (
    <section
      style={{
        padding: "18px",
        marginBottom: "18px",
        border: "1px solid #dbe3ed",
        borderRadius: "10px",
        background: "#ffffff",
        boxShadow: "0 2px 8px rgba(15, 23, 42, 0.04)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <h2 style={{ margin: "0 0 6px", color: "#172033" }}>Bulk Stock Update</h2>
          <p style={{ margin: 0, color: "#64748b", fontSize: "14px" }}>
            Fill the Excel template, upload it, review the changes, and confirm.
          </p>
        </div>
        <button
          type="button"
          onClick={onDownloadTemplate}
          disabled={!hasInventoryData || bulkBusy}
          style={{ padding: "10px 14px", border: "1px solid #cbd5e1", borderRadius: "7px", background: "#ffffff", color: "#243e70", cursor: "pointer" }}
        >
          Download Excel Template
        </button>
      </div>

      <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "10px", marginTop: "14px" }}>
        <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", padding: "10px 14px", border: "1px solid #243e70", borderRadius: "7px", background: "#243e70", color: "#ffffff", cursor: bulkBusy ? "not-allowed" : "pointer" }}>
          {bulkBusy ? "Please wait..." : "Choose Excel File"}
          <input
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            disabled={bulkBusy || !selectedBranch}
            onChange={(event) => {
              onSelectFile(event.target.files?.[0]);
              event.target.value = "";
            }}
            style={{ display: "none" }}
          />
        </label>
        {bulkFileName && <span style={{ color: "#526277", fontSize: "14px" }}>{bulkFileName}</span>}
        <span style={{ color: "#64748b", fontSize: "13px" }}>Up to 500 products. Quantities are added to current stock.</span>
      </div>

      {bulkMessage && (
        <div role="status" style={{ marginTop: "12px", padding: "10px 12px", borderRadius: "7px", background: bulkMessage.startsWith("Preview ready:") || bulkMessage.startsWith("Stock updated") ? "#ecfdf5" : "#fff1f2", color: bulkMessage.startsWith("Preview ready:") || bulkMessage.startsWith("Stock updated") ? "#047857" : "#be123c" }}>
          {bulkMessage}
        </div>
      )}

      {bulkPreview.length > 0 && (
        <>
          <div style={{ marginTop: "16px", overflowX: "auto", border: "1px solid #e2e8f0", borderRadius: "8px" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: "760px", fontSize: "13px" }}>
              <thead style={{ background: "#f8fafc" }}>
                <tr>{["Product Code", "Product", "Current Stock", "Quantity to Add", "New Stock"].map((heading) => <th key={heading} style={{ padding: "10px", textAlign: "left", borderBottom: "1px solid #e2e8f0", color: "#475569" }}>{heading}</th>)}</tr>
              </thead>
              <tbody>
                {bulkPreview.map((row) => (
                  <tr key={row.product_id}>
                    <td style={{ padding: "10px", borderBottom: "1px solid #edf1f5" }}>{row.product_code}</td>
                    <td style={{ padding: "10px", borderBottom: "1px solid #edf1f5" }}>{row.product_name}</td>
                    <td style={{ padding: "10px", borderBottom: "1px solid #edf1f5" }}>{row.current_quantity}</td>
                    <td style={{ padding: "10px", borderBottom: "1px solid #edf1f5", color: "#047857", fontWeight: 600 }}>+{row.quantity_to_add}</td>
                    <td style={{ padding: "10px", borderBottom: "1px solid #edf1f5", fontWeight: 600 }}>{row.new_quantity}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", flexWrap: "wrap", marginTop: "14px" }}>
            <button type="button" onClick={onClearPreview} disabled={bulkBusy} style={{ padding: "10px 14px", border: "1px solid #cbd5e1", borderRadius: "7px", background: "#ffffff", cursor: "pointer" }}>Clear Preview</button>
            <button type="button" onClick={onConfirmUpdate} disabled={bulkBusy} style={{ padding: "10px 16px", border: "1px solid #1d4ed8", borderRadius: "7px", background: "#1d4ed8", color: "#ffffff", cursor: bulkBusy ? "not-allowed" : "pointer" }}>{bulkBusy ? "Updating Stock..." : `Confirm and Add Stock (${bulkPreview.length})`}</button>
          </div>
        </>
      )}
    </section>
  );
}
