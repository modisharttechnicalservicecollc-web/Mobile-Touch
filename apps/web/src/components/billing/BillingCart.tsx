import type { CartItem, GstModeOverride } from "./types";

type BillingCartProps = {
  cart: CartItem[];
  editingQuantities: Record<string, string>;
  gstEnabled?: boolean;
  canOverrideGst?: boolean;
  onQuantityDraftChange: (productCode: string, value: string) => void;
  onUpdateCartQuantity: (productCode: string) => void;
  onUpdateWarranty: (productCode: string, warranty: boolean) => void;
  onUpdateSerialNumber: (productCode: string, index: number, value: string) => void;
  onUpdateGstOverride?: (productCode: string, override: GstModeOverride | null) => void;
  onRemoveFromBill: (productCode: string) => void;
};

function lineGstChipLabel(item: CartItem, gstEnabled: boolean): string {
  if (!gstEnabled) return "No GST";
  const rate = Number(item.product.gst_rate ?? 18);
  const mode =
    item.gst_mode_override ||
    (item.product.price_includes_gst !== false ? "inclusive" : "exclusive");
  if (mode === "none" || rate === 0) return "No GST";
  return mode === "inclusive" ? `${rate}% incl.` : `${rate}% +GST`;
}

export function BillingCart({
  cart,
  editingQuantities,
  gstEnabled = true,
  canOverrideGst = false,
  onQuantityDraftChange,
  onUpdateCartQuantity,
  onUpdateWarranty,
  onUpdateSerialNumber,
  onUpdateGstOverride,
  onRemoveFromBill,
}: BillingCartProps) {
  if (cart.length === 0) {
    return <p>No products added to bill yet.</p>;
  }

  return (
    <div className="cart-items">
      {cart.map((item) => (
        <div className="cart-item" key={item.product.code}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <h3 style={{ margin: 0 }}>{item.product.name}</h3>
            {canOverrideGst && gstEnabled && onUpdateGstOverride ? (
              <select
                aria-label={`GST mode for ${item.product.name}`}
                value={
                  item.gst_mode_override ||
                  (item.product.price_includes_gst !== false ? "inclusive" : "exclusive")
                }
                onChange={(e) => {
                  const chosen = e.target.value as GstModeOverride;
                  const prodDefault =
                    item.product.price_includes_gst !== false ? "inclusive" : "exclusive";
                  onUpdateGstOverride(
                    item.product.code,
                    chosen === prodDefault ? null : chosen
                  );
                }}
                style={{
                  fontSize: "12px",
                  fontWeight: 700,
                  padding: "4px 8px",
                  borderRadius: "999px",
                  border: "1px solid var(--border-color)",
                  background: "var(--brand-soft, #eff6ff)",
                  color: "var(--brand-primary, #1d4ed8)",
                  width: "auto",
                }}
              >
                <option value="inclusive">{Number(item.product.gst_rate ?? 18)}% incl.</option>
                <option value="exclusive">{Number(item.product.gst_rate ?? 18)}% +GST</option>
                <option value="none">No GST (0%)</option>
              </select>
            ) : (
              <span
                style={{
                  fontSize: "12px",
                  fontWeight: 700,
                  padding: "4px 10px",
                  borderRadius: "999px",
                  background: "var(--bg-muted, #f1f5f9)",
                  color: "var(--text-secondary)",
                }}
              >
                {lineGstChipLabel(item, gstEnabled)}
              </span>
            )}
          </div>
          <p>Code: {item.product.code}</p>
          <p>Price: &#8377;{item.product.price}</p>

          <label>Quantity</label>
          <input
            type="number"
            min="1"
            max={item.product.stock}
            value={editingQuantities[item.product.code] ?? String(item.quantity)}
            onChange={(e) => onQuantityDraftChange(item.product.code, e.target.value)}
          />

          <button
            className="add-button"
            onClick={() => onUpdateCartQuantity(item.product.code)}
          >
            Update Quantity
          </button>

          <p>
            Amount:{" "}
            {new Intl.NumberFormat("en-IN", {
              style: "currency",
              currency: "INR",
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            }).format(item.product.price * item.quantity)}
          </p>

          <div className="warranty-control">
            <label className="warranty-toggle">
              <input
                type="checkbox"
                checked={item.warranty}
                onChange={(e) => onUpdateWarranty(item.product.code, e.target.checked)}
              />
              <span>Warranty</span>
            </label>

            {item.warranty && (
              <div className="serial-field">
                {Array.from({ length: item.quantity }, (_, index) => (
                  <div key={index}>
                    <label>Serial Number {index + 1} *</label>
                    <input
                      value={item.serialNumbers?.[index] ?? ""}
                      onChange={(e) =>
                        onUpdateSerialNumber(item.product.code, index, e.target.value)
                      }
                      placeholder={`Enter serial number ${index + 1}`}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          <button
            className="remove-button"
            onClick={() => onRemoveFromBill(item.product.code)}
          >
            Remove Product
          </button>
        </div>
      ))}
    </div>
  );
}
