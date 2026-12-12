import {
  PAYMENT_METHOD_LABELS,
  SALE_PAYMENT_METHODS,
  type SalePaymentMethod,
} from "../../constants/paymentMethods";

type BillingTotalsProps = {
  previousDiscount: number;
  discountMode: "percent" | "amount";
  discountValue: string;
  discountApplied: boolean;
  discountAmount: number;
  effectiveDiscountPercent: number;
  gstEnabled: boolean;
  gstRate: string;
  gstAmount: number;
  paymentMethod: SalePaymentMethod;
  subtotal: number;
  finalTotal: number;
  canSaveBill: boolean;
  savingBill: boolean;
  onDiscountModeChange: (mode: "percent" | "amount") => void;
  onDiscountValueChange: (value: string) => void;
  onApplyDiscount: () => void;
  onClearDiscount: () => void;
  onGstEnabledChange: (enabled: boolean) => void;
  onGstRateChange: (rate: string) => void;
  onPaymentMethodChange: (method: SalePaymentMethod) => void;
  onSaveAndPrint: () => void;
};

export function BillingTotals({
  previousDiscount,
  discountMode,
  discountValue,
  discountApplied,
  discountAmount,
  effectiveDiscountPercent,
  gstEnabled,
  gstRate,
  gstAmount,
  paymentMethod,
  subtotal,
  finalTotal,
  canSaveBill,
  savingBill,
  onDiscountModeChange,
  onDiscountValueChange,
  onApplyDiscount,
  onClearDiscount,
  onGstEnabledChange,
  onGstRateChange,
  onPaymentMethodChange,
  onSaveAndPrint,
}: BillingTotalsProps) {
  return (
    <>
      <div className="discount-section">
        <h3>Discount</h3>

        {previousDiscount > 0 && (
          <p>Previous Bill Discount: &#8377;{previousDiscount.toFixed(2)}</p>
        )}

        <select
          value={discountMode}
          onChange={(e) => onDiscountModeChange(e.target.value as "percent" | "amount")}
        >
          <option value="percent">Percentage (%)</option>
          <option value="amount">Fixed Amount (&#8377;)</option>
        </select>

        <input
          type="number"
          min="0"
          value={discountValue}
          onChange={(e) => onDiscountValueChange(e.target.value)}
          placeholder="Enter discount"
        />

        {effectiveDiscountPercent > 10 && (
          <p style={{ color: "red", fontWeight: "bold" }}>
            High Discount: {effectiveDiscountPercent.toFixed(2)}%
          </p>
        )}

        <button className="add-button" onClick={onApplyDiscount}>
          Apply Discount
        </button>

        <button className="remove-button" onClick={onClearDiscount}>
          Clear Discount
        </button>

        {discountApplied && (
          <p>Discount Applied: &#8377;{discountAmount.toFixed(2)}</p>
        )}
      </div>

      <div className="gst-section">
        <h3>GST</h3>

        <label>
          <input
            type="checkbox"
            checked={gstEnabled}
            onChange={(e) => onGstEnabledChange(e.target.checked)}
          />
          Apply GST
        </label>

        {gstEnabled && (
          <div>
            <label>GST Rate (%)</label>
            <input
              type="number"
              min="0"
              max="100"
              value={gstRate}
              onChange={(e) => onGstRateChange(e.target.value)}
            />
          </div>
        )}
      </div>

      <div className="bill-summary">
        <h3>Bill Summary</h3>

        <p>Subtotal: &#8377;{subtotal.toFixed(2)}</p>
        <p>Discount: &#8377;{discountAmount.toFixed(2)}</p>

        {gstEnabled && (
          <p>GST ({gstRate}%): &#8377;{gstAmount.toFixed(2)}</p>
        )}

        <h2>Grand Total: &#8377;{finalTotal.toFixed(2)}</h2>

        <div style={{ margin: "12px 0" }}>
          <label
            htmlFor="billing-payment-method"
            style={{ display: "block", fontWeight: 700, marginBottom: "6px" }}
          >
            Payment Method *
          </label>
          <select
            id="billing-payment-method"
            required
            value={paymentMethod}
            onChange={(e) => onPaymentMethodChange(e.target.value as SalePaymentMethod)}
            disabled={savingBill}
          >
            {SALE_PAYMENT_METHODS.map((method) => (
              <option key={method} value={method}>
                {PAYMENT_METHOD_LABELS[method]}
              </option>
            ))}
          </select>
        </div>

        <button
          className="add-button"
          onClick={onSaveAndPrint}
          disabled={!canSaveBill}
        >
          {savingBill ? "Saving Bill..." : "Save & Print Invoice"}
        </button>
      </div>
    </>
  );
}
