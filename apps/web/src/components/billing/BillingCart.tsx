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
  onUpdateGstOverride?: (
    productCode: string,
    modeOverride: GstModeOverride | null,
    rateOverride: number | null
  ) => void;
  onRemoveFromBill: (productCode: string) => void;
};

const GST_OVERRIDE_OPTIONS: Array<{
  value: string;
  label: string;
  mode: GstModeOverride;
  rate: number;
}> = [
  { value: "none:0", label: "No GST", mode: "none", rate: 0 },
  { value: "inclusive:5", label: "5% incl.", mode: "inclusive", rate: 5 },
  { value: "exclusive:5", label: "5% +GST", mode: "exclusive", rate: 5 },
  { value: "inclusive:12", label: "12% incl.", mode: "inclusive", rate: 12 },
  { value: "exclusive:12", label: "12% +GST", mode: "exclusive", rate: 12 },
  { value: "inclusive:18", label: "18% incl.", mode: "inclusive", rate: 18 },
  { value: "exclusive:18", label: "18% +GST", mode: "exclusive", rate: 18 },
  { value: "inclusive:28", label: "28% incl.", mode: "inclusive", rate: 28 },
  { value: "exclusive:28", label: "28% +GST", mode: "exclusive", rate: 28 },
];

function currentLineGstKey(item: CartItem): string {
  const rate = Number(item.gst_rate_override ?? item.product.gst_rate ?? 18);
  const mode =
    item.gst_mode_override ||
    (rate === 0 ? "none" : item.product.price_includes_gst !== false ? "inclusive" : "exclusive");
  if (mode === "none" || rate === 0) return "none:0";
  return `${mode}:${rate}`;
}

function lineGstChipLabel(item: CartItem, gstEnabled: boolean): string {
  if (!gstEnabled) return "No GST";
  const rate = Number(item.gst_rate_override ?? item.product.gst_rate ?? 18);
  const mode =
    item.gst_mode_override ||
    (rate === 0 ? "none" : item.product.price_includes_gst !== false ? "inclusive" : "exclusive");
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
                aria-label={`GST rate and mode for ${item.product.name}`}
                value={currentLineGstKey(item)}
                onChange={(e) => {
                  const opt = GST_OVERRIDE_OPTIONS.find((o) => o.value === e.target.value);
                  if (!opt) return;
                  const prodRate = Number(item.product.gst_rate ?? 18);
                  const prodMode: GstModeOverride =
                    prodRate === 0
                      ? "none"
                      : item.product.price_includes_gst !== false
                        ? "inclusive"
                        : "exclusive";
                  const isDefault = opt.mode === prodMode && opt.rate === prodRate;
                  onUpdateGstOverride(
                    item.product.code,
                    isDefault ? null : opt.mode,
                    isDefault ? null : opt.rate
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
                {GST_OVERRIDE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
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
