import { useEffect, useState } from "react";
import { apiFetch } from "../../lib/api";
import { isInternalBarcode, renderBarcodeSvg } from "../../lib/ean13Svg";

export type PrintableProduct = {
  id: string;
  product_code: string;
  barcode: string | null;
  product_name: string;
  model: string | null;
  selling_price: number;
  category_id: string | null;
};

type LabelLayout = "50x25" | "38x25" | "a4-65" | "barcode-book";

type PurchaseHistoryRow = {
  id: string;
  purchase_number: string;
  purchase_date: string;
  items?: Array<{ product_id: string; quantity: number }>;
};

function escapeHtml(value: string) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const formatInr = (n: number) =>
  new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(n) || 0);

export function PrintLabelsModal({
  open,
  products,
  categories,
  shopName = "Mobile Touch",
  onClose,
}: {
  open: boolean;
  products: PrintableProduct[];
  categories: Array<{ id: string; category_name: string }>;
  shopName?: string;
  onClose: () => void;
}) {
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [layout, setLayout] = useState<LabelLayout>("50x25");
  const [search, setSearch] = useState("");
  const [purchases, setPurchases] = useState<PurchaseHistoryRow[]>([]);
  const [selectedPurchaseId, setSelectedPurchaseId] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    void apiFetch<{ purchases?: PurchaseHistoryRow[] }>("/api/purchases/history?limit=20")
      .then((res) => setPurchases(res.purchases || []))
      .catch(() => {});
  }, [open]);

  if (!open) return null;

  const filtered = products.filter((p) => {
    const term = search.trim().toLowerCase();
    if (!term) return true;
    return [p.product_name, p.product_code, p.barcode, p.model]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(term));
  });

  function selectAllInternalOrMissing() {
    const next: Record<string, number> = {};
    for (const p of products) {
      if (!p.barcode || isInternalBarcode(p.barcode)) {
        next[p.id] = 1;
      }
    }
    setQuantities(next);
  }

  function loadFromPurchase(purchaseId: string) {
    setSelectedPurchaseId(purchaseId);
    const found = purchases.find((p) => p.id === purchaseId);
    if (!found) return;
    const next: Record<string, number> = {};
    for (const item of found.items || []) {
      if (item.product_id && item.quantity > 0) {
        next[item.product_id] = (next[item.product_id] || 0) + item.quantity;
      }
    }
    setQuantities(next);
  }

  function handlePrint() {
    setError("");
    const selected = products.filter((p) => (quantities[p.id] || 0) > 0);
    if (selected.length === 0) {
      setError("Select at least one product (quantity > 0) to print.");
      return;
    }

    const win = window.open("", "_blank", "width=900,height=700");
    if (!win) {
      setError("Pop-up blocked. Allow pop-ups for this site to print labels.");
      return;
    }

    const catMap = new Map(categories.map((c) => [c.id, c.category_name]));

    if (layout === "barcode-book") {
      const grouped = new Map<string, PrintableProduct[]>();
      for (const p of selected) {
        const catName = (p.category_id && catMap.get(p.category_id)) || "Uncategorized";
        const arr = grouped.get(catName) || [];
        arr.push(p);
        grouped.set(catName, arr);
      }

      const sections = Array.from(grouped.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(
          ([cat, items]) => `
          <section class="book-cat">
            <h2>${escapeHtml(cat)}</h2>
            <div class="book-grid">
              ${items
                .map((p) => {
                  const barcodeVal = p.barcode || p.product_code;
                  const svg = renderBarcodeSvg(barcodeVal, { height: 42, barWidth: 1.5, showText: true });
                  return `<div class="book-item">
                    <div class="book-meta">
                      <strong>${escapeHtml(p.product_name)}</strong>
                      <div class="book-sub">${escapeHtml(p.model || p.product_code)} · <strong>₹${formatInr(p.selling_price)}</strong></div>
                    </div>
                    <div class="book-svg">${svg}</div>
                  </div>`;
                })
                .join("")}
            </div>
          </section>`
        )
        .join("");

      win.document.write(`<!doctype html><html><head><title>Barcode Book - ${escapeHtml(shopName)}</title>
        <style>
          @page { size: A4; margin: 10mm; }
          body { font-family: Arial, sans-serif; color: #0f172a; margin: 0; }
          h1 { margin: 0 0 12px; font-size: 16px; }
          .book-cat { margin-bottom: 16px; break-inside: avoid-page; }
          .book-cat h2 { margin: 0 0 8px; font-size: 13px; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; }
          .book-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
          .book-item { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px; display: flex; justify-content: space-between; align-items: center; gap: 8px; break-inside: avoid; }
          .book-meta strong { display: block; font-size: 12px; }
          .book-sub { font-size: 11px; color: #334155; margin-top: 2px; }
          .book-svg { width: 145px; flex-shrink: 0; }
        </style></head><body>
        <h1>${escapeHtml(shopName)} — Counter Barcode Book</h1>
        ${sections}
        <script>window.onload = function(){ window.print(); };</script>
        </body></html>`);
      win.document.close();
      return;
    }

    const expanded: PrintableProduct[] = [];
    for (const p of selected) {
      const count = Math.min(500, Math.max(1, quantities[p.id] || 1));
      for (let i = 0; i < count; i += 1) expanded.push(p);
    }

    const labelHtml = (p: PrintableProduct) => {
      const barcodeVal = p.barcode || p.product_code;
      const svg = renderBarcodeSvg(barcodeVal, {
        height: layout === "38x25" ? 22 : layout === "a4-65" ? 20 : 24,
        barWidth: 1.2,
        showText: false,
      });
      return `<div class="lbl">
        <div class="lbl-shop">${escapeHtml(shopName)}</div>
        <div class="lbl-name">${escapeHtml(p.product_name)}</div>
        <div class="lbl-row"><span>${escapeHtml(p.model || "")}</span><strong>₹${formatInr(p.selling_price)}</strong></div>
        <div class="lbl-svg">${svg}</div>
        <div class="lbl-code">${escapeHtml(barcodeVal)} · ${escapeHtml(p.product_code)}</div>
      </div>`;
    };

    const pageCss =
      layout === "50x25"
        ? `@page { size: 50mm 25mm; margin: 1mm; }
           .lbl { width: 48mm; height: 23mm; page-break-after: always; display: flex; flex-direction: column; justify-content: space-between; overflow: hidden; }`
        : layout === "38x25"
          ? `@page { size: 38mm 25mm; margin: 1mm; }
             .lbl { width: 36mm; height: 23mm; page-break-after: always; display: flex; flex-direction: column; justify-content: space-between; overflow: hidden; }`
          : `@page { size: A4; margin: 8mm 5mm; }
             .sheet { display: grid; grid-template-columns: repeat(5, 38.1mm); grid-auto-rows: 21.2mm; gap: 1.5mm; }
             .lbl { border: 0.2mm dashed #cbd5e1; padding: 1mm; box-sizing: border-box; display: flex; flex-direction: column; justify-content: space-between; overflow: hidden; break-inside: avoid; }`;

    win.document.write(`<!doctype html><html><head><title>Print Labels</title>
      <style>
        body { font-family: Arial, sans-serif; margin: 0; color: #000; }
        ${pageCss}
        .lbl-shop { font-size: 6.5pt; color: #334155; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .lbl-name { font-size: 7.5pt; font-weight: 700; line-height: 1.1; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
        .lbl-row { display: flex; justify-content: space-between; font-size: 7pt; gap: 4px; }
        .lbl-svg { line-height: 0; }
        .lbl-code { font-size: 6.5pt; font-family: monospace; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      </style></head><body>
      <div class="${layout === "a4-65" ? "sheet" : ""}">${expanded.map(labelHtml).join("")}</div>
      <script>window.onload = function(){ window.print(); };</script>
      </body></html>`);
    win.document.close();
  }

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Print product barcode labels"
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
          width: "min(860px, 100%)",
          maxHeight: "90vh",
          overflowY: "auto",
          background: "var(--bg-card, #ffffff)",
          color: "var(--text-primary)",
          borderRadius: "12px",
          padding: "20px",
          display: "grid",
          gap: "12px",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
          <h3 style={{ margin: 0 }}>Print Barcodes &amp; Labels</h3>
          <button type="button" className="module-secondary" onClick={onClose}>
            Close
          </button>
        </div>

        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
          <label style={{ fontSize: "13px", fontWeight: 600 }}>
            Layout{" "}
            <select
              className="module-select"
              value={layout}
              onChange={(e) => setLayout(e.target.value as LabelLayout)}
            >
              <option value="50x25">Thermal 50×25 mm (1 per label)</option>
              <option value="38x25">Thermal 38×25 mm (1 per label)</option>
              <option value="a4-65">A4 Sticker Sheet (65 per sheet)</option>
              <option value="barcode-book">Counter Barcode Book (A4 by Category)</option>
            </select>
          </label>

          <button type="button" className="module-secondary" onClick={selectAllInternalOrMissing}>
            Select All Without Manufacturer Barcode
          </button>

          {purchases.length > 0 && (
            <select
              className="module-select"
              value={selectedPurchaseId}
              onChange={(e) => loadFromPurchase(e.target.value)}
            >
              <option value="">Load from Purchase…</option>
              {purchases.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.purchase_number} ({p.purchase_date})
                </option>
              ))}
            </select>
          )}
        </div>

        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search products to print..."
          style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid var(--border-color)" }}
        />

        {error && (
          <div style={{ padding: "8px 12px", borderRadius: "8px", background: "#fee2e2", color: "#991b1b", fontSize: "13px" }}>
            {error}
          </div>
        )}

        <div style={{ maxHeight: "320px", overflowY: "auto", border: "1px solid var(--border-color)", borderRadius: "8px" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
            <thead>
              <tr style={{ background: "var(--bg-muted)", textAlign: "left" }}>
                <th style={{ padding: "8px" }}>Product</th>
                <th style={{ padding: "8px" }}>Barcode</th>
                <th style={{ padding: "8px" }}>Price</th>
                <th style={{ padding: "8px", width: "100px" }}>Qty</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, 150).map((p) => (
                <tr key={p.id} style={{ borderTop: "1px solid var(--border-color)" }}>
                  <td style={{ padding: "8px" }}>
                    <strong>{p.product_name}</strong>{" "}
                    <small style={{ color: "var(--text-secondary)" }}>({p.product_code})</small>
                  </td>
                  <td style={{ padding: "8px", fontFamily: "monospace" }}>{p.barcode || "—"}</td>
                  <td style={{ padding: "8px" }}>₹{formatInr(p.selling_price)}</td>
                  <td style={{ padding: "8px" }}>
                    <input
                      type="number"
                      min={0}
                      max={500}
                      value={quantities[p.id] || 0}
                      onChange={(e) =>
                        setQuantities((prev) => ({
                          ...prev,
                          [p.id]: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                        }))
                      }
                      style={{ width: "74px", padding: "4px 6px" }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
          <button type="button" className="module-secondary" onClick={() => setQuantities({})}>
            Clear Selection
          </button>
          <button type="button" className="module-primary" onClick={handlePrint}>
            Print
          </button>
        </div>
      </div>
    </div>
  );
}
