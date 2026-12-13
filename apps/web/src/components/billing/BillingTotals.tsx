import {
  PAYMENT_METHOD_LABELS,
  SALE_PAYMENT_METHODS,
  type SalePaymentMethod,
} from "../../constants/paymentMethods";
import type { GstRateSummaryRow } from "./types";
import { ShinyButton } from "../ui/ShinyButton";

const moneyInr = (value: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

type BillingTotalsProps = {
  previousDiscount: number;
  discountMode: "percent" | "amount";
  discountValue: string;
  discountApplied: boolean;
  discountAmount: number;
  effectiveDiscountPercent: number;
  gstEnabled: boolean;
  branchGstType?: "regular" | "composition" | "unregistered";
  gstAmount: number;
  taxableTotal: number;
  hasInclusiveItems: boolean;
  rateSummary: GstRateSummaryRow[];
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
  branchGstType = "regular",
  gstAmount,
  taxableTotal,
  hasInclusiveItems,
  rateSummary,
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
        <h3>Bill Tax Mode</h3>
        {branchGstType !== "regular" ? (
          <div
            style={{
              padding: "8px 10px",
              borderRadius: "8px",
              background: "var(--bg-muted, #f1f5f9)",
              fontSize: "12px",
              color: "var(--text-secondary)",
            }}
          >
            <strong>Bill of Supply</strong>{" "}
            ({branchGstType === "composition" ? "Composition dealer" : "Not GST registered"}) — ₹0.00 GST.
            {branchGstType === "composition" && (
              <div style={{ marginTop: "4px" }}>
                Composition taxable person, not eligible to collect tax on supplies.
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="segmented-control billing-gst-segmented" role="group" aria-label="GST bill switch">
              <button
                type="button"
                className={`segmented-btn ${gstEnabled ? "active" : ""}`}
                onClick={() => onGstEnabledChange(true)}
              >
                GST Bill
              </button>
              <button
                type="button"
                className={`segmented-btn ${!gstEnabled ? "active" : ""}`}
                onClick={() => onGstEnabledChange(false)}
              >
                Non-GST Bill
              </button>
            </div>
            <small style={{ display: "block", marginTop: "6px", color: "var(--text-secondary)" }}>
              {gstEnabled
                ? "Uses each product's saved GST rate and inclusive/exclusive pricing."
                : "Non-GST bill: no GST lines shown; customers pay listed product prices."}
            </small>
          </>
        )}
      </div>

      <div className="bill-summary">
        <h3>Bill Summary</h3>

        <p>Subtotal: {moneyInr(subtotal)}</p>
        {discountAmount > 0 && <p>Discount: - {moneyInr(discountAmount)}</p>}

        {gstEnabled && rateSummary.length > 0 && (
          <div style={{ margin: "8px 0", fontSize: "12px", borderTop: "1px dashed var(--border-color)", paddingTop: "8px" }}>
            <p style={{ margin: "0 0 4px" }}>Taxable Value: {moneyInr(taxableTotal)}</p>
            {rateSummary.map((row) => (
              <div key={row.rate} style={{ display: "flex", justifyContent: "space-between", gap: "8px", padding: "2px 0", color: "var(--text-secondary)" }}>
                <span>GST {row.rate}% (CGST {row.cgstRate}% + SGST {row.sgstRate}%)</span>
                <strong>{moneyInr(row.totalGst)}</strong>
              </div>
            ))}
            <p style={{ margin: "4px 0 0" }}>Total GST: {moneyInr(gstAmount)}</p>
            {hasInclusiveItems && (
              <small style={{ display: "block", color: "var(--text-secondary)", marginTop: "2px" }}>
                Prices inclusive of GST (MRP items)
              </small>
            )}
          </div>
        )}

        <h2>Grand Total: {moneyInr(finalTotal)}</h2>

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

        <ShinyButton
          onClick={onSaveAndPrint}
          disabled={!canSaveBill}
          style={{ width: "100%" }}
        >
          {savingBill ? "Saving Bill..." : "Save & Print Invoice"}
        </ShinyButton>
      </div>
    </>
  );
}
