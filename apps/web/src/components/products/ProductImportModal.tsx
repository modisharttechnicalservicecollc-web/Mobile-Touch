import { useState } from "react";
import { apiFetch } from "../../lib/api";
import {
  downloadImportErrorReport,
  downloadProductImportTemplate,
  parseProductImportFile,
  type EvaluatedProductImportRow,
  type ImportBranch,
  type ParsedProductImportRow,
} from "../../productImportExcel";

type ImportSummary = {
  total: number;
  new_count: number;
  update_count: number;
  error_count: number;
  unknown_categories: string[];
};

export function ProductImportModal({
  open,
  branches,
  categories,
  onClose,
  onImported,
}: {
  open: boolean;
  branches: ImportBranch[];
  categories: Array<{ id: string; category_name: string }>;
  onClose: () => void;
  onImported: (message: string) => void;
}) {
  const [parsedRows, setParsedRows] = useState<ParsedProductImportRow[]>([]);
  const [previewRows, setPreviewRows] = useState<EvaluatedProductImportRow[]>([]);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [createMissingCategories, setCreateMissingCategories] = useState(false);
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [progressText, setProgressText] = useState("");
  const [error, setError] = useState("");

  if (!open) return null;

  async function runPreview(
    rowsToPreview: ParsedProductImportRow[],
    createCats: boolean
  ) {
    setBusy(true);
    setError("");
    setProgressText(`Validating ${rowsToPreview.length} rows...`);
    try {
      const result = await apiFetch<{
        summary: ImportSummary;
        rows: EvaluatedProductImportRow[];
      }>("/api/products/import/preview", {
        method: "POST",
        body: JSON.stringify({
          rows: rowsToPreview,
          create_missing_categories: createCats,
        }),
      });
      setSummary(result.summary);
      setPreviewRows(result.rows || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to preview import.");
    } finally {
      setBusy(false);
      setProgressText("");
    }
  }

  async function handleFileSelect(file: File | undefined) {
    setError("");
    setSummary(null);
    setPreviewRows([]);
    setParsedRows([]);
    setFileName(file?.name || "");
    if (!file) return;
    try {
      setBusy(true);
      setProgressText("Reading Excel file...");
      const rows = await parseProductImportFile(file, branches);
      setParsedRows(rows);
      await runPreview(rows, createMissingCategories);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to read Excel file.");
      setBusy(false);
      setProgressText("");
    }
  }

  async function handleConfirmImport() {
    if (parsedRows.length === 0 || !summary) return;
    const validCount = summary.new_count + summary.update_count;
    if (validCount === 0) {
      setError("No valid rows to import.");
      return;
    }
    setBusy(true);
    setError("");
    setProgressText(`Importing ${validCount} products... Please wait.`);
    try {
      const result = await apiFetch<{
        created_count: number;
        updated_count: number;
        categories_created: number;
        stock_adjusted_count: number;
      }>("/api/products/import/confirm", {
        method: "POST",
        body: JSON.stringify({
          rows: parsedRows,
          create_missing_categories: createMissingCategories,
        }),
      });
      const msg = `Import complete: ${result.created_count} new, ${result.updated_count} updated${
        result.categories_created > 0 ? `, ${result.categories_created} categories created` : ""
      }${
        result.stock_adjusted_count > 0 ? `, ${result.stock_adjusted_count} opening stock entries` : ""
      }.`;
      onImported(msg);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Product import failed.");
    } finally {
      setBusy(false);
      setProgressText("");
    }
  }

  const errorRows = previewRows.filter((r) => r.action === "error");

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Import products from Excel"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15, 23, 42, 0.55)",
        zIndex: 95,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
      }}
    >
      <div
        style={{
          width: "min(960px, 100%)",
          maxHeight: "90vh",
          overflowY: "auto",
          background: "var(--bg-card, #ffffff)",
          color: "var(--text-primary)",
          borderRadius: "12px",
          padding: "20px",
          display: "grid",
          gap: "14px",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          <div>
            <h3 style={{ margin: 0 }}>Import Products from Excel</h3>
            <p style={{ margin: "4px 0 0", fontSize: "13px", color: "var(--text-secondary)" }}>
              Upload up to 2,000 rows (.xlsx). Existing items match by barcode first, then product_code.
            </p>
          </div>
          <button type="button" className="module-secondary" onClick={onClose} disabled={busy}>
            Close
          </button>
        </div>

        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
          <button
            type="button"
            className="module-secondary"
            onClick={() => downloadProductImportTemplate(branches, categories)}
            disabled={busy}
          >
            Download Excel Template
          </button>

          <label
            className="module-primary"
            style={{ cursor: busy ? "not-allowed" : "pointer", display: "inline-flex", alignItems: "center" }}
          >
            {fileName ? `Selected: ${fileName}` : "Upload .xlsx File"}
            <input
              type="file"
              accept=".xlsx"
              style={{ display: "none" }}
              disabled={busy}
              onChange={(e) => {
                void handleFileSelect(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        </div>

        {progressText && (
          <div style={{ padding: "10px 12px", borderRadius: "8px", background: "#eff6ff", color: "#1d4ed8", fontSize: "13px", fontWeight: 600 }}>
            {progressText}
          </div>
        )}

        {error && (
          <div style={{ padding: "10px 12px", borderRadius: "8px", background: "#fee2e2", color: "#991b1b", fontSize: "13px" }}>
            {error}
          </div>
        )}

        {summary && (
          <>
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
              <span style={{ padding: "4px 10px", borderRadius: "999px", background: "#dcfce7", color: "#166534", fontWeight: 600, fontSize: "12px" }}>
                New: {summary.new_count}
              </span>
              <span style={{ padding: "4px 10px", borderRadius: "999px", background: "#dbeafe", color: "#1e40af", fontWeight: 600, fontSize: "12px" }}>
                Update: {summary.update_count}
              </span>
              <span style={{ padding: "4px 10px", borderRadius: "999px", background: "#fee2e2", color: "#991b1b", fontWeight: 600, fontSize: "12px" }}>
                Error: {summary.error_count}
              </span>
              {errorRows.length > 0 && (
                <button
                  type="button"
                  className="module-secondary"
                  onClick={() => downloadImportErrorReport(errorRows)}
                >
                  Download Error Report ({errorRows.length})
                </button>
              )}
            </div>

            {summary.unknown_categories.length > 0 && (
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  background: "#fef3c7",
                  color: "#92400e",
                  fontSize: "13px",
                }}
              >
                <input
                  type="checkbox"
                  checked={createMissingCategories}
                  disabled={busy}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setCreateMissingCategories(checked);
                    if (parsedRows.length > 0) {
                      void runPreview(parsedRows, checked);
                    }
                  }}
                />
                <span>
                  Create {summary.unknown_categories.length} missing{" "}
                  {summary.unknown_categories.length === 1 ? "category" : "categories"}:{" "}
                  <strong>{summary.unknown_categories.slice(0, 6).join(", ")}</strong>
                  {summary.unknown_categories.length > 6 ? "…" : ""}
                </span>
              </label>
            )}

            <div style={{ overflowX: "auto", maxHeight: "340px", border: "1px solid var(--border-color)", borderRadius: "8px" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
                <thead>
                  <tr style={{ background: "var(--bg-muted)", textAlign: "left" }}>
                    <th style={{ padding: "8px" }}>Row</th>
                    <th style={{ padding: "8px" }}>Status</th>
                    <th style={{ padding: "8px" }}>Product</th>
                    <th style={{ padding: "8px" }}>Code</th>
                    <th style={{ padding: "8px" }}>Barcode</th>
                    <th style={{ padding: "8px" }}>Category</th>
                    <th style={{ padding: "8px" }}>Price</th>
                    <th style={{ padding: "8px" }}>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {previewRows.slice(0, 200).map((row) => (
                    <tr key={row.row_number} style={{ borderTop: "1px solid var(--border-color)" }}>
                      <td style={{ padding: "8px" }}>{row.row_number}</td>
                      <td style={{ padding: "8px", fontWeight: 700, color: row.action === "new" ? "#166534" : row.action === "update" ? "#1e40af" : "#b91c1c" }}>
                        {row.action.toUpperCase()}
                      </td>
                      <td style={{ padding: "8px" }}>{row.product_name || "—"}</td>
                      <td style={{ padding: "8px" }}>{row.product_code || "(auto)"}</td>
                      <td style={{ padding: "8px" }}>{row.barcode || "(auto EAN-13)"}</td>
                      <td style={{ padding: "8px" }}>{row.category || "—"}</td>
                      <td style={{ padding: "8px" }}>₹{row.selling_price}</td>
                      <td style={{ padding: "8px", color: "#b91c1c" }}>{row.reason || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {previewRows.length > 200 && (
              <p style={{ margin: 0, fontSize: "12px", color: "var(--text-secondary)" }}>
                Showing first 200 of {previewRows.length} rows. All valid rows will be imported.
              </p>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
              <button type="button" className="module-secondary" onClick={onClose} disabled={busy}>
                Cancel
              </button>
              <button
                type="button"
                className="module-primary"
                disabled={busy || summary.new_count + summary.update_count === 0}
                onClick={() => void handleConfirmImport()}
              >
                {busy
                  ? "Importing..."
                  : `Confirm Import (${summary.new_count + summary.update_count} valid)`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
