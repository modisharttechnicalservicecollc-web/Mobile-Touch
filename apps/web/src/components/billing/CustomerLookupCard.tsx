type CustomerLookupCardProps = {
  customerMobile: string;
  customerName: string;
  alternate: string;
  address: string;
  customerStatus: "empty" | "existing" | "new" | "walkin";
  customerLookupLoading: boolean;
  customerSaving: boolean;
  savingBill: boolean;
  onMobileChange: (value: string) => void;
  onWalkInCustomer: () => void;
  onNameChange: (value: string) => void;
  onAlternateChange: (value: string) => void;
  onAddressChange: (value: string) => void;
  onRegisterCustomer: () => void;
};

export function CustomerLookupCard({
  customerMobile,
  customerName,
  alternate,
  address,
  customerStatus,
  customerLookupLoading,
  customerSaving,
  savingBill,
  onMobileChange,
  onWalkInCustomer,
  onNameChange,
  onAlternateChange,
  onAddressChange,
  onRegisterCustomer,
}: CustomerLookupCardProps) {
  return (
    <div className="customer-field">
      <h3>Customer Details</h3>

      <label htmlFor="billing-customer-mobile">Mobile Number</label>
      <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
        <input
          id="billing-customer-mobile"
          type="tel"
          value={customerMobile}
          maxLength={10}
          disabled={customerSaving || savingBill}
          onChange={(e) => onMobileChange(e.target.value)}
          placeholder="10-digit mobile number"
          style={{ flex: "1 1 180px" }}
        />
        <button
          type="button"
          className="module-secondary"
          disabled={customerSaving || savingBill}
          onClick={onWalkInCustomer}
          style={{ minHeight: "42px", whiteSpace: "nowrap" }}
        >
          Walk-in customer
        </button>
      </div>

      {customerLookupLoading && <p>Searching customer...</p>}

      {customerStatus === "walkin" && (
        <div className="selected-details" style={{ marginTop: "8px", padding: "8px 10px" }}>
          <strong>Walk-in customer</strong>{" "}
          <span style={{ fontSize: "12px", color: "var(--text-secondary)" }}>
            (No mobile required · no customer profile created)
          </span>
        </div>
      )}

      {customerStatus === "existing" && (
        <div className="selected-details">
          <p><strong>Existing Customer Found</strong></p>
          <p>Customer Name: {customerName}</p>
          <p>Mobile: {customerMobile}</p>
          {alternate && <p>Alternate Number: {alternate}</p>}
          {address && <p>Address: {address}</p>}
        </div>
      )}

      {customerStatus === "new" && (
        <div className="selected-details">
          <p><strong>New Customer Registration</strong></p>

          <label>Customer Name *</label>
          <input
            value={customerName}
            onChange={(e) => onNameChange(e.target.value)}
            placeholder="Enter customer name"
          />

          <label>Alternate Number</label>
          <input
            value={alternate}
            maxLength={10}
            onChange={(e) =>
              onAlternateChange(e.target.value.replace(/\D/g, "").slice(0, 10))
            }
            placeholder="Alternate mobile number"
          />

          <label>Address</label>
          <textarea
            value={address}
            onChange={(e) => onAddressChange(e.target.value)}
            placeholder="Enter customer address"
          />

          <button
            className="add-button"
            onClick={onRegisterCustomer}
            disabled={customerSaving || customerLookupLoading || savingBill}
          >
            {customerSaving ? "Registering Customer..." : "Register Customer"}
          </button>
        </div>
      )}
    </div>
  );
}
