import type { CartItem, GstModeOverride } from "./types";

type BillingCartProps = {
  cart: CartItem[];
  editingQuantities: Record<string, string>;
  gstEnabled?: boolean;
  canOverrideGst?: boolean;
  onQuantityInput: (productCode: string, value: string) => void;
  onStepQuantity: (productCode: string, delta: number) => void;
  onUpdateWarranty: (productCode: string, warranty: boolean) => void;
  onUpdateSerialNumber: (productCode: string, index: number, value: string) => void;
  onUpdateGstOverride?: (
    productCode: string,
    modeOverride: GstModeOverride | null,
    rateOverride: number | null
  ) => void;
  onRemoveFromBill: (productCode: string) => void;
};

const moneyInr = (value: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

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
  onQuantityInput,
  onStepQuantity,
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
      {cart.map((item) => {
        const draftValue = editingQuantities[item.product.code];
        const displayQty = draftValue !== undefined ? draftValue : String(item.quantity);
        const numericDraft = Number(displayQty);
        const exceedsStock =
          Number.isFinite(numericDraft) && numericDraft > item.product.stock;

        return (
          <div className="cart-item cart-item-compact" key={item.product.code}>
            <div className="cart-row-main">
              <div className="cart-row-info">
                <strong>{item.product.name}</strong>
                <small>
                  {item.product.code} · {moneyInr(item.product.price)}
                </small>
              </div>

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
                  className="cart-gst-select"
                >
                  {GST_OVERRIDE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="cart-gst-chip">{lineGstChipLabel(item, gstEnabled)}</span>
              )}

              <div className="qty-stepper" aria-label={`Quantity for ${item.product.name}`}>
                <button
                  type="button"
                  aria-label={`Decrease quantity of ${item.product.name}`}
                  onClick={() => onStepQuantity(item.product.code, -1)}
                  disabled={item.quantity <= 1}
                >
                  −
                </button>
                <input
                  type="number"
                  min="1"
                  aria-label={`Quantity of ${item.product.name}`}
                  value={displayQty}
                  onChange={(e) => onQuantityInput(item.product.code, e.target.value)}
                />
                <button
                  type="button"
                  aria-label={`Increase quantity of ${item.product.name}`}
                  onClick={() => onStepQuantity(item.product.code, 1)}
                >
                  +
                </button>
              </div>

              <strong className="cart-row-amount">
                {moneyInr(item.product.price * item.quantity)}
              </strong>

              <button
                type="button"
                className="cart-row-remove"
                aria-label={`Remove ${item.product.name}`}
                onClick={() => onRemoveFromBill(item.product.code)}
                title="Remove"
              >
                ✕
              </button>
            </div>

            {exceedsStock && (
              <div style={{ fontSize: "12px", color: "#b91c1c", fontWeight: 600 }}>
                Only {item.product.stock} in stock
              </div>
            )}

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
          </div>
        );
      })}
    </div>
  );
}
